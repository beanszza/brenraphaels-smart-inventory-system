"use server";
import { auditVersion } from "@/lib/audit";


import { prisma } from "@/lib/prisma";
import { requireModule } from "@/lib/portal/staff";
import { resourceResult } from "@/lib/resources/result";
import { mutate, read, refuse, positiveId, validateInput } from "@/lib/receiving/mutate";
import { ensureInboundDetailColumns } from "@/lib/receiving/ensure-columns";
import { notifyApprovalRequested, notifyRequester } from "@/lib/receiving/notify";
import { syncRequisitionLifecycleByPoId } from "@/lib/orders/requisition-lifecycle";
import type { ReturnInput } from "@/lib/receiving/inputs";

const MODULE = "Inbound Processing";

export async function requestReturnApproval(idInput: string | number, body: ReturnInput = {}) {
  const staff = await requireModule(MODULE);
  return mutate(staff, async tx => {
    const id = positiveId(idInput);
    validateInput(body);
    const rtv = await tx.returnToVendors.findUnique({ where: { RtvId: id } });
    if (!rtv || rtv.Status !== "Draft") refuse("Only draft supplier returns can be submitted for approval.");
    const updated = await tx.returnToVendors.update({ where: { RtvId: id }, data: { Status: "PendingApproval", ApprovalRequestNotes: body.notes } });
    return { result: resourceResult({ success: true, data: updated, message: "Return submitted for approval." }),
      audit: { module: MODULE, action: "return_to_vendor.submitted", target: { type: "supplier-return", id: rtv.RtvId, name: rtv.RtvNumber },
        description: `${staff.name} submitted supplier return ${rtv.RtvNumber} for approval` },
      after: () => notifyApprovalRequested(staff, rtv.RtvNumber, MODULE) };
  }, { module: "Inbound Processing", action: "return_to_vendor.submitted", target: { type: "operation", id: String(idInput), name: "requestReturnApproval" }, description: "Validation refused for requestReturnApproval", version: auditVersion([idInput, body]) });
}

export async function listReturns(query = "") {
  await requireModule(MODULE);
  await ensureInboundDetailColumns();
  return read(async () => {
    const searchParams = new URLSearchParams(query);
    const status = searchParams.get("status") || "All";

    const where: import("@prisma/client").Prisma.ReturnToVendorsWhereInput = {};
    if (status !== "All") {
      where.Status = status;
    }

    const rtvs = await prisma.returnToVendors.findMany({
      where,
      orderBy: { CreatedAt: "desc" },
      include: {
        Discrepancies: { include: { GoodsReceipts: true, PurchaseOrders: { include: { PurchaseRequisition: true } } } },
        NonConformanceReports: { include: { QualityInspections: true } },
        Suppliers: true,
        Items: { include: { Uom: true, UnitOfMeasures_Items_StockUomIdToUnitOfMeasures: true } }
      }
    });

    const data = rtvs.map((r: typeof rtvs[number]) => ({
      rtvId: r.RtvId,
      rtvNumber: r.RtvNumber,
      ncrId: r.NcrId,
      ncrNumber: r.NonConformanceReports?.NcrNumber,
      discrepancyId: r.Discrepancies[0]?.DiscrepancyId,
      discrepancyNumber: r.Discrepancies[0]?.DiscrepancyNumber,
      grnId: r.Discrepancies[0]?.GrnId,
      grnNumber: r.Discrepancies[0]?.GrnNumber,
      poId: r.Discrepancies[0]?.PoId,
      poNumber: r.Discrepancies[0]?.PoNumber,
      prId: r.Discrepancies[0]?.PurchaseOrders?.PrId,
      prNumber: r.Discrepancies[0]?.PurchaseOrders?.PurchaseRequisition?.PrNumber,
      supplierId: r.SupplierId,
      supplierName: r.Suppliers?.CompanyName || "",
      itemId: r.ItemId,
      itemName: r.Items?.ItemName || "",
      returnedQuantity: Number(r.ReturnedQuantity),
      quantityReturned: Number(r.ReturnedQuantity),
      uomName: r.Items?.Uom?.Abbreviation || r.Items?.UnitOfMeasures_Items_StockUomIdToUnitOfMeasures?.Abbreviation || "Unit",
      returnReason: r.Reason,
      status: r.Status,
      approvalRequestNotes: r.ApprovalRequestNotes,
      approvedBy: r.ApprovedBy,
      approvedAt: r.ApprovedAt,
      rejectedBy: r.RejectedBy,
      rejectedAt: r.RejectedAt,
      rejectionReason: r.RejectionReason,
      dispatchedDate: r.DispatchedDate,
      creditNoteNumber: r.CreditNoteNumber,
      driverName: r.DriverName ?? undefined,
      driverContact: r.DriverContact ?? undefined,
      vehiclePlateNumber: r.VehiclePlateNumber ?? undefined,
      carrier: r.Carrier ?? undefined,
      trackingNumber: r.TrackingNumber ?? undefined,
      scheduledPickupDate: r.ScheduledPickupDate ?? undefined,
      createdBy: r.CreatedBy,
      createdAt: r.CreatedAt
    }));

    return resourceResult({ success: true, data });

  });
}

export async function approveReturn(idInput: string | number) {
  const staff = await requireModule(MODULE);
  return mutate(staff, async (tx) => {
    const id = positiveId(idInput);

    const rtv = await tx.returnToVendors.findUnique({
      where: { RtvId: id },
    });

    if (!rtv) {
      return refuse(`Return to Supplier (RTV) ${id} not found.`);
    }

    if (rtv.Status !== "PendingApproval") {
      return refuse(`Only RTVs in PendingApproval status can be approved. Current status: ${rtv.Status}.`);
    }

    const updated = await tx.returnToVendors.update({
      where: { RtvId: id },
      data: {
        Status: "Approved",
        ApprovedBy: staff.username,
        ApprovedAt: new Date(),
      }
    });
    const linkedDiscs = await tx.discrepancies.findMany({ where: { RtvId: id }, select: { PoId: true } });
    for (const d of linkedDiscs) await syncRequisitionLifecycleByPoId(tx, d.PoId);

    return { result: resourceResult({ success: true, data: updated, message: "RTV approved successfully." }), audit: { module: MODULE, action: "return_to_vendor.approved", subjectUsername: rtv.CreatedBy, target: { type: "supplier-return", id: updated.RtvId, name: updated.RtvNumber }, description: `${staff.name} approved supplier return ${updated.RtvNumber}` }, after: () => notifyRequester(rtv.CreatedBy, "approved", updated.RtvNumber, MODULE) };

  }, { module: "Inbound Processing", action: "return_to_vendor.approved", target: { type: "operation", id: String(idInput), name: "approveReturn" }, description: "Validation refused for approveReturn", version: auditVersion([idInput]) });
}

export async function rejectReturn(idInput: string | number, body: ReturnInput = {}) {
  const staff = await requireModule(MODULE);
  return mutate(staff, async (tx) => {
    const id = positiveId(idInput);
    validateInput(body);

    const rtv = await tx.returnToVendors.findUnique({
      where: { RtvId: id },
    });

    if (!rtv) {
      return refuse(`Return to Supplier (RTV) ${id} not found.`);
    }

    if (rtv.Status !== "PendingApproval") {
      return refuse(`Only RTVs in PendingApproval status can be rejected. Current status: ${rtv.Status}.`);
    }

    const updated = await tx.returnToVendors.update({
      where: { RtvId: id },
      data: {
        Status: "Rejected",
        RejectedBy: staff.username,
        RejectedAt: new Date(),
        RejectionReason: body.reason,
      }
    });
    const linkedDiscs = await tx.discrepancies.findMany({ where: { RtvId: id }, select: { PoId: true } });
    for (const d of linkedDiscs) await syncRequisitionLifecycleByPoId(tx, d.PoId);

    return { result: resourceResult({ success: true, data: updated, message: "RTV rejected successfully." }), audit: { module: MODULE, action: "return_to_vendor.rejected", subjectUsername: rtv.CreatedBy, target: { type: "supplier-return", id: updated.RtvId, name: updated.RtvNumber }, description: `${staff.name} rejected supplier return ${updated.RtvNumber}` }, after: () => notifyRequester(rtv.CreatedBy, "rejected", updated.RtvNumber, MODULE) };

  }, { module: "Inbound Processing", action: "return_to_vendor.rejected", target: { type: "operation", id: String(idInput), name: "rejectReturn" }, description: "Validation refused for rejectReturn", version: auditVersion([idInput, body]) });
}

export async function dispatchReturn(idInput: string | number, body: ReturnInput = {}) {
  const staff = await requireModule(MODULE);
  return mutate(staff, async (tx) => {
    const id = positiveId(idInput);
    validateInput(body);

    const rtv = await tx.returnToVendors.findUnique({
      where: { RtvId: id },
    });

    if (!rtv) {
      return refuse(`Return to Supplier (RTV) ${id} not found.`);
    }

    if (rtv.Status !== "Approved") {
      return refuse(`Only RTVs in Approved status can be dispatched. Current status: ${rtv.Status}.`);
    }

    const updated = await tx.returnToVendors.update({
      where: { RtvId: id },
      data: {
        Status: "Dispatched",
        DispatchedDate: body.dispatchDate ? new Date(body.dispatchDate) : new Date(),
        CreditNoteNumber: body.creditNoteNumber || undefined,
      }
    });
    if (rtv.LotId) {
      await tx.inventoryLots.updateMany({
        where: { LotId: rtv.LotId, Status: "Quarantine" },
        data: { Status: "Returned", QuantityRemaining: 0 },
      });
    }
    const linkedDiscs = await tx.discrepancies.findMany({ where: { RtvId: id }, select: { PoId: true } });
    for (const d of linkedDiscs) await syncRequisitionLifecycleByPoId(tx, d.PoId);

    return { result: resourceResult({ success: true, data: updated, message: "RTV dispatched successfully." }), audit: { module: MODULE, action: "record.updated", target: { type: "supplier-return", id: updated.RtvId, name: updated.RtvNumber }, description: `${staff.name} dispatched supplier return ${updated.RtvNumber}` } };

  }, { module: "Inbound Processing", action: "record.updated", target: { type: "operation", id: String(idInput), name: "dispatchReturn" }, description: "Validation refused for dispatchReturn", version: auditVersion([idInput, body]) });
}
