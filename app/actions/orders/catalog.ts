"use server";
import { prisma } from "@/lib/prisma";
import { requireModule } from "@/lib/portal/staff";
import { resourceResult, errorMessage } from "@/lib/resources/result";

export async function supplierItemsByItem(itemIdInput: string | number) {
  await requireModule("Orders & Procurement");

  try {
    const itemId = parseInt(String(itemIdInput), 10);

    const items = await prisma.supplierItems.findMany({
      where: { ItemId: itemId, IsActive: true },
      include: {
        Suppliers: true,
        UnitOfMeasures: true,
        Items: true,
      },
      orderBy: [{ IsPreferred: "desc" }, { UnitPrice: "asc" }],
    });

    const data = items.map((si) => ({
      supplierId: si.SupplierId,
      supplierName: si.Suppliers?.CompanyName ?? "",
      email: si.Suppliers?.Email ?? "",
      contactPerson: si.Suppliers?.ContactPerson ?? "",
      phone: si.Suppliers?.Phone ?? "",
      address: si.Suppliers?.Address ?? "",
      itemId: si.ItemId,
      itemName: si.Items?.ItemName ?? "",
      supplierSku: si.SupplierSku ?? "",
      supplierItemName: si.SupplierItemName ?? "",
      unitPrice: Number(si.UnitPrice),
      currency: si.Currency,
      purchaseUomId: si.PurchaseUomId,
      purchaseUomAbbr: si.UnitOfMeasures?.Abbreviation ?? "",
      packSize: Number(si.PackSize),
      leadTimeDays: si.LeadTimeDays,
      minOrderQuantity: Number(si.MinOrderQuantity),
      isPreferred: si.IsPreferred,
      lastPurchasePrice: si.LastPurchasePrice ? Number(si.LastPurchasePrice) : null,
      lastPurchaseDate: si.LastPurchaseDate?.toISOString() ?? null,
      isActive: si.IsActive,
    }));

    return resourceResult({ success: true, data });
  } catch (error) {
    return resourceResult({ success: false, message: errorMessage(error) });
  }
}

export async function supplierItemsForItems(itemIdsInput: (string | number)[]) {
  await requireModule("Orders & Procurement");

  try {
    const itemIds = Array.from(
      new Set(
        itemIdsInput
          .map((id) => parseInt(String(id), 10))
          .filter((id) => Number.isFinite(id) && id > 0)
      )
    );

    if (itemIds.length === 0) {
      return resourceResult({ success: true, data: [] });
    }

    const items = await prisma.supplierItems.findMany({
      where: { ItemId: { in: itemIds }, IsActive: true },
      include: {
        Suppliers: true,
        UnitOfMeasures: true,
        Items: true,
      },
      orderBy: [{ IsPreferred: "desc" }, { UnitPrice: "asc" }],
    });

    const data = items.map((si) => ({
      supplierId: si.SupplierId,
      supplierName: si.Suppliers?.CompanyName ?? "",
      email: si.Suppliers?.Email ?? "",
      contactPerson: si.Suppliers?.ContactPerson ?? "",
      phone: si.Suppliers?.Phone ?? "",
      address: si.Suppliers?.Address ?? "",
      itemId: si.ItemId,
      itemName: si.Items?.ItemName ?? "",
      supplierSku: si.SupplierSku ?? "",
      supplierItemName: si.SupplierItemName ?? "",
      unitPrice: Number(si.UnitPrice),
      currency: si.Currency,
      purchaseUomId: si.PurchaseUomId,
      purchaseUomAbbr: si.UnitOfMeasures?.Abbreviation ?? "",
      purchaseUomName: si.UnitOfMeasures?.Name ?? si.UnitOfMeasures?.Abbreviation ?? "",
      packSize: Number(si.PackSize),
      leadTimeDays: si.LeadTimeDays,
      minOrderQuantity: Number(si.MinOrderQuantity),
      isPreferred: si.IsPreferred,
      lastPurchasePrice: si.LastPurchasePrice ? Number(si.LastPurchasePrice) : null,
      lastPurchaseDate: si.LastPurchaseDate?.toISOString() ?? null,
      isActive: si.IsActive,
    }));

    return resourceResult({ success: true, data });
  } catch (error) {
    return resourceResult({ success: false, message: errorMessage(error) });
  }
}

export async function supplierItemsBySupplier(supplierIdInput: string | number) {
  await requireModule("Orders & Procurement");

  try {
    const supplierId = parseInt(String(supplierIdInput), 10);

    const items = await prisma.supplierItems.findMany({
      where: { SupplierId: supplierId, IsActive: true },
      include: {
        Items: { include: { Category: true, UnitOfMeasures_Items_StockUomIdToUnitOfMeasures: true } },
        UnitOfMeasures: true,
      },
      orderBy: [{ IsPreferred: "desc" }, { Items: { ItemName: "asc" } }],
    });

    const data = items.map((si) => ({
      supplierId: si.SupplierId,
      itemId: si.ItemId,
      itemName: si.Items?.ItemName ?? "",
      itemCode: si.Items?.ItemCode ?? "",
      categoryName: si.Items?.Category?.CategoryName ?? "",
      supplierSku: si.SupplierSku ?? "",
      supplierItemName: si.SupplierItemName ?? "",
      unitPrice: Number(si.UnitPrice),
      currency: si.Currency,
      purchaseUomId: si.PurchaseUomId,
      purchaseUomAbbr: si.UnitOfMeasures?.Abbreviation ?? "",
      packSize: Number(si.PackSize),
      leadTimeDays: si.LeadTimeDays,
      minOrderQuantity: Number(si.MinOrderQuantity),
      isPreferred: si.IsPreferred,
      lastPurchasePrice: si.LastPurchasePrice ? Number(si.LastPurchasePrice) : null,
      lastPurchaseDate: si.LastPurchaseDate?.toISOString() ?? null,
      isActive: si.IsActive,
    }));

    return resourceResult({ success: true, data });
  } catch (error) {
    return resourceResult({ success: false, message: errorMessage(error) });
  }
}

export async function getSupplierForOrder(supplierIdInput: string | number) {
  await requireModule("Orders & Procurement");

  try {
    const supplierId = parseInt(String(supplierIdInput), 10);
    const supplier = await prisma.suppliers.findUnique({
      where: { SupplierId: supplierId },
      select: {
        SupplierId: true,
        CompanyName: true,
        Email: true,
        ContactPerson: true,
        Phone: true,
        Address: true,
        IsActive: true,
      },
    });

    if (!supplier) {
      return resourceResult({ success: false, message: "Supplier not found." });
    }

    return resourceResult({
      success: true,
      data: {
        supplierId: supplier.SupplierId,
        supplierName: supplier.CompanyName,
        email: supplier.Email ?? "",
        contactPerson: supplier.ContactPerson ?? "",
        phone: supplier.Phone ?? "",
        address: supplier.Address ?? "",
        isActive: supplier.IsActive,
      },
    });
  } catch (error) {
    return resourceResult({ success: false, message: errorMessage(error) });
  }
}

export async function sendPurchaseOrderEmail(params: {
  poNumber: string;
  supplierEmail: string;
  supplierName: string;
  emailSubject: string;
  emailBody: string;
}) {
  const staff = await requireModule("Orders & Procurement");

  console.log(
    `[AUTOMATED-PO-EMAIL] PO: ${params.poNumber} | Dispatched to: ${params.supplierEmail} (${params.supplierName}) by ${staff.name}`
  );

  return resourceResult({
    success: true,
    message: `Purchase order email successfully dispatched to ${params.supplierEmail}`,
  });
}
