"use server";

import { auditVersion, recordAudit } from "@/lib/audit";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireModule } from "@/lib/portal/staff";
import { isAdminStaff, isImsManager } from "@/lib/auth-roles";
import { getSupplierDetails, getSupplyDetails } from "./data";
import { encodeCategoryDescription, decodeCategoryDescription } from "./category-status";
import { countWords, decodeRecipeNotes, encodeRecipeNotes } from "./recipe-stages";
import { syncRecipeIngredients } from "@/lib/resources/recipe-ingredients";

type Result = { success: boolean; message: string };
export type SupplyInput = { itemName: string; categoryId: number; uomId: number; minStock: number;
  maxStock: number; isActive: boolean; supplierIds: number[] };
export type SupplierInput = { companyName: string; contactPerson: string; email: string; phone: string;
  address: string; website?: string; isActive: boolean; suppliedItemIds: number[] };
export type RecipeInput = { recipeName: string; productId: number; outputQuantity: number;
  notes: string; stages?: string[]; isActive: boolean; ingredients: { itemId: number; uomId: number; standardQuantity: number }[] };
export type CategoryInput = { categoryName: string; description?: string; isActive?: boolean; hasExpiry?: boolean };

class ValidationError extends Error {}
function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new ValidationError(message);
}
function validId(value: unknown) { return typeof value === "number" && Number.isSafeInteger(value) && value > 0; }
function text(value: unknown, max: number) { return typeof value === "string" && value.trim().length > 0 && value.length <= max; }
function failed(error: unknown): Result {
  if (error instanceof ValidationError) return { success: false, message: error.message };
  console.error("Resources & Suppliers save failed", error);
  return { success: false, message: "Unable to save. Please try again." };
}
function saved(message: string): Result {
  revalidatePath("/resources-suppliers");
  revalidatePath("/recipes");
  revalidatePath("/inventory");
  revalidatePath("/production-quality");
  revalidatePath("/production-operations");
  revalidatePath("/kitchen-operations");
  revalidatePath("/quality-control");
  return { success: true, message };
}
const linkDefaults = { UnitPrice: 0, Currency: "PHP", PackSize: 1, LeadTimeDays: 3,
  MinOrderQuantity: 1, IsPreferred: false, IsActive: true };

export async function saveSupply(input: SupplyInput, id?: number): Promise<Result> {
  const staff = await requireModule("Resources & Suppliers");
  try {
    check(!isAdminStaff(staff), "Administrators have view-only access to Supplies.");
    check(id === undefined || validId(id), "Invalid supply item.");
    check(text(input.itemName, 50) && /^[a-zA-Z\s]+$/.test(input.itemName), "Supply name must contain letters only (max 50 characters).");
    check(validId(input.categoryId) && validId(input.uomId), "Select a category and unit of measure.");
    check(Number.isFinite(input.minStock) && input.minStock > 0 && Number.isFinite(input.maxStock) && input.maxStock >= input.minStock, "Stock limits must be positive; maximum must be at least minimum.");
    check(typeof input.isActive === "boolean", "Invalid status.");
    check(Array.isArray(input.supplierIds) && input.supplierIds.length > 0 && input.supplierIds.every(validId), "Select at least one supplier.");
    const supplierIds = [...new Set(input.supplierIds)];
    const targetId = await prisma.$transaction(async tx => {
      const [category, uom, duplicateItem, existingSupplierCount, existingItem] = await Promise.all([
        tx.categories.findUnique({ where: { CategoryId: input.categoryId } }),
        tx.unitOfMeasures.findUnique({ where: { UomId: input.uomId } }),
        tx.items.findFirst({ where: { ItemName: { equals: input.itemName.trim(), mode: "insensitive" }, ...(id ? { ItemId: { not: id } } : {}) } }),
        tx.suppliers.count({ where: { SupplierId: { in: supplierIds } } }),
        id ? tx.items.findUnique({ where: { ItemId: id } }) : Promise.resolve(null),
      ]);
      check(
        category &&
          !category.CategoryName.toLowerCase().includes("finished good") &&
          decodeCategoryDescription(category.Description, (category as { IsActive?: boolean }).IsActive).isActive,
        "Select an active supply category."
      );
      check(uom, "Invalid unit of measure.");
      check(!duplicateItem, "An item with this name already exists.");
      check(existingSupplierCount === supplierIds.length, "One of the suppliers no longer exists.");
      const data = { ItemName: input.itemName.trim(), CategoryId: input.categoryId, UomId: input.uomId,
        StockUomId: input.uomId, MinStockLevel: input.minStock, MaxStockLevel: input.maxStock, IsActive: input.isActive };
      let itemId = id;
      if (itemId) {
        check(existingItem, "Supply item no longer exists.");
        await tx.items.update({ where: { ItemId: itemId }, data });
        await tx.supplierItems.deleteMany({ where: { ItemId: itemId, SupplierId: { notIn: supplierIds } } });
      } else {
        const year = new Date().getFullYear();
        const seq = await tx.documentSequences.upsert({ where: { DocType_Year: { DocType: "Item", Year: year } },
          update: { LastNumber: { increment: 1 } }, create: { DocType: "Item", Year: year, LastNumber: 1 } });
        const item = await tx.items.create({ data: { ...data, ItemCode: `SPL-${year}-${String(seq.LastNumber).padStart(4, "0")}` } });
        itemId = item.ItemId;
      }
      const linkRows = supplierIds.map((supplierId) => ({
        ...linkDefaults,
        SupplierId: supplierId,
        ItemId: itemId!,
        PurchaseUomId: input.uomId,
      }));
      if (typeof tx.supplierItems.createMany === "function") {
        await tx.supplierItems.createMany({ data: linkRows, skipDuplicates: true });
        if (id && typeof tx.supplierItems.updateMany === "function") {
          await tx.supplierItems.updateMany({
            where: { ItemId: itemId, SupplierId: { in: supplierIds }, IsActive: false },
            data: { IsActive: true },
          });
        }
      } else {
        for (const row of linkRows) {
          await tx.supplierItems.upsert({
            where: { SupplierId_ItemId: { SupplierId: row.SupplierId, ItemId: row.ItemId } },
            update: { IsActive: true },
            create: row,
          });
        }
      }
      return itemId;
    }, { maxWait: 10000, timeout: 15000 });
    await recordAudit(staff, { module: "Resources & Suppliers", action: id ? "record.updated" : "record.created", version: auditVersion(input),
      target: { type: "item", id: targetId, name: input.itemName.trim() },
      description: `${staff.name} ${id ? "updated" : "created"} supply item ${input.itemName.trim()} and its supplier links` });
    return saved("Supply item saved successfully.");
  } catch (error) { return failed(error); }
}

export async function saveSupplier(input: SupplierInput, id?: number): Promise<Result> {
  const staff = await requireModule("Resources & Suppliers");
  try {
    check(!isAdminStaff(staff), "Administrators have view-only access to Suppliers.");
    check(id === undefined || validId(id), "Invalid supplier.");
    check(text(input.companyName, 100), "Supplier name is required (max 100 characters).");
    check(text(input.contactPerson, 160) && !/\d/.test(input.contactPerson), "Enter a contact name without numbers (max 160 characters).");
    check(text(input.email, 50) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email), "Enter a valid email address.");
    check(text(input.phone, 50) && /^[+\d\s-]{7,20}$/.test(input.phone), "Enter a valid phone number.");
    check(text(input.address, 100), "Address is required (max 100 characters).");
    check(input.website === undefined || (typeof input.website === "string" && input.website.length <= 50), "Website cannot exceed 50 characters.");
    check(typeof input.isActive === "boolean", "Invalid status.");
    const targetId = await prisma.$transaction(async tx => {
      check(!await tx.suppliers.findFirst({ where: { CompanyName: { equals: input.companyName.trim(), mode: "insensitive" }, ...(id ? { SupplierId: { not: id } } : {}) } }), "A supplier with this name already exists.");
      const data = { CompanyName: input.companyName.trim(), ContactPerson: input.contactPerson.trim(), Email: input.email.trim(),
        Phone: input.phone.trim(), Address: input.address.trim(), Website: input.website ?? "", IsActive: input.isActive };
      if (id) {
        check(await tx.suppliers.findUnique({ where: { SupplierId: id } }), "Supplier no longer exists.");
        // This form does not edit the catalog. Preserve existing item links and prices.
        await tx.suppliers.update({ where: { SupplierId: id }, data });
      } else {
        const year = new Date().getFullYear();
        const seq = await tx.documentSequences.upsert({ where: { DocType_Year: { DocType: "Supplier", Year: year } },
          update: { LastNumber: { increment: 1 } }, create: { DocType: "Supplier", Year: year, LastNumber: 1 } });
        const created = await tx.suppliers.create({ data: { ...data, SupplierCode: `SUP-${year}-${String(seq.LastNumber).padStart(4, "0")}` } });
        return created.SupplierId;
      }
      return id;
    }, { maxWait: 10000, timeout: 15000 });
    await recordAudit(staff, { module: "Resources & Suppliers", action: id ? "record.updated" : "record.created", version: auditVersion(input),
      target: { type: "supplier", id: targetId, name: input.companyName.trim() },
      description: `${staff.name} ${id ? "updated" : "created"} supplier ${input.companyName.trim()}` });
    return saved("Supplier saved successfully.");
  } catch (error) { return failed(error); }
}

export async function saveRecipe(input: RecipeInput, id?: number): Promise<Result> {
  const staff = await requireModule("Resources & Suppliers");
  try {
    check(!isImsManager(staff), "IMS Managers do not have access to Bill of Materials.");
    check(id === undefined || validId(id), "Invalid recipe.");
    check(text(input.recipeName, 100), "Recipe name is required (max 100 characters).");
    check(validId(input.productId), "Select a finished product.");
    check(Number.isFinite(input.outputQuantity) && input.outputQuantity > 0, "Target output quantity must be greater than zero.");
    check(typeof input.isActive === "boolean" && typeof input.notes === "string", "Invalid recipe details.");
    const decodedNotes = decodeRecipeNotes(input.notes);
    check(countWords(decodedNotes.notes) <= 100, "Notes cannot exceed 100 words.");
    check(input.stages === undefined || (Array.isArray(input.stages) && input.stages.length > 0), "Select at least one production stage.");
    check(Array.isArray(input.ingredients) && input.ingredients.length > 0, "Add at least one ingredient.");
    check(new Set(input.ingredients.map(i => i.itemId)).size === input.ingredients.length, "Each ingredient may appear only once.");
    for (const ing of input.ingredients) {
      check(validId(ing.itemId) && validId(ing.uomId) && Number.isFinite(ing.standardQuantity) && ing.standardQuantity > 0, "Select ingredients and enter positive quantities.");
    }
    const targetId = await prisma.$transaction(async tx => {
      const [product, items] = await Promise.all([
        tx.finishedProducts.findUnique({ where: { ProductId: input.productId } }),
        Promise.all(input.ingredients.map(ing =>
          tx.items.findUnique({ where: { ItemId: ing.itemId }, include: { Category: true } })
        )),
      ]);
      check(product, "Finished product no longer exists.");
      items.forEach((item) => {
        check(item && item.ItemId !== product.ItemId && !item.Category.CategoryName.toLowerCase().includes("finished good"), "Finished products cannot be recipe ingredients.");
      });
      const uomIds = Array.from(new Set([
        ...input.ingredients.map(i => i.uomId),
        ...items.map(item => item!.StockUomId ?? item!.UomId).filter((u): u is number => typeof u === "number"),
      ]));
      const uoms = await Promise.all(uomIds.map(uomId => tx.unitOfMeasures.findUnique({ where: { UomId: uomId } })));
      const uomMap = new Map(uoms.map((u, idx) => [uomIds[idx], u] as const));
      input.ingredients.forEach((ing, idx) => {
        const item = items[idx]!;
        const from = uomMap.get(ing.uomId);
        const to = uomMap.get(item.StockUomId ?? item.UomId);
        check(from && to && from.UomType === to.UomType && Number(from.ConversionFactor) > 0 && Number(to.ConversionFactor) > 0, "Ingredient units must be compatible with their stock units.");
      });
      const encodedNotes = encodeRecipeNotes(input.notes, input.stages);
      const data = { RecipeName: input.recipeName.trim(), ProductId: input.productId, OutputQuantity: input.outputQuantity,
        Notes: encodedNotes, IsActive: input.isActive };
      const ingredients = input.ingredients.map(i => ({ ItemId: i.itemId, UomId: i.uomId, StandardQuantity: i.standardQuantity }));
      if (id) {
        const existing = await tx.recipes.findUnique({ where: { RecipeId: id }, include: { RecipeIngredients: true } });
        check(existing, "Recipe no longer exists.");
        await syncRecipeIngredients(tx, id, existing.RecipeIngredients, input.ingredients);
        await tx.recipes.update({ where: { RecipeId: id }, data });
      } else {
        const year = new Date().getFullYear();
        const prefix = `BOM-${year}-`;
        const latestRecipe = typeof tx.recipes?.findFirst === "function"
          ? await tx.recipes.findFirst({ where: { RecipeCode: { startsWith: prefix } }, orderBy: { RecipeCode: "desc" }, select: { RecipeCode: true } })
          : null;
        const maxExistingNum = latestRecipe?.RecipeCode ? Number(latestRecipe.RecipeCode.slice(prefix.length)) || 0 : 0;
        const seq = await tx.documentSequences.upsert({ where: { DocType_Year: { DocType: "Recipe", Year: year } },
          update: { LastNumber: { increment: 1 } }, create: { DocType: "Recipe", Year: year, LastNumber: maxExistingNum + 1 } });
        const nextNum = Math.max(seq.LastNumber, maxExistingNum + 1);
        if (nextNum !== seq.LastNumber) {
          await tx.documentSequences.update({ where: { DocType_Year: { DocType: "Recipe", Year: year } }, data: { LastNumber: nextNum } });
        }
        const created = await tx.recipes.create({ data: { ...data, RecipeCode: `${prefix}${String(nextNum).padStart(4, "0")}`, RecipeIngredients: { create: ingredients } } });
        return created.RecipeId;
      }
      return id;
    }, { maxWait: 10000, timeout: 15000 });
    await recordAudit(staff, { module: "Resources & Suppliers", action: id ? "record.updated" : "record.created", version: auditVersion(input),
      target: { type: "recipe", id: targetId, name: input.recipeName.trim() },
      description: `${staff.name} ${id ? "updated" : "created"} recipe ${input.recipeName.trim()}` });
    return saved("Recipe saved successfully.");
  } catch (error) { return failed(error); }
}

export async function loadSupplyDetails(id: number) {
  return getSupplyDetails(id);
}

export async function loadSupplierDetails(id: number) {
  return getSupplierDetails(id);
}

export async function saveCategory(input: CategoryInput, id?: number): Promise<Result> {
  const staff = await requireModule("Resources & Suppliers");
  try {
    check(!isAdminStaff(staff), "Administrators have view-only access to Categories.");
    check(id === undefined || validId(id), "Invalid category.");
    check(text(input.categoryName, 50), "Category name is required (max 50 characters).");
    const categoryName = input.categoryName.trim();
    check(!/\d/.test(categoryName), "Category name cannot contain numbers.");
    check(!/(raw|tool|finished)/i.test(categoryName), "Category name cannot contain reserved words ('Raw', 'Tool', or 'Finished').");
    const description = (input.description ?? "").trim();
    check(description.length <= 100, "Category description cannot exceed 100 characters.");

    const existing = await prisma.categories.findFirst({
      where: {
        CategoryName: { equals: categoryName, mode: "insensitive" },
        ...(id ? { CategoryId: { not: id } } : {}),
      },
      select: { CategoryId: true },
    });
    check(!existing, "A category with this name already exists.");

    const isActive = input.isActive !== false;
    const hasExpiry = input.hasExpiry !== false;
    const data = {
      CategoryName: categoryName,
      Description: encodeCategoryDescription(description, isActive),
      HasExpiry: hasExpiry,
    };

    let targetId: number = id ?? 0;
    if (id) {
      const cat = await prisma.categories.findUnique({ where: { CategoryId: id }, select: { CategoryId: true } });
      check(cat, "Category no longer exists.");
      await prisma.categories.update({ where: { CategoryId: id }, data });
      targetId = id;
    } else {
      const created = await prisma.categories.create({ data });
      targetId = created.CategoryId;
    }

    await recordAudit(staff, {
      module: "Resources & Suppliers",
      action: id ? "record.updated" : "record.created", version: auditVersion(input),
      target: { type: "category", id: targetId, name: categoryName },
      description: `${staff.name} ${id ? "updated" : "created"} category ${categoryName} (${isActive ? "Active" : "Inactive"}, ${hasExpiry ? "Has Expiry" : "No Expiry"})`,
    });
    return saved("Category saved successfully.");
  } catch (error) {
    return failed(error);
  }
}

export async function toggleCategoryStatus(id: number, isActive: boolean): Promise<Result> {
  const staff = await requireModule("Resources & Suppliers");
  try {
    check(!isAdminStaff(staff), "Administrators have view-only access to Categories.");
    check(validId(id), "Invalid category.");
    const cat = await prisma.categories.findUnique({
      where: { CategoryId: id },
      select: { CategoryId: true, CategoryName: true, Description: true },
    });
    check(cat, "Category not found.");
    await prisma.categories.update({
      where: { CategoryId: id },
      data: {
        Description: encodeCategoryDescription(cat.Description, isActive),
      },
    });
    await recordAudit(staff, {
      module: "Resources & Suppliers",
      action: "record.updated", version: auditVersion({ id, isActive }),
      target: { type: "category", id, name: cat.CategoryName },
      description: `${staff.name} set category ${cat.CategoryName} to ${isActive ? "Active" : "Inactive"}`,
    });
    return saved(`Category ${isActive ? "activated" : "deactivated"} successfully.`);
  } catch (error) {
    return failed(error);
  }
}

export async function deleteCategory(id: number): Promise<Result> {
  const staff = await requireModule("Resources & Suppliers");
  try {
    check(!isAdminStaff(staff), "Administrators have view-only access to Categories.");
    check(validId(id), "Invalid category.");
    const cat = await prisma.categories.findUnique({
      where: { CategoryId: id },
      select: {
        CategoryId: true,
        CategoryName: true,
        _count: { select: { Items: true } },
      },
    });
    check(cat, "Category not found.");
    const itemCount = cat._count?.Items ?? 0;
    check(
      itemCount === 0,
      `Cannot delete category "${cat.CategoryName}" because it currently has ${itemCount} connected item(s). Reassign or remove its items first.`
    );

    await prisma.categories.delete({
      where: { CategoryId: id },
    });

    await recordAudit(staff, {
      module: "Resources & Suppliers",
      action: "record.deleted",
      version: auditVersion({ id }),
      target: { type: "category", id, name: cat.CategoryName },
      description: `${staff.name} deleted category ${cat.CategoryName}`,
    });

    return saved("Category deleted successfully.");
  } catch (error) {
    return failed(error);
  }
}


