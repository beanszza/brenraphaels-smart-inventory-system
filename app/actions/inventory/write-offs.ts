"use server";

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireModule } from "@/lib/portal/staff";
import type { Staff } from "@/lib/portal/client";
import { isAdminStaff, isImsManager } from "@/lib/auth-roles";
import { resourceResult } from "@/lib/resources/result";
import { auditVersion, recordAudit } from "@/lib/audit";
import { mutate, read, refuse, positiveId } from "@/lib/inventory/mutate";
import { decodeCategoryDescription } from "@/lib/resources-suppliers/category-status";
import {
  validateSwoInput,
  hasAnySwoErrors,
  firstSwoErrorMessage,
  SWO_ACTION_NOTE_MAX,
  SWO_MAX_PHOTOS_PER_ITEM,
  type SwoCreateInput,
  type LotAvailabilityMap,
} from "@/lib/inventory/write-off-validation";
import {
  notifyWriteOffApprovalRequested,
  notifyWriteOffRequester,
} from "@/lib/inventory/write-off-notify";
import { checkAndNotifyLowStock, type StockDrop } from "@/lib/inventory/low-stock-notify";
import { formatEmailDate } from "@/lib/notifications/email-format";
import {
  confirmAndLink,
  FileError,
  requestUpload,
  resolveFile,
  MAX_FILE_BYTES,
} from "@/lib/files";
import { writeOffPhotoTarget } from "@/lib/file-routes";
import { filesGateway } from "@/lib/gateway/files";
import { ensureStockWriteOffTables } from "@/lib/inventory/ensure-tables";
import type {
  StockWriteOffDto,
  SwoStatus,
  WriteOffFormData,
  WriteOffFormItemOption,
  WriteOffFormLotOption,
} from "@/components/inventory/write-off/types";

const MODULE = "Inventory";
const DOC_TYPE = "StockWriteOff";
const RETENTION_ITEM_TYPE = "Retention";

function isRetentionItemType(itemType?: string | null): boolean {
  return String(itemType || "").trim().toLowerCase() === "retention";
}

function requireWriteOffViewer(staff: Staff) {
  if (!isAdminStaff(staff) && !isImsManager(staff)) {
    refuse("Only the Inventory Manager and Administrator can access Stock Write-Off.");
  }
}

function requireImsManagerRole(staff: Staff) {
  if (!isImsManager(staff) && !isAdminStaff(staff)) {
    refuse("Only the Inventory Manager and Administrator can perform this action.");
  }
}

function requireImsManagerOnlyRole(staff: Staff) {
  if (!isImsManager(staff)) {
    refuse("Only the Inventory Manager can perform this action.");
  }
}

function requireAdminRole(staff: Staff) {
  if (!isAdminStaff(staff)) {
    refuse("Only the Administrator can approve or reject Stock Write-Off requests.");
  }
}

function formatSwoNumber(year: number, seqNumber: number): string {
  return `SWO-${year}-${String(seqNumber).padStart(4, "0")}`;
}

const WRITE_OFF_INCLUDE = {
  StockWriteOffItems: {
    orderBy: { WriteOffItemId: "asc" as const },
    include: {
      StockWriteOffLines: {
        orderBy: { LineId: "asc" as const },
      },
      StockWriteOffPhotos: {
        orderBy: { PhotoId: "asc" as const },
      },
    },
  },
} satisfies Prisma.StockWriteOffsInclude;

type RawWriteOff = Prisma.StockWriteOffsGetPayload<{ include: typeof WRITE_OFF_INCLUDE }>;

function mapWriteOff(row: RawWriteOff): StockWriteOffDto {
  return {
    writeOffId: row.WriteOffId,
    swoNumber: row.SwoNumber,
    status: row.Status as SwoStatus,
    requestedBy: row.RequestedBy,
    requestedByName: row.RequestedByName || row.RequestedBy,
    requestedAt: row.RequestedAt.toISOString(),
    generalRemarks: row.GeneralRemarks ?? null,
    approvedBy: row.ApprovedBy ?? null,
    approvedByName: row.ApprovedByName ?? null,
    approvedAt: row.ApprovedAt ? row.ApprovedAt.toISOString() : null,
    approvalNotes: row.ApprovalNotes ?? null,
    rejectedBy: row.RejectedBy ?? null,
    rejectedByName: row.RejectedByName ?? null,
    rejectedAt: row.RejectedAt ? row.RejectedAt.toISOString() : null,
    rejectionReason: row.RejectionReason ?? null,
    cancelledBy: row.CancelledBy ?? null,
    cancelledByName: row.CancelledByName ?? null,
    cancelledAt: row.CancelledAt ? row.CancelledAt.toISOString() : null,
    cancelReason: row.CancelReason ?? null,
    removedBy: row.RemovedBy ?? null,
    removedByName: row.RemovedByName ?? null,
    removedAt: row.RemovedAt ? row.RemovedAt.toISOString() : null,
    totalValue: 0,
    updatedAt: row.UpdatedAt.toISOString(),
    items: (row.StockWriteOffItems || []).map((item) => ({
      writeOffItemId: item.WriteOffItemId,
      writeOffId: item.WriteOffId,
      itemId: item.ItemId,
      productId: item.ProductId ?? null,
      itemType: item.ItemType,
      itemName: item.ItemName,
      itemCode: item.ItemCode,
      variantName: item.VariantName,
      uomId: item.UomId,
      uomName: item.UomName,
      hasExpiry: Boolean(item.HasExpiry),
      lines: (item.StockWriteOffLines || []).map((line) => {
        const qty = Number(line.Quantity || 0);
        return {
          lineId: line.LineId,
          writeOffItemId: line.WriteOffItemId,
          lotId: line.LotId,
          lotCode: line.LotCode,
          expiryDate: line.ExpiryDate ? line.ExpiryDate.toISOString().split("T")[0] : null,
          availableBefore: Number(line.AvailableBefore || 0),
          quantity: qty,
          unitCost: 0,
          lineValue: 0,
          reason: line.Reason,
          reasonOther: line.ReasonOther ?? null,
          disposition: line.Disposition,
          dispositionOther: line.DispositionOther ?? null,
          remarks: line.Remarks || "",
          ledgerId: line.LedgerId ? String(line.LedgerId) : null,
        };
      }),
      photos: (item.StockWriteOffPhotos || []).map((p) => ({
        photoId: p.PhotoId,
        writeOffItemId: p.WriteOffItemId,
        fileId: p.FileId,
        fileName: p.FileName,
        contentType: p.ContentType,
        fileSize: p.FileSize,
        uploadedAt: p.UploadedAt.toISOString(),
      })),
    })),
  };
}

export async function listWriteOffs() {
  const staff = await requireModule(MODULE);
  await ensureStockWriteOffTables();
  return read(async () => {
    requireWriteOffViewer(staff);
    if (typeof (prisma as any)?.stockWriteOffs?.findMany !== "function") {
      return resourceResult({ success: true, data: [] });
    }
    const rows = await prisma.stockWriteOffs.findMany({
      orderBy: [{ RequestedAt: "desc" }, { WriteOffId: "desc" }],
      include: WRITE_OFF_INCLUDE,
    });
    return resourceResult({
      success: true,
      data: rows.map(mapWriteOff),
    });
  });
}

export async function getWriteOffFormData() {
  const staff = await requireModule(MODULE);
  await ensureStockWriteOffTables();
  return read(async () => {
    requireWriteOffViewer(staff);

    const year = new Date().getFullYear();
    const [seq, categoryRows, lots, retentionLots, pendingLines] = await Promise.all([
      prisma.documentSequences
        .findUnique({
          where: { DocType_Year: { DocType: DOC_TYPE, Year: year } },
        })
        .catch(() => null),
      prisma.categories.findMany({
        orderBy: { CategoryName: "asc" },
      }),
      prisma.inventoryLots.findMany({
        where: {
          Status: { in: ["Available", "Active", "Expired"] },
          QuantityRemaining: { gt: 0 },
        },
        include: {
          Items: {
            include: {
              Category: true,
              Uom: true,
              UnitOfMeasures_Items_StockUomIdToUnitOfMeasures: true,
              FinishedProducts: true,
            },
          },
          UnitOfMeasures: true,
        },
        orderBy: [{ ExpiryDate: "asc" }, { LotId: "asc" }],
      }),
      prisma.inventoryLots.findMany({
        where: {
          RetentionQuantity: { gt: 0 },
        },
        include: {
          Items: {
            include: {
              Category: true,
              Uom: true,
              UnitOfMeasures_Items_StockUomIdToUnitOfMeasures: true,
              FinishedProducts: true,
            },
          },
          ProductionBatches: {
            select: {
              ProductId: true,
              Recipes: {
                select: {
                  UnitOfMeasures: {
                    select: {
                      UomId: true,
                      Abbreviation: true,
                      Name: true,
                    },
                  },
                },
              },
              FinishedProducts: {
                select: {
                  ProductId: true,
                  Variant: true,
                  Sku: true,
                },
              },
            },
            orderBy: { BatchId: "desc" },
            take: 1,
          },
          UnitOfMeasures: true,
        },
        orderBy: [{ ExpiryDate: "asc" }, { LotId: "asc" }],
      }),
      (async () => {
        try {
          if (typeof prisma?.stockWriteOffLines?.groupBy !== "function") return [];
          return await prisma.stockWriteOffLines.groupBy({
            by: ["LotId"],
            where: {
              StockWriteOffItems: {
                ItemType: { not: RETENTION_ITEM_TYPE },
                StockWriteOffs: {
                  Status: { in: ["Pending Approval", "Approved"] },
                },
              },
            },
            _sum: { Quantity: true },
          });
        } catch {
          return [];
        }
      })(),
    ]);

    const nextSeq = (seq?.LastNumber ?? 0) + 1;
    const nextSwoNumberPreview = formatSwoNumber(year, nextSeq);

    const pendingByLot = new Map<number, number>();
    for (const row of pendingLines) {
      pendingByLot.set(row.LotId, Number(row._sum.Quantity || 0));
    }

    // Build item types list from active non-finished categories + Finished Goods
    const itemTypesMap = new Map<string, boolean>();
    for (const cat of categoryRows) {
      const decoded = decodeCategoryDescription(cat.Description, (cat as any).IsActive);
      if (!decoded.isActive) continue;
      if (cat.CategoryName.toLowerCase().includes("finished")) continue;
      itemTypesMap.set(cat.CategoryName, Boolean(cat.HasExpiry ?? true));
    }

    const now = new Date();
    const itemsMap = new Map<string, WriteOffFormItemOption>();

    for (const lot of lots) {
      const item = lot.Items;
      if (!item || !item.IsActive) continue;

      // Skip seeded demo/test lots if any
      if (
        typeof lot.LotCode === "string" &&
        (lot.LotCode.startsWith("LOT-UJH-2026-") || lot.LotCode.startsWith("LOT-UBH-2026-"))
      ) {
        continue;
      }

      const remaining = Number(lot.QuantityRemaining || 0);
      const reserved = Number(lot.ReservedQuantity || 0);
      const pending = pendingByLot.get(lot.LotId) || 0;
      const available = Number(Math.max(0, remaining - reserved - pending).toFixed(3));
      if (available <= 0) continue;

      const rawCatName = item.Category?.CategoryName || "Uncategorized";
      const fp = (item as any).FinishedProducts?.[0] ?? null;
      const isFinishedGood =
        rawCatName.toLowerCase().includes("finished") || Boolean(fp);
      const itemType = isFinishedGood ? "Finished Goods" : rawCatName;
      const hasExpiry = isFinishedGood
        ? true
        : Boolean(item.Category?.HasExpiry ?? true);

      if (!itemTypesMap.has(itemType) && !isFinishedGood) {
        itemTypesMap.set(itemType, hasExpiry);
      }

      const productId = fp?.ProductId ?? null;
      const variantName = fp?.Variant || "";
      const itemKey = isFinishedGood && productId ? `fg:${productId}` : `item:${item.ItemId}`;
      const uom =
        lot.UnitOfMeasures ??
        item.UnitOfMeasures_Items_StockUomIdToUnitOfMeasures ??
        item.Uom;
      const uomId = uom?.UomId ?? item.UomId;
      const uomName = uom?.Abbreviation || uom?.Name || "Unit";
      const itemCode =
        isFinishedGood && fp?.Sku
          ? fp.Sku
          : item.ItemCode || `SPL-${String(item.ItemId).padStart(4, "0")}`;
      const displayLabel =
        isFinishedGood && variantName
          ? `${item.ItemName} — ${variantName}`
          : item.ItemName;

      const expiryStr =
        hasExpiry && lot.ExpiryDate ? lot.ExpiryDate.toISOString().split("T")[0] : null;
      const isExpired = expiryStr ? new Date(expiryStr).getTime() < now.getTime() : false;

      const lotOption: WriteOffFormLotOption = {
        lotId: lot.LotId,
        lotCode: lot.LotCode,
        itemId: item.ItemId,
        productId,
        variantName,
        expiryDate: expiryStr,
        quantityRemaining: remaining,
        reservedQuantity: reserved,
        pendingWriteOffQuantity: pending,
        availableQuantity: available,
        unitCost: Number(lot.UnitCost || 0),
        uomId,
        uomName,
        isExpired,
      };

      const existing = itemsMap.get(itemKey);
      if (existing) {
        existing.lots.push(lotOption);
      } else {
        itemsMap.set(itemKey, {
          key: itemKey,
          itemId: item.ItemId,
          productId,
          itemType,
          itemName: item.ItemName,
          itemCode,
          variantName,
          displayLabel,
          uomId,
          uomName,
          hasExpiry: hasExpiry && Boolean(expiryStr || isFinishedGood || item.Category?.HasExpiry !== false),
          lots: [lotOption],
        });
      }
    }

    // Build Retention sample lots under their own "Retention" category
    // Keyed off RetentionQuantity > 0 regardless of lot Status (even if sellable stock is Depleted/Consumed)
    for (const lot of retentionLots) {
      const item = lot.Items;
      if (!item) continue;

      if (
        typeof lot.LotCode === "string" &&
        (lot.LotCode.startsWith("LOT-UJH-2026-") || lot.LotCode.startsWith("LOT-UBH-2026-"))
      ) {
        continue;
      }

      const retentionQty = Number(lot.RetentionQuantity || 0);
      const retentionReserved = Math.min(
        retentionQty,
        Math.max(0, Number(lot.RetentionReservedQuantity || 0))
      );
      const available = Number(Math.max(0, retentionQty - retentionReserved).toFixed(3));
      if (available <= 0) continue;

      const linkedFp = (lot as any).ProductionBatches?.[0]?.FinishedProducts ?? null;
      const fp = linkedFp ?? (item as any).FinishedProducts?.[0] ?? null;
      const productId = fp?.ProductId ?? null;
      const variantName = fp?.Variant || "";
      const itemKey = productId ? `ret:fg:${productId}` : `ret:item:${item.ItemId}`;
      const uom =
        lot.UnitOfMeasures ??
        item.UnitOfMeasures_Items_StockUomIdToUnitOfMeasures ??
        item.Uom;
      const recipeUom = (lot as any).ProductionBatches?.[0]?.Recipes?.UnitOfMeasures ?? null;
      const uomId = recipeUom?.UomId ?? uom?.UomId ?? item.UomId;
      const rawUomName =
        recipeUom?.Abbreviation || recipeUom?.Name || uom?.Abbreviation || uom?.Name || "pcs";
      const uomName = /^(g|kg|ml|l|mg|oz|lb)$/i.test(rawUomName.trim()) ? "pcs" : rawUomName;
      const itemCode =
        fp?.Sku || item.ItemCode || `SPL-${String(item.ItemId).padStart(4, "0")}`;
      const displayLabel = variantName
        ? `${item.ItemName} — ${variantName}`
        : item.ItemName;

      const expiryStr = lot.ExpiryDate ? lot.ExpiryDate.toISOString().split("T")[0] : null;
      const isExpired = expiryStr ? new Date(expiryStr).getTime() < now.getTime() : false;

      const lotOption: WriteOffFormLotOption = {
        lotId: lot.LotId,
        lotCode: lot.LotCode,
        itemId: item.ItemId,
        productId,
        variantName,
        expiryDate: expiryStr,
        quantityRemaining: retentionQty,
        reservedQuantity: retentionReserved,
        pendingWriteOffQuantity: retentionReserved,
        availableQuantity: available,
        unitCost: Number(lot.UnitCost || 0),
        uomId,
        uomName,
        isExpired,
      };

      const existing = itemsMap.get(itemKey);
      if (existing) {
        existing.lots.push(lotOption);
      } else {
        itemsMap.set(itemKey, {
          key: itemKey,
          itemId: item.ItemId,
          productId,
          itemType: RETENTION_ITEM_TYPE,
          itemName: item.ItemName,
          itemCode,
          variantName,
          displayLabel,
          uomId,
          uomName,
          hasExpiry: true,
          lots: [lotOption],
        });
      }
    }

    // Always include Finished Goods and Retention in itemTypes
    itemTypesMap.set("Finished Goods", true);
    itemTypesMap.set(RETENTION_ITEM_TYPE, true);

    const data: WriteOffFormData = {
      nextSwoNumberPreview,
      itemTypes: Array.from(itemTypesMap.entries()).map(([name, hasExpiry]) => ({
        name,
        hasExpiry,
      })),
      items: Array.from(itemsMap.values()).sort((a, b) =>
        a.displayLabel.localeCompare(b.displayLabel)
      ),
    };

    return resourceResult({ success: true, data });
  });
}

export async function createWriteOff(body: SwoCreateInput) {
  const staff = await requireModule(MODULE);
  await ensureStockWriteOffTables();
  return mutate(
    staff,
    async (tx) => {
      requireImsManagerRole(staff);

      // First-pass structural validation
      const initialErrors = validateSwoInput(body);
      if (hasAnySwoErrors(initialErrors)) {
        refuse(firstSwoErrorMessage(initialErrors) || "Please fix the validation errors.");
      }

      // Prevent duplicate lot selection across all items in the request
      const seenLotsCheck = new Set<number>();
      for (const it of body.items) {
        for (const l of it.lots) {
          const lId = Number(l.lotId);
          if (seenLotsCheck.has(lId)) {
            refuse(`Duplicate lot detected: Lot ID ${lId} cannot be selected multiple times in the same request.`);
          }
          seenLotsCheck.add(lId);
        }
      }

      // Collect all requested lot IDs and verify live availability inside the Serializable tx
      const retentionLotIds = new Set<number>();
      for (const it of body.items) {
        if (isRetentionItemType(it.itemType)) {
          for (const l of it.lots) retentionLotIds.add(Number(l.lotId));
        }
      }
      const requestedLotIds = body.items.flatMap((it) => it.lots.map((l) => Number(l.lotId)));
      const [dbLots, pendingLines] = await Promise.all([
        tx.inventoryLots.findMany({
          where: { LotId: { in: requestedLotIds } },
          include: {
            Items: {
              include: {
                Category: true,
                Uom: true,
                UnitOfMeasures_Items_StockUomIdToUnitOfMeasures: true,
                FinishedProducts: true,
              },
            },
            ProductionBatches: {
              select: {
                ProductId: true,
                Recipes: {
                  select: {
                    UnitOfMeasures: {
                      select: {
                        UomId: true,
                        Abbreviation: true,
                        Name: true,
                      },
                    },
                  },
                },
                FinishedProducts: {
                  select: {
                    ProductId: true,
                    Variant: true,
                    Sku: true,
                  },
                },
              },
              orderBy: { BatchId: "desc" },
              take: 1,
            },
            UnitOfMeasures: true,
          },
        }),
        (async () => {
          try {
            if (typeof tx?.stockWriteOffLines?.groupBy !== "function") return [];
            return await tx.stockWriteOffLines.groupBy({
              by: ["LotId"],
              where: {
                LotId: { in: requestedLotIds },
                StockWriteOffItems: {
                  ItemType: { not: RETENTION_ITEM_TYPE },
                  StockWriteOffs: {
                    Status: { in: ["Pending Approval", "Approved"] },
                  },
                },
              },
              _sum: { Quantity: true },
            });
          } catch {
            return [];
          }
        })(),
      ]);

      const pendingMap = new Map<number, number>();
      for (const p of pendingLines) {
        pendingMap.set(p.LotId, Number(p._sum.Quantity || 0));
      }

      const lotAvailability: LotAvailabilityMap = {};
      const dbLotById = new Map<number, (typeof dbLots)[number]>();
      for (const lot of dbLots) {
        const isRetention = retentionLotIds.has(lot.LotId);
        const uom =
          lot.UnitOfMeasures ??
          lot.Items?.UnitOfMeasures_Items_StockUomIdToUnitOfMeasures ??
          lot.Items?.Uom;
        const linkedFp = (lot as any).ProductionBatches?.[0]?.FinishedProducts ?? null;
        const fp = linkedFp ?? (lot.Items as any)?.FinishedProducts?.[0] ?? null;

        if (isRetention) {
          const retentionQty = Number(lot.RetentionQuantity || 0);
          if (retentionQty <= 0) continue;
          const retentionReserved = Math.min(
            retentionQty,
            Math.max(0, Number(lot.RetentionReservedQuantity || 0))
          );
          const available = Number(Math.max(0, retentionQty - retentionReserved).toFixed(3));
          const recipeUom = (lot as any).ProductionBatches?.[0]?.Recipes?.UnitOfMeasures ?? null;
          const rawRetUom =
            recipeUom?.Abbreviation || recipeUom?.Name || uom?.Abbreviation || uom?.Name || "pcs";
          const retUomName = /^(g|kg|ml|l|mg|oz|lb)$/i.test(rawRetUom.trim()) ? "pcs" : rawRetUom;
          lotAvailability[lot.LotId] = {
            availableQuantity: available,
            uomName: retUomName,
            lotCode: lot.LotCode,
            itemId: lot.ItemId,
            productId: fp?.ProductId ?? null,
          };
          dbLotById.set(lot.LotId, lot);
          continue;
        }

        if (["Disposed", "Consumed", "Archived"].includes(lot.Status)) continue;
        const remaining = Number(lot.QuantityRemaining || 0);
        const reserved = Number(lot.ReservedQuantity || 0);
        const pending = pendingMap.get(lot.LotId) || 0;
        const available = Number(Math.max(0, remaining - reserved - pending).toFixed(3));

        lotAvailability[lot.LotId] = {
          availableQuantity: available,
          uomName: uom?.Abbreviation || uom?.Name || "Unit",
          lotCode: lot.LotCode,
          itemId: lot.ItemId,
          productId: fp?.ProductId ?? null,
        };
        dbLotById.set(lot.LotId, lot);
      }

      // Full validation with live lot availability
      const fullErrors = validateSwoInput(body, lotAvailability);
      if (hasAnySwoErrors(fullErrors)) {
        refuse(firstSwoErrorMessage(fullErrors) || "Write-off validation failed.");
      }

      // Generate unique SWO number from DocumentSequences (never reused even if rejected/cancelled)
      const now = new Date();
      const year = now.getFullYear();
      const seq = await tx.documentSequences.upsert({
        where: { DocType_Year: { DocType: DOC_TYPE, Year: year } },
        update: { LastNumber: { increment: 1 } },
        create: { DocType: DOC_TYPE, Year: year, LastNumber: 1 },
      });
      const swoNumber = formatSwoNumber(year, seq.LastNumber);

      let totalValue = 0;
      const itemsToCreate: Prisma.StockWriteOffItemsCreateWithoutStockWriteOffsInput[] = [];

      for (const itemInput of body.items) {
        const firstLot = dbLotById.get(Number(itemInput.lots[0].lotId));
        if (!firstLot) {
          refuse("One or more selected batches / lots are no longer available in inventory.");
        }
        const dbItem = firstLot.Items;
        const linkedFp = (firstLot as any).ProductionBatches?.[0]?.FinishedProducts ?? null;
        const fp = linkedFp ?? (dbItem as any)?.FinishedProducts?.[0] ?? null;
        const isRetention = isRetentionItemType(itemInput.itemType);
        const isFinishedGood =
          isRetention ||
          itemInput.itemType.trim().toLowerCase() === "finished goods" ||
          Boolean(fp);
        const hasExpiry = isFinishedGood
          ? true
          : Boolean(dbItem?.Category?.HasExpiry ?? dbItem?.IsExpiryTracked ?? true);
        const uom =
          firstLot.UnitOfMeasures ??
          dbItem?.UnitOfMeasures_Items_StockUomIdToUnitOfMeasures ??
          dbItem?.Uom;
        const recipeUom = (firstLot as any).ProductionBatches?.[0]?.Recipes?.UnitOfMeasures ?? null;
        const uomId = (isRetention ? recipeUom?.UomId : null) ?? uom?.UomId ?? firstLot.UomId ?? 1;
        const rawUomName = isRetention
          ? recipeUom?.Abbreviation || recipeUom?.Name || uom?.Abbreviation || uom?.Name || "pcs"
          : uom?.Abbreviation || uom?.Name || "Unit";
        const uomName =
          isRetention && /^(g|kg|ml|l|mg|oz|lb)$/i.test(rawUomName.trim()) ? "pcs" : rawUomName;
        const itemCode =
          isFinishedGood && fp?.Sku
            ? fp.Sku
            : dbItem?.ItemCode || `SPL-${String(dbItem.ItemId).padStart(4, "0")}`;

        const linesToCreate: Prisma.StockWriteOffLinesCreateWithoutStockWriteOffItemsInput[] = [];

        for (const lotInput of itemInput.lots) {
          const lotRow = dbLotById.get(Number(lotInput.lotId));
          if (!lotRow) {
            refuse(`Selected lot ID ${lotInput.lotId} is no longer available.`);
          }
          const availInfo = lotAvailability[lotRow.LotId] || { availableQuantity: 0 };
          const qty = Number(Number(lotInput.quantity).toFixed(3));

          linesToCreate.push({
            InventoryLots: { connect: { LotId: lotRow.LotId } },
            LotCode: lotRow.LotCode,
            ExpiryDate: hasExpiry && lotRow.ExpiryDate ? new Date(lotRow.ExpiryDate) : null,
            AvailableBefore: availInfo.availableQuantity,
            Quantity: qty,
            UnitCost: 0,
            Reason: lotInput.reason.trim(),
            ReasonOther:
              lotInput.reason.trim() === "Other" ? lotInput.reasonOther?.trim() || null : null,
            Disposition: lotInput.disposition.trim(),
            DispositionOther:
              lotInput.disposition.trim() === "Other"
                ? lotInput.dispositionOther?.trim() || null
                : null,
            Remarks: lotInput.remarks.trim(),
          });
        }

        itemsToCreate.push({
          Items: { connect: { ItemId: dbItem.ItemId } },
          ...(fp?.ProductId
            ? { FinishedProducts: { connect: { ProductId: fp.ProductId } } }
            : {}),
          ItemType: itemInput.itemType.trim(),
          ItemName: dbItem.ItemName,
          ItemCode: itemCode,
          VariantName: fp?.Variant || "",
          UnitOfMeasures: { connect: { UomId: uomId } },
          UomName: uomName,
          HasExpiry: hasExpiry,
          StockWriteOffLines: {
            create: linesToCreate,
          },
        });
      }

      const created = await tx.stockWriteOffs.create({
        data: {
          SwoNumber: swoNumber,
          Status: "Pending Approval",
          RequestedBy: staff.username,
          RequestedByName: staff.name || staff.username,
          RequestedAt: now,
          GeneralRemarks: body.generalRemarks?.trim() || null,
          TotalValue: 0,
          UpdatedAt: now,
          StockWriteOffItems: {
            create: itemsToCreate,
          },
        },
        include: WRITE_OFF_INCLUDE,
      });

      // Reserve affected lots so production requests, stock transfers, or duplicate SWOs cannot allocate them
      for (const item of created.StockWriteOffItems) {
        const isRetention = isRetentionItemType(item.ItemType);
        for (const line of item.StockWriteOffLines) {
          if (line.LotId && Number(line.Quantity) > 0) {
            await tx.inventoryLots.update({
              where: { LotId: line.LotId },
              data: isRetention
                ? { RetentionReservedQuantity: { increment: Number(line.Quantity) } }
                : { ReservedQuantity: { increment: Number(line.Quantity) } },
            });
          }
        }
      }

      const dto = mapWriteOff(created);
      return {
        result: resourceResult({
          success: true,
          message: `Stock Write-Off ${swoNumber} submitted for approval.`,
          data: dto,
        }),
        audit: {
          module: MODULE,
          action: "record.created",
          target: { type: "stock-write-off", id: created.WriteOffId, name: swoNumber },
          description: `${staff.name} submitted Stock Write-Off ${swoNumber} for approval`,
        },
        after: () =>
          notifyWriteOffApprovalRequested(staff, swoNumber, {
            fields: [
              { label: "Requested date", value: formatEmailDate(created.RequestedAt) },
              { label: "Remarks", value: created.GeneralRemarks },
            ],
            items: Array.isArray(dto.items)
              ? dto.items.map((item) => {
                  const lines = Array.isArray(item.lines) ? item.lines : [];
                  const reasons = [...new Set(lines.map((l) => l.reason).filter(Boolean))].join(", ");
                  const qty = lines.reduce((sum, l) => sum + Number(l.quantity || 0), 0);
                  return {
                    name: [item.itemName, item.variantName].filter(Boolean).join(" — "),
                    quantity: qty,
                    uom: item.uomName,
                    extra: reasons || item.itemType,
                  };
                })
              : [],
          }),
      };
    },
    {
      module: MODULE,
      action: "record.created",
      target: { type: "operation", id: "createWriteOff", name: "createWriteOff" },
      description: "Validation refused for createWriteOff",
      version: auditVersion([body]),
    }
  );
}

export async function approveWriteOff(idInput: string | number, notes?: string | null) {
  const staff = await requireModule(MODULE);
  return mutate(
    staff,
    async (tx) => {
      requireAdminRole(staff);
      const id = positiveId(idInput);
      const cleanNotes = (notes ?? "").trim();
      if (cleanNotes.length > SWO_ACTION_NOTE_MAX) {
        refuse(`Notes cannot exceed ${SWO_ACTION_NOTE_MAX} characters.`);
      }

      const existing = await tx.stockWriteOffs.findUnique({
        where: { WriteOffId: id },
      });
      if (!existing) refuse("Stock Write-Off request not found.");
      if (
        existing.RequestedBy &&
        existing.RequestedBy.trim().toLowerCase() === staff.username.trim().toLowerCase()
      ) {
        refuse("You cannot approve your own Stock Write-Off request.");
      }
      if (existing.Status !== "Pending Approval") {
        refuse(
          `Only requests in Pending Approval status can be approved. Current status: ${existing.Status}.`
        );
      }

      const now = new Date();
      const updated = await tx.stockWriteOffs.update({
        where: { WriteOffId: id },
        data: {
          Status: "Approved",
          ApprovedBy: staff.username,
          ApprovedByName: staff.name || staff.username,
          ApprovedAt: now,
          ApprovalNotes: cleanNotes || null,
          UpdatedAt: now,
        },
        include: WRITE_OFF_INCLUDE,
      });

      return {
        result: resourceResult({
          success: true,
          message: `Stock Write-Off ${updated.SwoNumber} approved.`,
          data: mapWriteOff(updated),
        }),
        audit: {
          module: MODULE,
          action: "record.updated",
          target: { type: "stock-write-off", id: updated.WriteOffId, name: updated.SwoNumber },
          description: `${staff.name} approved Stock Write-Off ${updated.SwoNumber}`,
        },
        after: () => notifyWriteOffRequester(updated.RequestedBy, "approved", updated.SwoNumber, staff),
      };
    },
    {
      module: MODULE,
      action: "record.updated",
      target: { type: "operation", id: String(idInput), name: "approveWriteOff" },
      description: "Validation refused for approveWriteOff",
      version: auditVersion([idInput, notes]),
    }
  );
}

export async function rejectWriteOff(idInput: string | number, reasonInput: string) {
  const staff = await requireModule(MODULE);
  return mutate(
    staff,
    async (tx) => {
      requireAdminRole(staff);
      const id = positiveId(idInput);
      const reason = (reasonInput ?? "").trim();
      if (!reason) refuse("A rejection reason is required.");
      if (reason.length > SWO_ACTION_NOTE_MAX) {
        refuse(`Rejection reason cannot exceed ${SWO_ACTION_NOTE_MAX} characters.`);
      }

      const existing = await tx.stockWriteOffs.findUnique({
        where: { WriteOffId: id },
      });
      if (!existing) refuse("Stock Write-Off request not found.");
      if (existing.Status !== "Pending Approval") {
        refuse(
          `Only requests in Pending Approval status can be rejected. Current status: ${existing.Status}.`
        );
      }

      const now = new Date();
      const updated = await tx.stockWriteOffs.update({
        where: { WriteOffId: id },
        data: {
          Status: "Rejected",
          RejectedBy: staff.username,
          RejectedByName: staff.name || staff.username,
          RejectedAt: now,
          RejectionReason: reason,
          UpdatedAt: now,
        },
        include: WRITE_OFF_INCLUDE,
      });

      // Release reserved quantities on the affected lots
      for (const item of updated.StockWriteOffItems) {
        const isRetention = isRetentionItemType(item.ItemType);
        for (const line of item.StockWriteOffLines) {
          if (line.LotId && Number(line.Quantity) > 0) {
            const lot = await tx.inventoryLots.findUnique({ where: { LotId: line.LotId } });
            if (lot) {
              if (isRetention) {
                const toRelease = Math.min(Number(lot.RetentionReservedQuantity || 0), Number(line.Quantity));
                if (toRelease > 0) {
                  await tx.inventoryLots.update({
                    where: { LotId: line.LotId },
                    data: {
                      RetentionReservedQuantity: { decrement: toRelease },
                    },
                  });
                }
              } else {
                const toRelease = Math.min(Number(lot.ReservedQuantity || 0), Number(line.Quantity));
                if (toRelease > 0) {
                  await tx.inventoryLots.update({
                    where: { LotId: line.LotId },
                    data: {
                      ReservedQuantity: { decrement: toRelease },
                    },
                  });
                }
              }
            }
          }
        }
      }

      return {
        result: resourceResult({
          success: true,
          message: `Stock Write-Off ${updated.SwoNumber} has been rejected. Number ${updated.SwoNumber} is now permanently retired.`,
          data: mapWriteOff(updated),
        }),
        audit: {
          module: MODULE,
          action: "record.updated",
          target: { type: "stock-write-off", id: updated.WriteOffId, name: updated.SwoNumber },
          description: `${staff.name} rejected Stock Write-Off ${updated.SwoNumber}: ${reason}`,
        },
        after: () => notifyWriteOffRequester(updated.RequestedBy, "rejected", updated.SwoNumber, staff),
      };
    },
    {
      module: MODULE,
      action: "record.updated",
      target: { type: "operation", id: String(idInput), name: "rejectWriteOff" },
      description: "Validation refused for rejectWriteOff",
      version: auditVersion([idInput, reasonInput]),
    }
  );
}

export async function cancelWriteOff(idInput: string | number, reasonInput: string) {
  const staff = await requireModule(MODULE);
  return mutate(
    staff,
    async (tx) => {
      requireImsManagerRole(staff);
      const id = positiveId(idInput);
      const reason = (reasonInput ?? "").trim();
      if (!reason) refuse("A cancellation reason is required.");
      if (reason.length > SWO_ACTION_NOTE_MAX) {
        refuse(`Cancellation reason cannot exceed ${SWO_ACTION_NOTE_MAX} characters.`);
      }

      const existing = await tx.stockWriteOffs.findUnique({
        where: { WriteOffId: id },
      });
      if (!existing) refuse("Stock Write-Off request not found.");
      if (existing.Status !== "Pending Approval") {
        refuse(
          `Only requests in Pending Approval status can be cancelled. Approved or processed requests cannot be cancelled.`
        );
      }

      const now = new Date();
      const updated = await tx.stockWriteOffs.update({
        where: { WriteOffId: id },
        data: {
          Status: "Cancelled",
          CancelledBy: staff.username,
          CancelledByName: staff.name || staff.username,
          CancelledAt: now,
          CancelReason: reason,
          UpdatedAt: now,
        },
        include: WRITE_OFF_INCLUDE,
      });

      // Release reserved quantities on the affected lots
      for (const item of updated.StockWriteOffItems) {
        const isRetention = isRetentionItemType(item.ItemType);
        for (const line of item.StockWriteOffLines) {
          if (line.LotId && Number(line.Quantity) > 0) {
            const lot = await tx.inventoryLots.findUnique({ where: { LotId: line.LotId } });
            if (lot) {
              if (isRetention) {
                const toRelease = Math.min(Number(lot.RetentionReservedQuantity || 0), Number(line.Quantity));
                if (toRelease > 0) {
                  await tx.inventoryLots.update({
                    where: { LotId: line.LotId },
                    data: {
                      RetentionReservedQuantity: { decrement: toRelease },
                    },
                  });
                }
              } else {
                const toRelease = Math.min(Number(lot.ReservedQuantity || 0), Number(line.Quantity));
                if (toRelease > 0) {
                  await tx.inventoryLots.update({
                    where: { LotId: line.LotId },
                    data: {
                      ReservedQuantity: { decrement: toRelease },
                    },
                  });
                }
              }
            }
          }
        }
      }

      return {
        result: resourceResult({
          success: true,
          message: `Stock Write-Off ${updated.SwoNumber} has been cancelled. Number ${updated.SwoNumber} is now permanently retired.`,
          data: mapWriteOff(updated),
        }),
        audit: {
          module: MODULE,
          action: "record.updated",
          target: { type: "stock-write-off", id: updated.WriteOffId, name: updated.SwoNumber },
          description: `${staff.name} cancelled Stock Write-Off ${updated.SwoNumber}: ${reason}`,
        },
      };
    },
    {
      module: MODULE,
      action: "record.updated",
      target: { type: "operation", id: String(idInput), name: "cancelWriteOff" },
      description: "Validation refused for cancelWriteOff",
      version: auditVersion([idInput, reasonInput]),
    }
  );
}

export async function removeWriteOffFromInventory(idInput: string | number) {
  const staff = await requireModule(MODULE);
  return mutate(
    staff,
      async (tx) => {
        requireImsManagerOnlyRole(staff);
        const id = positiveId(idInput);

      const writeOff = await tx.stockWriteOffs.findUnique({
        where: { WriteOffId: id },
        include: WRITE_OFF_INCLUDE,
      });

      if (!writeOff) refuse("Stock Write-Off request not found.");
      if (writeOff.Status === "Removed") {
        refuse(`Stock Write-Off ${writeOff.SwoNumber} has already been removed from inventory.`);
      }
      if (writeOff.Status !== "Approved") {
        refuse(
          `Only Approved Stock Write-Off requests can be removed from inventory. Current status: ${writeOff.Status}.`
        );
      }

      const now = new Date();
      const stockDrops: StockDrop[] = [];

      // Re-verify all lots have sufficient quantity before deducting
      for (const item of writeOff.StockWriteOffItems) {
        const isRetention = isRetentionItemType(item.ItemType);
        for (const line of item.StockWriteOffLines) {
          const lot = await tx.inventoryLots.findUnique({
            where: { LotId: line.LotId },
          });
          if (!lot) {
            refuse(`Lot ${line.LotCode} for ${item.ItemName} no longer exists.`);
          }
          const qtyToRemove = Number(line.Quantity || 0);

          const reasonLabel =
            line.Reason === "Other" && line.ReasonOther
              ? `Other (${line.ReasonOther})`
              : line.Reason;
          const dispositionLabel =
            line.Disposition === "Other" && line.DispositionOther
              ? `Other (${line.DispositionOther})`
              : line.Disposition;

          if (isRetention) {
            const retentionRemaining = Number(lot.RetentionQuantity || 0);
            if (qtyToRemove > retentionRemaining + 1e-9) {
              refuse(
                `Insufficient retention stock on lot ${lot.LotCode} (${item.ItemName}). Needed: ${qtyToRemove} ${item.UomName}, currently retained: ${retentionRemaining} ${item.UomName}.`
              );
            }

            const newRetention = Number(Math.max(0, retentionRemaining - qtyToRemove).toFixed(3));
            const toReleaseRet = Math.min(Number(lot.RetentionReservedQuantity || 0), qtyToRemove);
            const newRetReserved = Number(
              Math.max(0, Number(lot.RetentionReservedQuantity || 0) - toReleaseRet).toFixed(3)
            );

            // 1. Update ONLY RetentionQuantity & RetentionReservedQuantity — never touch sellable QuantityRemaining or CurrentStock
            await tx.inventoryLots.update({
              where: { LotId: lot.LotId },
              data: {
                RetentionQuantity: newRetention,
                RetentionReservedQuantity: newRetReserved,
              },
            });

            // 2. Create StockLedgers audit row for retention write-off
            const ledger = await tx.stockLedgers.create({
              data: {
                LotId: lot.LotId,
                ItemId: item.ItemId,
                LocationId: lot.LocationId,
                MovementType: "RETENTION_WRITE_OFF",
                Quantity: -qtyToRemove,
                UomId: lot.UomId,
                UnitCost: 0,
                ReferenceType: "StockWriteOff",
                ReferenceId: writeOff.SwoNumber,
                UserId: staff.username,
                UserName: staff.name || staff.username,
                PostedAt: now,
                Notes: `Retention Stock Write-Off ${writeOff.SwoNumber} — Reason: ${reasonLabel} | Disposition: ${dispositionLabel} | ${line.Remarks}`,
              },
            });

            // 3. Link ledger row back to the write-off line
            await tx.stockWriteOffLines.update({
              where: { LineId: line.LineId },
              data: { LedgerId: ledger.LedgerId },
            });
            continue;
          }

          const remaining = Number(lot.QuantityRemaining || 0);

          if (qtyToRemove > remaining + 1e-9) {
            refuse(
              `Insufficient stock on lot ${lot.LotCode} (${item.ItemName}). Needed: ${qtyToRemove} ${item.UomName}, currently remaining: ${remaining} ${item.UomName}.`
            );
          }

          const newRemaining = Number(Math.max(0, remaining - qtyToRemove).toFixed(3));
          const toReleaseReservation = Math.min(Number(lot.ReservedQuantity || 0), qtyToRemove);
          const newReserved = Number(Math.max(0, Number(lot.ReservedQuantity || 0) - toReleaseReservation).toFixed(3));

          // 1. Update InventoryLots with exact newRemaining and newReserved, mark Depleted if 0
          await tx.inventoryLots.update({
            where: { LotId: lot.LotId },
            data: {
              QuantityRemaining: newRemaining,
              ReservedQuantity: newReserved,
              ...(newRemaining <= 0 ? { Status: "Depleted" } : {}),
            },
          });

          // 2. Decrement Inventories.CurrentStock for (ItemId, LocationId)
          const inv = await tx.inventories.findUnique({
            where: {
              ItemId_LocationId: {
                ItemId: item.ItemId,
                LocationId: lot.LocationId,
              },
            },
          });
          if (inv) {
            const previousStock = Number(inv.CurrentStock || 0);
            const nextStock = Number(Math.max(0, previousStock - qtyToRemove).toFixed(3));
            await tx.inventories.update({
              where: {
                ItemId_LocationId: {
                  ItemId: item.ItemId,
                  LocationId: lot.LocationId,
                },
              },
              data: {
                CurrentStock: nextStock,
              },
            });
            stockDrops.push({
              itemId: item.ItemId,
              locationId: lot.LocationId,
              previousStock,
              currentStock: nextStock,
            });
          }

          // 3. Create StockLedgers audit row
          const ledger = await tx.stockLedgers.create({
            data: {
              LotId: lot.LotId,
              ItemId: item.ItemId,
              LocationId: lot.LocationId,
              MovementType: "WRITE_OFF",
              Quantity: -qtyToRemove,
              UomId: lot.UomId,
              UnitCost: 0,
              ReferenceType: "StockWriteOff",
              ReferenceId: writeOff.SwoNumber,
              UserId: staff.username,
              UserName: staff.name || staff.username,
              PostedAt: now,
              Notes: `Stock Write-Off ${writeOff.SwoNumber} — Reason: ${reasonLabel} | Disposition: ${dispositionLabel} | ${line.Remarks}`,
            },
          });

          // 4. Link ledger row back to the write-off line
          await tx.stockWriteOffLines.update({
            where: { LineId: line.LineId },
            data: { LedgerId: ledger.LedgerId },
          });
        }
      }

      const updated = await tx.stockWriteOffs.update({
        where: { WriteOffId: id },
        data: {
          Status: "Removed",
          RemovedBy: staff.username,
          RemovedByName: staff.name || staff.username,
          RemovedAt: now,
          UpdatedAt: now,
        },
        include: WRITE_OFF_INCLUDE,
      });

      return {
        result: resourceResult({
          success: true,
          message: `Items for ${updated.SwoNumber} have been removed from inventory.`,
          data: mapWriteOff(updated),
        }),
        audit: {
          module: MODULE,
          action: "record.updated",
          target: { type: "stock-write-off", id: updated.WriteOffId, name: updated.SwoNumber },
          description: `${staff.name} removed inventory items for Stock Write-Off ${updated.SwoNumber}`,
        },
        after: stockDrops.length > 0 ? () => checkAndNotifyLowStock(stockDrops) : undefined,
      };
    },
    {
      module: MODULE,
      action: "record.updated",
      target: { type: "operation", id: String(idInput), name: "removeWriteOffFromInventory" },
      description: "Validation refused for removeWriteOffFromInventory",
      version: auditVersion([idInput]),
    }
  );
}

/**
 * Uploads an optional supporting evidence photo for a StockWriteOffItems record.
 * The bytes go only to file storage; the row keeps the file id. If file storage cannot be reached,
 * nothing is saved and the user is asked to retry.
 */
export async function uploadWriteOffPhotoDirect(writeOffItemIdInput: number, formData: FormData) {
  const staff = await requireModule(MODULE);
  requireWriteOffViewer(staff);
  const writeOffItemId = positiveId(writeOffItemIdInput);

  const file = formData.get("file");
  if (!file || !(file instanceof File)) {
    return resourceResult({ success: false, message: "No image file provided." });
  }

  let contentType = (file.type || "image/jpeg").toLowerCase();
  if (contentType === "image/jpg") contentType = "image/jpeg";
  if (!["image/jpeg", "image/png", "image/webp"].includes(contentType)) {
    return resourceResult({
      success: false,
      message: "Only JPG, PNG, or WEBP images are allowed.",
    });
  }

  if (file.size <= 0 || file.size > MAX_FILE_BYTES) {
    return resourceResult({
      success: false,
      message: "Each photo must be between 1 byte and 10 MB.",
    });
  }

  const itemExists = await prisma.stockWriteOffItems.findUnique({
    where: { WriteOffItemId: writeOffItemId },
    include: { _count: { select: { StockWriteOffPhotos: true } } },
  });
  if (!itemExists) {
    return resourceResult({ success: false, message: "Write-Off item not found." });
  }
  if (itemExists._count.StockWriteOffPhotos >= SWO_MAX_PHOTOS_PER_ITEM) {
    return resourceResult({
      success: false,
      message: `Maximum of ${SWO_MAX_PHOTOS_PER_ITEM} photos per item reached.`,
    });
  }

  const filename = (file.name || "evidence.jpg").slice(0, 250);
  const buffer = Buffer.from(await file.arrayBuffer());

  // Create placeholder photo row first so writeOffPhotoTarget has a record ID to link
  const createdPhoto = await prisma.stockWriteOffPhotos.create({
    data: {
      WriteOffItemId: writeOffItemId,
      FileId: "",
      FileName: filename,
      ContentType: contentType,
      FileSize: file.size,
    },
  });

  try {
    const address = await requestUpload(
      filesGateway,
      staff,
      {
        kind: "write-off-photo",
        filename,
        contentType,
        size: file.size,
      },
      writeOffPhotoTarget,
      createdPhoto.PhotoId
    );

    if (!address?.uploadUrl || !address?.id) {
      throw new Error("Invalid upload address from file gateway.");
    }

    const stored = await fetch(address.uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": contentType },
      body: buffer,
      signal: AbortSignal.timeout(30_000),
    });

    if (!stored.ok) {
      throw new Error(`Storage upload failed with status ${stored.status}`);
    }

    await confirmAndLink(filesGateway, staff, writeOffPhotoTarget, createdPhoto.PhotoId, address.id);

    await recordAudit(staff, {
      module: MODULE,
      action: "record.updated",
      version: auditVersion(address.id),
      target: {
        type: "stock-write-off-photo",
        id: createdPhoto.PhotoId,
        name: filename,
      },
      description: `${staff.name} uploaded evidence photo ${filename} for write-off item ${writeOffItemId}`,
    });

    return resourceResult({
      success: true,
      data: { photoId: createdPhoto.PhotoId, fileId: address.id, fileName: filename },
    });
  } catch (error) {
    // Photos live only in file storage: on failure drop the placeholder row so the user can retry.
    await prisma.stockWriteOffPhotos.delete({ where: { PhotoId: createdPhoto.PhotoId } }).catch(() => {});
    console.warn("Write-off photo upload failed:", error);
    return resourceResult({
      success: false,
      message:
        error instanceof FileError
          ? error.message
          : "The file storage service could not be reached for this photo.",
    });
  }
}

export async function resolveWriteOffPhoto(photoIdInput: number) {
  const staff = await requireModule(MODULE);
  return read(async () => {
    requireWriteOffViewer(staff);
    const photoId = positiveId(photoIdInput);
    const photo = await prisma.stockWriteOffPhotos.findUnique({
      where: { PhotoId: photoId },
    });
    if (!photo) {
      return resourceResult({ success: false, message: "Photo not found." });
    }
    const resolved = await resolveFile(filesGateway, staff, photo.FileId);
    return resourceResult({ success: true, data: resolved });
  });
}
