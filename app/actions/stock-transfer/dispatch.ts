"use server";
import { auditVersion } from "@/lib/audit";

/* eslint-disable @typescript-eslint/no-explicit-any -- Retain existing transfer DTOs during migration. */
import { requireModule } from "@/lib/portal/staff";
import { resourceResult } from "@/lib/resources/result";
import { mutate, refuse, positiveId, validateInput, saved } from "@/lib/stock-transfer/operations";
import { dispatchTransferManifestToPos } from "@/lib/pos/client";
import { ensureBranchRequestColumns } from "@/lib/stock-transfer/ensure-branch-request-tables";
import { isAdminStaff } from "@/lib/auth-roles";
import { getTodayDateString } from "@/lib/date-limits";
import { isFileId, linkSavedFile, TRANSFER_DISPATCH_PROOF } from "@/lib/files";
import { filesGateway } from "@/lib/gateway/files";
import { checkAndNotifyLowStock, type StockDrop } from "@/lib/inventory/low-stock-notify";

export async function dispatchTransfer(idInput: number, body: any = {}) {
  const staff = await requireModule("Stock Transfer");
  await ensureBranchRequestColumns();
  return mutate(staff, async (tx) => {
    if (isAdminStaff(staff)) {
      return refuse("Admin accounts have view and approval access only and cannot dispatch stock transfers.");
    }
    validateInput(body);
    const transferId = positiveId(idInput);
    if (isNaN(transferId)) {
      return refuse("Invalid transfer ID.");
    }
    const { driverName, vehiclePlate, courierName, actualDispatchDate, actualDispatchTime, proofFileName, proofDataUrl, notes } = body;

    if (actualDispatchDate !== undefined && actualDispatchDate !== null) {
      const dateStr = String(actualDispatchDate).split("T")[0];
      const todayStr = getTodayDateString();
      if (dateStr < todayStr) {
        return refuse("Actual dispatch date cannot be in the past.");
      }
    }

    if ("proofFileName" in body && !String(proofFileName || "").trim()) {
      return refuse("Dispatch proof document or photo is required.");
    }

    let dispatchProofFileId: string | null =
      typeof proofDataUrl === "string" && isFileId(proofDataUrl.trim()) ? proofDataUrl.trim() : null;
    let finalNotes = notes;
    if (notes && typeof notes === "string") {
      let parsed: any = null;
      try {
        parsed = JSON.parse(notes);
      } catch {
        parsed = null;
      }
      if (parsed && typeof parsed === "object") {
        if ("proofFileName" in parsed && !String(parsed.proofFileName || "").trim()) {
          return refuse("Dispatch proof document or photo is required.");
        }
        if (!dispatchProofFileId) {
          const candidate =
            typeof parsed.proofFileId === "string"
              ? parsed.proofFileId.trim()
              : typeof parsed.proofDataUrl === "string"
                ? parsed.proofDataUrl.trim()
                : "";
          if (candidate && isFileId(candidate)) {
            dispatchProofFileId = candidate;
          }
        }
        if (parsed.actualDispatchDate) {
          const dStr = String(parsed.actualDispatchDate).split("T")[0];
          if (dStr < getTodayDateString()) {
            return refuse("Actual dispatch date cannot be in the past.");
          }
        }
        parsed.releasedBy = staff.name?.trim() || staff.username;
        delete parsed.odometerReading;
        delete parsed.vehicleSealNumber;
        finalNotes = JSON.stringify(parsed);
      }
    }

    const transfer = await tx.stockTransfers.findUnique({
      where: { TransferId: transferId },
      include: {
        FinishedProducts: { include: { Items: true } },
        Locations_StockTransfers_SourceLocationIdToLocations: true,
        Locations_StockTransfers_DestLocationIdToLocations: true,
        BranchRequests: { include: { BranchRequestItems: true } },
        StockTransferRequests: {
          include: {
            BranchRequests: { include: { BranchRequestItems: true } },
          },
        },
      },
    });

    if (!transfer) {
      return refuse("Stock transfer not found.");
    }

    if (transfer.Status !== "Scheduled") {
      return refuse(`Cannot dispatch transfer in '${transfer.Status}' status. Only 'Scheduled' transfers can be dispatched.`);
    }

    const transferQty = Number(transfer.TransferQuantity);
    if (!Number.isFinite(transferQty) || transferQty <= 0) refuse("Invalid transfer quantity.");
    const itemId = transfer.FinishedProducts.ItemId;
    const sourceLocId = transfer.SourceLocationId;

    // 1. Fetch active commissary lots sorted FEFO strictly belonging to this product variant
    let lots = await tx.inventoryLots.findMany({
      where: {
        ItemId: itemId,
        ProductionBatches: {
          some: { ProductId: transfer.ProductId },
        },
        LocationId: sourceLocId,
        OR: [{ ExpiryDate: null }, { ExpiryDate: { gt: new Date() } }],
        Status: { in: ["Active", "Available"] },
        QuantityRemaining: { gt: 0 },
      },
      orderBy: [{ ExpiryDate: "asc" }, { LotId: "asc" }],
    });

    if (lots.length === 0) {
      lots = await tx.inventoryLots.findMany({
        where: {
          ItemId: itemId,
          ProductionBatches: {
            some: { ProductId: transfer.ProductId },
          },
          OR: [{ ExpiryDate: null }, { ExpiryDate: { gt: new Date() } }],
          Status: { in: ["Active", "Available"] },
          QuantityRemaining: { gt: 0 },
        },
        orderBy: [{ ExpiryDate: "asc" }, { LotId: "asc" }],
      });
    }

    // Fallback if no batch-linked lots exist and item only has one variant
    if (lots.length === 0) {
      const variantCount = await tx.finishedProducts.count({
        where: { ItemId: itemId },
      });
      if (variantCount <= 1) {
        lots = await tx.inventoryLots.findMany({
          where: {
            ItemId: itemId,
            LocationId: sourceLocId,
            OR: [{ ExpiryDate: null }, { ExpiryDate: { gt: new Date() } }],
            Status: { in: ["Active", "Available"] },
            QuantityRemaining: { gt: 0 },
          },
          orderBy: [{ ExpiryDate: "asc" }, { LotId: "asc" }],
        });
        if (lots.length === 0) {
          lots = await tx.inventoryLots.findMany({
            where: {
              ItemId: itemId,
              OR: [{ ExpiryDate: null }, { ExpiryDate: { gt: new Date() } }],
              Status: { in: ["Active", "Available"] },
              QuantityRemaining: { gt: 0 },
            },
            orderBy: [{ ExpiryDate: "asc" }, { LotId: "asc" }],
          });
        }
      }
    }

    // 1b. Check if this transfer has lot reservations under its parent request
    const reservedLotsMap: Record<number, number> = {};
    if (transfer.RequestId) {
      const strItem = await tx.stockTransferRequestItems.findFirst({
        where: {
          RequestId: transfer.RequestId,
          ProductId: transfer.ProductId,
        },
      });
      if (strItem?.SuggestedLots && Array.isArray(strItem.SuggestedLots)) {
        for (const sLot of strItem.SuggestedLots as any[]) {
          if (sLot.lotId && sLot.qty > 0) {
            reservedLotsMap[sLot.lotId] = (reservedLotsMap[sLot.lotId] || 0) + Number(sLot.qty);
          }
        }
      }
    }

    let remainingToDeduct = transferQty;
    const lotDeductions: Array<{ lotId: number; deducted: number }> = [];

    for (const lot of lots) {
      if (remainingToDeduct <= 0) break;

      const currentRem = Number(lot.QuantityRemaining);
      const currentReserved = Number(lot.ReservedQuantity || 0);

      // How much of this lot's reserved quantity belongs to this transfer request
      const reservedForThis = Math.min(currentReserved, reservedLotsMap[lot.LotId] || 0);
      const unreservedInLot = Math.max(0, currentRem - currentReserved);

      // Available to deduct for this transfer includes its own reservation plus any unreserved stock
      const availableForThis = unreservedInLot + reservedForThis;
      const toDeduct = Math.min(availableForThis, remainingToDeduct);
      if (toDeduct <= 0) continue;

      // How much to deduct from ReservedQuantity (clearing the reservation as we deduct)
      const reservedToDeduct = Math.min(reservedForThis, toDeduct);

      await tx.inventoryLots.update({
        where: { LotId: lot.LotId },
        data: {
          QuantityRemaining: { decrement: toDeduct },
          ...(reservedToDeduct > 0 ? { ReservedQuantity: { decrement: reservedToDeduct } } : {}),
          Status: currentRem - toDeduct <= 0 ? "Depleted" : "Active",
        },
      });

      lotDeductions.push({ lotId: lot.LotId, deducted: toDeduct });
      remainingToDeduct -= toDeduct;
      if (reservedLotsMap[lot.LotId]) {
        reservedLotsMap[lot.LotId] -= reservedToDeduct;
      }
    }

    if (remainingToDeduct > 0.001) {
      return refuse(
        `Insufficient commissary stock to dispatch ${transferQty} units. Shortage of ${remainingToDeduct.toFixed(2)} units.`
      );
    }

    // 2. Update Inventories table for Commissary location
    const inventory = await tx.inventories.findUnique({
      where: {
        ItemId_LocationId: {
          ItemId: itemId,
          LocationId: sourceLocId,
        },
      },
    });

    const stockDrops: StockDrop[] = [];
    if (!inventory || Number(inventory.CurrentStock) < transferQty) {
      const altInv = await tx.inventories.findFirst({
        where: { ItemId: itemId, CurrentStock: { gte: transferQty } },
      });
      if (altInv) {
        const previousStock = Number(altInv.CurrentStock);
        await tx.inventories.update({
          where: { ItemId_LocationId: { ItemId: itemId, LocationId: altInv.LocationId } },
          data: { CurrentStock: { decrement: transferQty } },
        });
        stockDrops.push({
          itemId,
          locationId: altInv.LocationId,
          previousStock,
          currentStock: previousStock - transferQty,
        });
      } else {
        return refuse("Insufficient source inventory.");
      }
    } else {
      const previousStock = Number(inventory.CurrentStock);
      await tx.inventories.update({
        where: {
          ItemId_LocationId: {
            ItemId: itemId,
            LocationId: sourceLocId,
          },
        },
        data: {
          CurrentStock: { decrement: transferQty },
        },
      });
      stockDrops.push({
        itemId,
        locationId: sourceLocId,
        previousStock,
        currentStock: previousStock - transferQty,
      });
    }

    // 3. Mark transfer as Dispatched and unify TransferNumber with parent STR number
    const unifiedNumber =
      transfer.StockTransferRequests?.RequestNumber ||
      transfer.TransferNumber ||
      `STR-${new Date().getFullYear()}-${String(transfer.RequestId || transfer.TransferId).padStart(4, "0")}`;

    const updatedTransfer = await tx.stockTransfers.update({
      where: { TransferId: transferId },
      data: {
        TransferNumber: unifiedNumber,
        Status: "Dispatched",
        DispatchedDate: new Date(),
        DriverName: driverName || transfer.DriverName,
        VehiclePlate: vehiclePlate || transfer.VehiclePlate,
        CourierName: courierName || transfer.CourierName,
        Notes: finalNotes ? (transfer.Notes ? `${transfer.Notes} | ${finalNotes}` : finalNotes) : transfer.Notes,
      },
    });

    // 4. Update parent STR if present
    if (transfer.RequestId) {
      const remainingScheduled = await tx.stockTransfers.count({
        where: {
          RequestId: transfer.RequestId,
          Status: { in: ["Pending", "Scheduled"] },
          TransferId: { not: transferId },
        },
      });

      if (remainingScheduled === 0) {
        await tx.stockTransferRequests.update({
          where: { RequestId: transfer.RequestId },
          data: { Status: "Dispatched" },
        });
      }
    }

    // 5. Link POS stockRequestId safely (POS enforces 1 manifest per stockRequestId;
    // attach stockRequestId on first dispatched delivery and omit on subsequent split transfers)
    const linkedBranchReq =
      transfer.BranchRequests ?? transfer.StockTransferRequests?.BranchRequests ?? null;
    let posStockRequestId: string | undefined;
    let requestedSkuForPos: string | undefined;
    if (linkedBranchReq) {
      const matchedBrItem = (linkedBranchReq.BranchRequestItems || []).find(
        (i: any) => i.ProductId === transfer.ProductId
      );
      if (matchedBrItem?.Sku) {
        requestedSkuForPos = matchedBrItem.Sku;
      }
      if (!linkedBranchReq.PosManifestLinked) {
        posStockRequestId = linkedBranchReq.RequestNumber;
        await tx.branchRequests.update({
          where: { BranchRequestId: linkedBranchReq.BranchRequestId },
          data: { PosManifestLinked: true },
        });
      }
      await tx.branchRequestItems.updateMany({
        where: {
          BranchRequestId: linkedBranchReq.BranchRequestId,
          ProductId: transfer.ProductId,
        },
        data: {
          DispatchedQuantity: { increment: transferQty },
        },
      });
    }

    const destBranchName =
      transfer.Locations_StockTransfers_DestLocationIdToLocations?.LocationName || "Store Branch";

    return saved(
      staff,
      "stock-transfer",
      transfer.TransferId,
      transfer.TransferNumber || String(transfer.TransferId),
      "stock_transfer.dispatched",
      resourceResult({
        success: true,
        message: "Transfer dispatched successfully and commissary stock deducted.",
        data: {
          transferId: updatedTransfer.TransferId,
          transferNumber: updatedTransfer.TransferNumber,
          status: updatedTransfer.Status,
          dispatchedDate: updatedTransfer.DispatchedDate?.toISOString(),
          lotDeductions,
        },
      }),
      // Link dispatch proof in file storage & sync external POS asynchronously after DB commit
      async () => {
        if (stockDrops.length > 0) {
          await checkAndNotifyLowStock(stockDrops);
        }
        if (dispatchProofFileId) {
          await linkSavedFile(filesGateway, staff, TRANSFER_DISPATCH_PROOF, transfer.TransferId, dispatchProofFileId);
        }
        try {
          await dispatchTransferManifestToPos({
            transferId: unifiedNumber,
            ...(posStockRequestId ? { stockRequestId: posStockRequestId } : {}),
            sourceLocation: {
              locationId: "999",
              locationName:
                transfer.Locations_StockTransfers_SourceLocationIdToLocations?.LocationName ||
                "Commissary",
            },
            destinationLocation: {
              branchId: String(transfer.DestLocationId),
              branchName: destBranchName,
            },
            transferDate: new Date().toISOString(),
            status: "In Transit",
            products: [
              {
                productId: transfer.FinishedProducts?.Items?.ItemCode || `SCM-PRD-${transfer.ProductId}`,
                sku: requestedSkuForPos || transfer.FinishedProducts?.Sku || `SKU-${transfer.ProductId}`,
                productName: transfer.FinishedProducts?.Items?.ItemName || "Finished Product",
                quantity: transferQty,
              },
            ],
          });
        } catch (err: any) {
          console.warn("[POS-TRANSFER-DISPATCH-WARN]", err?.message);
        }
      }
    );
  }, { module: "Stock Transfer", action: "stock_transfer.dispatched", target: { type: "operation", id: String(idInput), name: "dispatchTransfer" }, description: "Validation refused for dispatchTransfer", version: auditVersion([idInput, body]) });
}
