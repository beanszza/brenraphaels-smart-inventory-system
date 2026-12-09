import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isAuthorizedPosRequest } from "@/lib/pos/auth";
import { ensureBranchRequestColumns } from "@/lib/stock-transfer/ensure-branch-request-tables";

const ALLOWED_TRANSFER_STATUSES = new Set([
  "Pending",
  "Scheduled",
  "Dispatched",
  "In Transit",
  "Received",
  "Completed",
  "Cancelled",
]);

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ transferId: string }> }
) {
  try {
    if (!isAuthorizedPosRequest(req)) {
      return NextResponse.json(
        { success: false, message: "Unauthorized. Invalid or missing SCMS service key." },
        { status: 401 }
      );
    }

    await ensureBranchRequestColumns();

    const { transferId } = await context.params;
    const body = await req.json().catch(() => ({}));
    const newStatus = typeof body.status === "string" && body.status.trim() ? body.status.trim() : "Completed";

    if (!ALLOWED_TRANSFER_STATUSES.has(newStatus)) {
      return NextResponse.json(
        { success: false, message: "Invalid transfer status." },
        { status: 400 }
      );
    }

    // Find the transfer by TransferNumber, parent RequestNumber (STR-YYYY-XXXX), or positive integer TransferId
    const parsedId = Number(transferId);
    const orFilters: Array<Record<string, unknown>> = [
      { TransferNumber: transferId },
      { StockTransferRequests: { RequestNumber: transferId } },
    ];
    if (Number.isInteger(parsedId) && parsedId > 0) {
      orFilters.push({ TransferId: parsedId });
    }

    // Build discrepancy summaries if any lines had damages or mismatch
    const discrepancies: string[] = [];
    if (Array.isArray(body.receivedProducts)) {
      for (const item of body.receivedProducts) {
        const expected = Number(item.expectedQuantity ?? 0);
        const received = Number(item.receivedQuantity ?? 0);
        const damaged = Number(item.damagedQuantity ?? 0);
        if (received !== expected || damaged > 0) {
          discrepancies.push(
            `SKU ${item.sku || "unknown"}: expected ${expected}, received ${received}, damaged ${damaged}${
              item.discrepancyReason ? ` (${item.discrepancyReason})` : ""
            }`
          );
        }
      }
    }

    const customNotes = body.notes ? String(body.notes).trim() : "";
    const discrepancyStr = discrepancies.length > 0 ? `Discrepancies: [${discrepancies.join("; ")}]` : "";
    const combinedNotes = [customNotes, discrepancyStr].filter(Boolean).join(" | ");
    const receivedAtDate = body.receivedAt ? new Date(body.receivedAt) : new Date();

    const outcome = await prisma.$transaction(async (tx) => {
      const transfer = await tx.stockTransfers.findFirst({
        where: { OR: orFilters },
        include: {
          FinishedProducts: true,
          StockTransferRequests: { select: { RequestId: true, BranchRequestId: true } },
        },
      });

      if (!transfer) {
        return { kind: "not_found" as const };
      }

      // Idempotent: if already completed or received, acknowledge with 200 without re-incrementing
      if (transfer.Status === "Completed" && transfer.ReceivedDate) {
        return { kind: "already_acknowledged" as const, status: transfer.Status };
      }

      await tx.stockTransfers.update({
        where: { TransferId: transfer.TransferId },
        data: {
          Status: newStatus,
          ReceivedDate: receivedAtDate,
          ReceivedBy: body.receivedByName ? String(body.receivedByName) : transfer.ReceivedBy,
          Notes: combinedNotes
            ? `${transfer.Notes ? transfer.Notes + "\n" : ""}[POS-RECEIVE]: ${combinedNotes}`
            : transfer.Notes,
        },
      });

      if (transfer.RequestId && ["Completed", "Received"].includes(newStatus)) {
        await tx.stockTransfers.updateMany({
          where: {
            RequestId: transfer.RequestId,
            Status: { in: ["Dispatched", "In Transit"] },
          },
          data: {
            Status: "Completed",
            ReceivedDate: receivedAtDate,
            ReceivedBy: body.receivedByName ? String(body.receivedByName) : transfer.ReceivedBy,
          },
        });
        await tx.stockTransferRequests.update({
          where: { RequestId: transfer.RequestId },
          data: { Status: "Completed" },
        });
      }

      // Close / update linked POS Branch Stock Request (§3.4 & §6.5)
      if (["Completed", "Received"].includes(newStatus)) {
        let linkedBranchReqId =
          transfer.BranchRequestId ?? transfer.StockTransferRequests?.BranchRequestId ?? null;

        if (!linkedBranchReqId && typeof body.stockRequestId === "string" && body.stockRequestId.trim()) {
          const byReqNum = await tx.branchRequests.findUnique({
            where: { RequestNumber: body.stockRequestId.trim() },
            select: { BranchRequestId: true },
          });
          linkedBranchReqId = byReqNum?.BranchRequestId ?? null;
        }

        if (linkedBranchReqId) {
          const receivedMap = new Map<string, number>();
          if (Array.isArray(body.receivedProducts)) {
            for (const rp of body.receivedProducts) {
              const skuKey = String(rp?.sku || "").trim().toLowerCase();
              const rQty = Number(rp?.receivedQuantity ?? 0);
              if (skuKey && Number.isFinite(rQty) && rQty > 0) {
                receivedMap.set(skuKey, (receivedMap.get(skuKey) || 0) + rQty);
              }
            }
          }

          const brItems = await tx.branchRequestItems.findMany({
            where: { BranchRequestId: linkedBranchReqId },
          });

          for (const item of brItems) {
            const skuKey = String(item.Sku || "").trim().toLowerCase();
            const matchedReceived = receivedMap.get(skuKey);
            const fallbackQty =
              item.ProductId === transfer.ProductId ? Number(transfer.TransferQuantity || 0) : 0;
            const incQty = matchedReceived !== undefined ? matchedReceived : fallbackQty;
            if (incQty > 0) {
              await tx.branchRequestItems.update({
                where: { BranchRequestItemId: item.BranchRequestItemId },
                data: { ReceivedQuantity: { increment: incQty } },
              });
            }
          }

          const refreshedItems = await tx.branchRequestItems.findMany({
            where: { BranchRequestId: linkedBranchReqId },
          });
          const allReceived =
            refreshedItems.length > 0 &&
            refreshedItems.every((i) => {
              const target = Number(i.ApprovedQuantity) > 0 ? Number(i.ApprovedQuantity) : Number(i.RequestedQuantity);
              return Number(i.ReceivedQuantity) >= target;
            });

          await tx.branchRequests.update({
            where: { BranchRequestId: linkedBranchReqId },
            data: {
              ...(allReceived ? { Status: "Fulfilled", FulfilledAt: receivedAtDate } : {}),
            },
          });
        }
      }

      return { kind: "confirmed" as const, status: newStatus };
    });

    if (outcome.kind === "not_found") {
      return NextResponse.json(
        { success: false, message: `Transfer "${transferId}" not found in SCMS.` },
        { status: 404 }
      );
    }

    if (outcome.kind === "already_acknowledged") {
      return NextResponse.json({
        success: true,
        message: `Transfer "${transferId}" receipt was already acknowledged.`,
        transferId,
        status: outcome.status,
      });
    }

    return NextResponse.json({
      success: true,
      message: `Transfer "${transferId}" receipt confirmed successfully in SCMS.`,
      transferId,
      status: outcome.status,
    });
  } catch (error: unknown) {
    console.error("[POS-RECEIVE-CONFIRMATION-ERROR]", error);
    return NextResponse.json(
      { success: false, message: "Internal server error." },
      { status: 500 }
    );
  }
}

