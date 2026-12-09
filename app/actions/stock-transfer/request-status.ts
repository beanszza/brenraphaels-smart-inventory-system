"use server";
import { auditVersion } from "@/lib/audit";

/* eslint-disable @typescript-eslint/no-explicit-any -- Retain existing transfer DTOs during migration. */
import { requireModule } from "@/lib/portal/staff";
import { resourceResult } from "@/lib/resources/result";
import { mutate, refuse, positiveId, validateInput, saved } from "@/lib/stock-transfer/operations";
import { notifyRequester } from "@/lib/stock-transfer/notify";
import { isAdminStaff } from "@/lib/auth-roles";

export async function reviewRequest(idInput: number, body: any = {}) {
  const staff = await requireModule("Stock Transfer");
  return mutate(staff, async (tx) => {
    if (!isAdminStaff(staff)) {
      return refuse("Only an Admin can approve or reject a stock transfer request.");
    }
    validateInput(body);
    const requestId = positiveId(idInput);
    if (isNaN(requestId)) {
      return refuse("Invalid request ID.");
    }
    const { action, adminNotes } = body;

    if (!action || !["Approve", "Reject"].includes(action)) {
      return refuse("Action must be either 'Approve' or 'Reject'.");
    }

    if (action === "Reject" && (!adminNotes || !adminNotes.trim())) {
      return refuse("Rejection remarks are required when rejecting a request.");
    }

    const existing = await tx.stockTransferRequests.findUnique({
      where: { RequestId: requestId },
    });

    if (!existing) {
      return refuse("Stock transfer request not found.");
    }

    if (existing.Status !== "Pending Approval") {
      return refuse(`Cannot change status. Request is already in '${existing.Status}' status.`);
    }

    if (
      action === "Approve" &&
      existing.RequestedBy &&
      existing.RequestedBy.trim().toLowerCase() === staff.username.trim().toLowerCase()
    ) {
      return refuse("You cannot approve your own stock transfer request.");
    }

    const newStatus = action === "Approve" ? "Approved" : "Rejected";

    // If rejected, release any lot reservations made for this request
    if (action === "Reject") {
      const items = await tx.stockTransferRequestItems.findMany({
        where: { RequestId: requestId },
      });
      for (const item of items) {
        const sLots = (item.SuggestedLots as any[]) || [];
        for (const sLot of sLots) {
          if (sLot.lotId && sLot.qty > 0) {
            const lot = await tx.inventoryLots.findUnique({ where: { LotId: sLot.lotId } });
            if (lot) {
              const toRelease = Math.min(Number(lot.ReservedQuantity || 0), Number(sLot.qty));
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

    const updated = await tx.stockTransferRequests.update({
      where: { RequestId: requestId },
      data: {
        Status: newStatus,
        AdminNotes: adminNotes ? adminNotes.trim() : null,
        ReviewedBy: staff.username,
        ReviewedAt: new Date(),
      },
    });

    return saved(staff, "stock-transfer-request", updated.RequestId, updated.RequestNumber || String(updated.RequestId), action === "Approve" ? "stock_transfer.approved" : "stock_transfer.rejected", resourceResult({
      success: true,
      message: `Stock transfer request successfully ${action === "Approve" ? "approved" : "rejected"}.`,
      data: {
        requestId: updated.RequestId,
        status: updated.Status,
        adminNotes: updated.AdminNotes,
      },
    }), () => notifyRequester(existing.RequestedBy, action === "Approve" ? "approved" : "rejected", existing.RequestNumber), existing.RequestedBy);

  }, { module: "Stock Transfer", action: "record.updated", target: { type: "operation", id: String(idInput), name: "reviewRequest" }, description: "Validation refused for reviewRequest", version: auditVersion([idInput, body]) });
}
