"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireModule } from "@/lib/portal/staff";
import { isAdminStaff } from "@/lib/auth-roles";
import { auditVersion, recordAudit } from "@/lib/audit";
import { decodeCategoryDescription } from "./category-status";
import {
  cleanSupplierRow,
  validateSupplierFields,
  cleanSupplyRow,
  validateSupplyImportFields,
  normalizeCategoryLookupKey,
  normalizeUomLookupKey,
  type SupplierFieldsInput,
} from "@/lib/resources/supplier-validation";
import {
  parseSupplierSpreadsheet,
  parseSupplySpreadsheet,
  buildSkippedRowsCsv,
} from "@/lib/resources/supplier-import-parser";
import type {
  ImportSummary,
  ImportRowIssue,
  ImportCleanedNote,
  ImportAddedRecord,
} from "@/lib/resources/import-types";

const LINK_DEFAULTS = {
  UnitPrice: 0,
  Currency: "PHP",
  PackSize: 1,
  LeadTimeDays: 3,
  MinOrderQuantity: 1,
  IsPreferred: false,
  IsActive: true,
};

function revalidateResourcesPaths() {
  revalidatePath("/resources-suppliers");
  revalidatePath("/recipes");
  revalidatePath("/inventory");
  revalidatePath("/production-quality");
  revalidatePath("/production-operations");
  revalidatePath("/kitchen-operations");
  revalidatePath("/quality-control");
}

function emptyFailure(message: string, fileName?: string): ImportSummary {
  return {
    success: false,
    message,
    fileName,
    totalRows: 0,
    addedCount: 0,
    skippedCount: 0,
    cleanedCount: 0,
    duplicateCount: 0,
    addedItems: [],
    skippedRows: [],
    cleanedRows: [],
  };
}

export async function importSuppliersFromFile(formData: FormData): Promise<ImportSummary> {
  const staff = await requireModule("Resources & Suppliers");

  if (isAdminStaff(staff)) {
    return emptyFailure("Administrators have view-only access to Suppliers.");
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return emptyFailure("Please select an Excel (.xlsx) or CSV (.csv) file to upload.");
  }

  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const parsed = await parseSupplierSpreadsheet(bytes, file.name);
    if (!parsed.ok) {
      return emptyFailure(parsed.message, file.name);
    }

    const existingSuppliers = await prisma.suppliers.findMany({
      select: { CompanyName: true, Email: true },
    });

    const existingCompanySet = new Set(
      existingSuppliers.map((s) => s.CompanyName.trim().toLowerCase())
    );
    const existingEmailSet = new Set(
      existingSuppliers.map((s) => s.Email.trim().toLowerCase()).filter(Boolean)
    );

    const seenCompanyInFile = new Set<string>();
    const seenEmailInFile = new Set<string>();

    const skippedRows: ImportRowIssue[] = [];
    const cleanedRows: ImportCleanedNote[] = [];
    const toInsert: { rowNumber: number; data: SupplierFieldsInput }[] = [];
    let duplicateCount = 0;

    for (const row of parsed.rows) {
      const { cleaned, changes } = cleanSupplierRow(row.fields);
      const label = cleaned.companyName || row.fields.companyName.trim() || `Row ${row.rowNumber}`;

      const validation = validateSupplierFields(cleaned);
      if (!validation.valid) {
        skippedRows.push({
          rowNumber: row.rowNumber,
          label,
          reason: validation.errors.join("; "),
          category: validation.hasMissingRequired ? "missing" : "invalid",
          raw: row.raw,
        });
        continue;
      }

      const companyKey = cleaned.companyName.toLowerCase();
      const emailKey = cleaned.email.toLowerCase();

      if (seenCompanyInFile.has(companyKey)) {
        duplicateCount++;
        skippedRows.push({
          rowNumber: row.rowNumber,
          label,
          reason: "Duplicate supplier in file (same company name)",
          category: "duplicate_file",
          raw: row.raw,
        });
        continue;
      }

      if (seenEmailInFile.has(emailKey)) {
        duplicateCount++;
        skippedRows.push({
          rowNumber: row.rowNumber,
          label,
          reason: "Duplicate supplier in file (same email)",
          category: "duplicate_file",
          raw: row.raw,
        });
        continue;
      }

      if (existingCompanySet.has(companyKey)) {
        duplicateCount++;
        skippedRows.push({
          rowNumber: row.rowNumber,
          label,
          reason: "Supplier with this company name already exists",
          category: "duplicate_existing",
          raw: row.raw,
        });
        continue;
      }

      if (existingEmailSet.has(emailKey)) {
        duplicateCount++;
        skippedRows.push({
          rowNumber: row.rowNumber,
          label,
          reason: "Supplier with this email already exists",
          category: "duplicate_existing",
          raw: row.raw,
        });
        continue;
      }

      seenCompanyInFile.add(companyKey);
      seenEmailInFile.add(emailKey);

      if (changes.length > 0) {
        cleanedRows.push({
          rowNumber: row.rowNumber,
          label,
          changes,
        });
      }

      toInsert.push({ rowNumber: row.rowNumber, data: cleaned });
    }

    const addedItems: ImportAddedRecord[] = [];

    if (toInsert.length > 0) {
      await prisma.$transaction(
        async (tx) => {
          const year = new Date().getFullYear();
          const prefix = `SUP-${year}-`;
          const latest = await tx.suppliers.findFirst({
            where: { SupplierCode: { startsWith: prefix } },
            orderBy: { SupplierCode: "desc" },
            select: { SupplierCode: true },
          });
          const maxExistingNum = latest?.SupplierCode
            ? Number(latest.SupplierCode.slice(prefix.length)) || 0
            : 0;

          const seq = await tx.documentSequences.upsert({
            where: { DocType_Year: { DocType: "Supplier", Year: year } },
            update: { LastNumber: { increment: toInsert.length } },
            create: { DocType: "Supplier", Year: year, LastNumber: maxExistingNum + toInsert.length },
          });

          let endNum = seq.LastNumber;
          if (endNum < maxExistingNum + toInsert.length) {
            endNum = maxExistingNum + toInsert.length;
            await tx.documentSequences.update({
              where: { DocType_Year: { DocType: "Supplier", Year: year } },
              data: { LastNumber: endNum },
            });
          }

          let currentNum = endNum - toInsert.length + 1;

          for (const entry of toInsert) {
            const supplierCode = `${prefix}${String(currentNum).padStart(4, "0")}`;
            currentNum++;

            await tx.suppliers.create({
              data: {
                SupplierCode: supplierCode,
                CompanyName: entry.data.companyName,
                ContactPerson: entry.data.contactPerson,
                Email: entry.data.email,
                Phone: entry.data.phone,
                Address: entry.data.address,
                Website: entry.data.website ?? "",
                IsActive: true,
              },
            });

            addedItems.push({
              rowNumber: entry.rowNumber,
              name: entry.data.companyName,
              code: supplierCode,
            });
          }
        },
        { maxWait: 10000, timeout: 30000 }
      );

      await recordAudit(staff, {
        module: "Resources & Suppliers",
        action: "record.created",
        version: auditVersion({ fileName: file.name, added: addedItems.length, skipped: skippedRows.length }),
        target: { type: "supplier", id: `import-${Date.now()}`, name: file.name },
        description: `${staff.name} imported ${addedItems.length} supplier(s) from ${file.name} (${skippedRows.length} skipped, ${cleanedRows.length} cleaned)`,
      });

      revalidateResourcesPaths();
    }

    const skippedCsv = buildSkippedRowsCsv(parsed.headers, skippedRows);
    const message =
      addedItems.length > 0
        ? `Imported ${addedItems.length} supplier${addedItems.length === 1 ? "" : "s"}${
            skippedRows.length > 0 ? `, skipped ${skippedRows.length}` : ""
          }.`
        : "No suppliers were added. Review the skipped rows below.";

    return {
      success: true,
      message,
      fileName: file.name,
      totalRows: parsed.rows.length,
      addedCount: addedItems.length,
      skippedCount: skippedRows.length,
      cleanedCount: cleanedRows.length,
      duplicateCount,
      addedItems,
      skippedRows,
      cleanedRows,
      skippedCsv,
    };
  } catch (error) {
    console.error("Supplier import failed:", error);
    return emptyFailure("Unable to import suppliers. Please verify the file and try again.", file.name);
  }
}

export async function importSuppliesFromFile(formData: FormData): Promise<ImportSummary> {
  const staff = await requireModule("Resources & Suppliers");

  if (isAdminStaff(staff)) {
    return emptyFailure("Administrators have view-only access to Supplies.");
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return emptyFailure("Please select an Excel (.xlsx) or CSV (.csv) file to upload.");
  }

  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const parsed = await parseSupplySpreadsheet(bytes, file.name);
    if (!parsed.ok) {
      return emptyFailure(parsed.message, file.name);
    }

    const [categories, uoms, suppliers, existingItems] = await Promise.all([
      prisma.categories.findMany({
        select: { CategoryId: true, CategoryName: true, Description: true },
      }),
      prisma.unitOfMeasures.findMany({
        select: { UomId: true, Name: true, Abbreviation: true, Code: true },
      }),
      prisma.suppliers.findMany({
        select: { SupplierId: true, CompanyName: true, SupplierCode: true },
      }),
      prisma.items.findMany({
        select: { ItemName: true },
      }),
    ]);

    const categoryMap = new Map<string, number>();
    for (const c of categories) {
      if (c.CategoryName.toLowerCase().includes("finished good")) continue;
      if (!decodeCategoryDescription(c.Description).isActive) continue;
      categoryMap.set(normalizeCategoryLookupKey(c.CategoryName), c.CategoryId);
    }

    const uomMap = new Map<string, number>();
    for (const u of uoms) {
      uomMap.set(normalizeUomLookupKey(u.Name), u.UomId);
      uomMap.set(normalizeUomLookupKey(u.Abbreviation), u.UomId);
      if (u.Code) uomMap.set(normalizeUomLookupKey(u.Code), u.UomId);
    }

    const supplierMap = new Map<string, number>();
    for (const s of suppliers) {
      supplierMap.set(s.CompanyName.trim().toLowerCase(), s.SupplierId);
      if (s.SupplierCode) supplierMap.set(s.SupplierCode.trim().toLowerCase(), s.SupplierId);
    }

    const existingItemSet = new Set(existingItems.map((i) => i.ItemName.trim().toLowerCase()));
    const seenItemInFile = new Set<string>();

    const skippedRows: ImportRowIssue[] = [];
    const cleanedRows: ImportCleanedNote[] = [];
    const toInsert: {
      rowNumber: number;
      itemName: string;
      categoryId: number;
      uomId: number;
      minStock: number;
      maxStock: number;
      supplierIds: number[];
    }[] = [];
    let duplicateCount = 0;

    for (const row of parsed.rows) {
      const { cleaned, changes } = cleanSupplyRow(row.fields);
      const label = cleaned.itemName || row.fields.itemName.trim() || `Row ${row.rowNumber}`;

      const validation = validateSupplyImportFields(cleaned);
      const errors = [...validation.errors];

      let categoryId: number | undefined;
      if (cleaned.category) {
        categoryId = categoryMap.get(normalizeCategoryLookupKey(cleaned.category));
        if (!categoryId) {
          errors.push(`Category "${cleaned.category}" not found or inactive`);
        }
      }

      let uomId: number | undefined;
      if (cleaned.uom) {
        uomId = uomMap.get(normalizeUomLookupKey(cleaned.uom));
        if (!uomId) {
          errors.push(`Unit of measurement "${cleaned.uom}" not found`);
        }
      }

      const resolvedSupplierIds: number[] = [];
      const missingSuppliers: string[] = [];
      for (const supName of cleaned.supplierNames) {
        const supId = supplierMap.get(supName.toLowerCase());
        if (supId) {
          if (!resolvedSupplierIds.includes(supId)) resolvedSupplierIds.push(supId);
        } else {
          missingSuppliers.push(supName);
        }
      }
      if (missingSuppliers.length > 0) {
        errors.push(`Supplier not found: ${missingSuppliers.join(", ")}`);
      }

      if (errors.length > 0 || !categoryId || !uomId || cleaned.minStock === null || cleaned.maxStock === null) {
        skippedRows.push({
          rowNumber: row.rowNumber,
          label,
          reason: errors.join("; "),
          category: validation.hasMissingRequired ? "missing" : "invalid",
          raw: row.raw,
        });
        continue;
      }

      const itemKey = cleaned.itemName.toLowerCase();

      if (seenItemInFile.has(itemKey)) {
        duplicateCount++;
        skippedRows.push({
          rowNumber: row.rowNumber,
          label,
          reason: "Duplicate supply item in file",
          category: "duplicate_file",
          raw: row.raw,
        });
        continue;
      }

      if (existingItemSet.has(itemKey)) {
        duplicateCount++;
        skippedRows.push({
          rowNumber: row.rowNumber,
          label,
          reason: "Supply item with this name already exists",
          category: "duplicate_existing",
          raw: row.raw,
        });
        continue;
      }

      seenItemInFile.add(itemKey);

      if (changes.length > 0) {
        cleanedRows.push({
          rowNumber: row.rowNumber,
          label,
          changes,
        });
      }

      toInsert.push({
        rowNumber: row.rowNumber,
        itemName: cleaned.itemName,
        categoryId,
        uomId,
        minStock: cleaned.minStock,
        maxStock: cleaned.maxStock,
        supplierIds: resolvedSupplierIds,
      });
    }

    const addedItems: ImportAddedRecord[] = [];

    if (toInsert.length > 0) {
      await prisma.$transaction(
        async (tx) => {
          const year = new Date().getFullYear();
          const prefix = `SPL-${year}-`;
          const latest = await tx.items.findFirst({
            where: { ItemCode: { startsWith: prefix } },
            orderBy: { ItemCode: "desc" },
            select: { ItemCode: true },
          });
          const maxExistingNum = latest?.ItemCode
            ? Number(latest.ItemCode.slice(prefix.length)) || 0
            : 0;

          const seq = await tx.documentSequences.upsert({
            where: { DocType_Year: { DocType: "Item", Year: year } },
            update: { LastNumber: { increment: toInsert.length } },
            create: { DocType: "Item", Year: year, LastNumber: maxExistingNum + toInsert.length },
          });

          let endNum = seq.LastNumber;
          if (endNum < maxExistingNum + toInsert.length) {
            endNum = maxExistingNum + toInsert.length;
            await tx.documentSequences.update({
              where: { DocType_Year: { DocType: "Item", Year: year } },
              data: { LastNumber: endNum },
            });
          }

          let currentNum = endNum - toInsert.length + 1;

          for (const entry of toInsert) {
            const itemCode = `${prefix}${String(currentNum).padStart(4, "0")}`;
            currentNum++;

            const created = await tx.items.create({
              data: {
                ItemCode: itemCode,
                ItemName: entry.itemName,
                CategoryId: entry.categoryId,
                UomId: entry.uomId,
                StockUomId: entry.uomId,
                MinStockLevel: entry.minStock,
                MaxStockLevel: entry.maxStock,
                IsActive: true,
              },
            });

            const linkRows = entry.supplierIds.map((supplierId) => ({
              ...LINK_DEFAULTS,
              SupplierId: supplierId,
              ItemId: created.ItemId,
              PurchaseUomId: entry.uomId,
            }));

            if (typeof tx.supplierItems.createMany === "function") {
              await tx.supplierItems.createMany({ data: linkRows, skipDuplicates: true });
            } else {
              for (const lr of linkRows) {
                await tx.supplierItems.upsert({
                  where: { SupplierId_ItemId: { SupplierId: lr.SupplierId, ItemId: lr.ItemId } },
                  update: { IsActive: true },
                  create: lr,
                });
              }
            }

            addedItems.push({
              rowNumber: entry.rowNumber,
              name: entry.itemName,
              code: itemCode,
            });
          }
        },
        { maxWait: 10000, timeout: 30000 }
      );

      await recordAudit(staff, {
        module: "Resources & Suppliers",
        action: "record.created",
        version: auditVersion({ fileName: file.name, added: addedItems.length, skipped: skippedRows.length }),
        target: { type: "item", id: `import-${Date.now()}`, name: file.name },
        description: `${staff.name} imported ${addedItems.length} supply item(s) from ${file.name} (${skippedRows.length} skipped, ${cleanedRows.length} cleaned)`,
      });

      revalidateResourcesPaths();
    }

    const skippedCsv = buildSkippedRowsCsv(parsed.headers, skippedRows);
    const message =
      addedItems.length > 0
        ? `Imported ${addedItems.length} supply item${addedItems.length === 1 ? "" : "s"}${
            skippedRows.length > 0 ? `, skipped ${skippedRows.length}` : ""
          }.`
        : "No supply items were added. Review the skipped rows below.";

    return {
      success: true,
      message,
      fileName: file.name,
      totalRows: parsed.rows.length,
      addedCount: addedItems.length,
      skippedCount: skippedRows.length,
      cleanedCount: cleanedRows.length,
      duplicateCount,
      addedItems,
      skippedRows,
      cleanedRows,
      skippedCsv,
    };
  } catch (error) {
    console.error("Supply import failed:", error);
    return emptyFailure("Unable to import supplies. Please verify the file and try again.", file.name);
  }
}
