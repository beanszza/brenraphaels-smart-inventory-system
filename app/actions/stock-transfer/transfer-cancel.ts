"use server";
import { auditVersion } from "@/lib/audit";

/* eslint-disable @typescript-eslint/no-explicit-any -- Retain existing transfer DTOs during migration. */
import { requireModule } from "@/lib/portal/staff";
import { resourceResult } from "@/lib/resources/result";
import { mutate, refuse, positiveId, validateInput, saved } from "@/lib/stock-transfer/operations";
export async function cancelTransfer(idInput: number, body: any = {}) {
  const staff = await requireModule("Stock Transfer");
  return mutate(staff, async (tx) => {
validateInput(body);
    const transferId = positiveId(idInput);
    if (isNaN(transferId)) {
      return refuse("Invalid transfer ID.");
    }
    const { reason = "Cancelled by user" } = body;

    const transfer = await tx.stockTransfers.findUnique({
      where: { TransferId: transferId },
    });

    if (!transfer) {
      return refuse("Stock transfer not found.");
    }

    if (transfer.Status === "Dispatched" || ["Completed", "Received", "In Transit"].includes(transfer.Status)) {
      return refuse("Cannot cancel a transfer that has already been dispatched.");
    }

    if (transfer.Status === "Cancelled") {
      return refuse("Transfer is already cancelled.");
    }

    const updated = await tx.stockTransfers.update({
      where: { TransferId: transferId },
      data: {
        Status: "Cancelled",
        Notes: transfer.Notes ? `${transfer.Notes} | Cancellation reason: ${reason}` : `Cancellation reason: ${reason}`,
      },
    });

    // Release any lot reservations held by the parent request when no other active transfer remains for this product
    if (transfer.RequestId && typeof tx.stockTransferRequestItems?.findMany === "function") {
      const otherActive = await tx.stockTransfers.findFirst({
        where: {
          RequestId: transfer.RequestId,
          ProductId: transfer.ProductId,
          TransferId: { not: transferId },
          Status: { notIn: ["Cancelled"] },
        },
        select: { TransferId: true },
      });
      if (!otherActive) {
        const reqItems = await tx.stockTransferRequestItems.findMany({
          where: { RequestId: transfer.RequestId, ProductId: transfer.ProductId },
        });
        for (const item of reqItems) {
          const sLots = (item.SuggestedLots as Array<{ lotId?: number; qty?: number }>) || [];
          for (const sLot of sLots) {
            if (sLot.lotId && sLot.qty && sLot.qty > 0) {
              const lot = await tx.inventoryLots.findUnique({ where: { LotId: sLot.lotId } });
              if (lot) {
                const toRelease = Math.max(0, Math.min(Number(lot.ReservedQuantity || 0), Number(sLot.qty)));
                if (toRelease > 0) {
                  await tx.inventoryLots.update({
                    where: { LotId: sLot.lotId },
                    data: { ReservedQuantity: { decrement: toRelease } },
                  });
                }
              }
            }
          }
        }
      }
    }

    return saved(staff, "stock-transfer", updated.TransferId, updated.TransferNumber || String(updated.TransferId), "record.updated", resourceResult({
      success: true,
      message: "Stock transfer cancelled successfully.",
      data: {
        transferId: updated.TransferId,
        status: updated.Status,
      },
    }));

  }, { module: "Stock Transfer", action: "record.updated", target: { type: "operation", id: String(idInput), name: "cancelTransfer" }, description: "Validation refused for cancelTransfer", version: auditVersion([idInput, body]) });
}
