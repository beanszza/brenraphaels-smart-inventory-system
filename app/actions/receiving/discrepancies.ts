"use server";
import { auditVersion } from "@/lib/audit";


import { prisma } from "@/lib/prisma";
import { requireModule } from "@/lib/portal/staff";
import { resourceResult } from "@/lib/resources/result";
import { mutate, read, refuse, positiveId, validateInput } from "@/lib/receiving/mutate";
import { syncRequisitionLifecycleByPoId } from "@/lib/orders/requisition-lifecycle";
import type { ResolutionInput } from "@/lib/receiving/inputs";

const MODULE = "Inbound Processing";

export async function listDiscrepancies(query = "") {
  await requireModule(MODULE);
  return read(async () => {
    const searchParams = new URLSearchParams(query);
    const status = searchParams.get("status") || "All";

    const where: import("@prisma/client").Prisma.DiscrepanciesWhereInput = {};
    if (status !== "All") {
      where.Status = status;
    }

    const discrepancies = await prisma.discrepancies.findMany({
      where,
      orderBy: { CreatedAt: "desc" },
      include: {
        Items: true,
        PurchaseOrders: { include: { Suppliers: true, PurchaseRequisition: true } },
        Deliveries: true,
        LossReports: true,
        ReturnToVendors: true,
      }
    });

    const data = discrepancies.map((d: typeof discrepancies[number]) => ({
      discrepancyId: d.DiscrepancyId,
      discrepancyNumber: d.DiscrepancyNumber,
      discrepancyType: d.DiscrepancyType,
      grnId: d.GrnId,
      grnNumber: d.GrnNumber,
      poId: d.PoId,
      poNumber: d.PoNumber,
      prId: d.PurchaseOrders?.PrId,
      prNumber: d.PurchaseOrders?.PurchaseRequisition?.PrNumber,
      supplierName: d.PurchaseOrders?.Suppliers?.CompanyName || "",
      deliveryId: d.DeliveryId,
      deliveryNumber: d.DeliveryNumber,
      itemId: d.ItemId,
      itemName: d.Items?.ItemName || "",
      orderedQuantity: Number(d.OrderedQuantity),
      previouslyReceivedQty: Number(d.PreviouslyReceivedQty),
      currentReceivedQty: Number(d.CurrentReceivedQty),
      discrepancyQuantity: Number(d.DiscrepancyQuantity),
      status: d.Status,
      resolutionType: d.ResolutionType,
      resolutionNotes: d.ResolutionNotes,
      lossReportId: d.LossReportId ?? undefined,
      lossReportNumber: d.LossReports?.LossReportNumber ?? undefined,
      rtvId: d.RtvId ?? undefined,
      rtvNumber: d.ReturnToVendors?.RtvNumber ?? undefined,
      resolvedBy: d.ResolvedBy,
      resolvedAt: d.ResolvedAt,
      createdAt: d.CreatedAt
    }));

    return resourceResult({ success: true, data });

  });
}

export async function resolveDiscrepancy(idInput: string | number, body: ResolutionInput = {}) {
  const staff = await requireModule(MODULE);
  return mutate(staff, async (tx) => {
    const id = positiveId(idInput);
    validateInput(body);

    const discrepancy = await tx.discrepancies.findUnique({
      where: { DiscrepancyId: id },
    });

    if (!discrepancy) {
      return refuse(`Discrepancy ${id} not found.`);
    }

    if (discrepancy.Status === "Resolved" || discrepancy.Status === "Closed") {
      return refuse(`Discrepancy is already resolved or closed.`);
    }

    const updated = await tx.discrepancies.update({
      where: { DiscrepancyId: id },
      data: {
        Status: "Resolved",
        ResolutionType: body.resolutionType,
        ResolutionNotes: body.resolutionNotes,
        ResolvedBy: staff.username,
        ResolvedAt: new Date(),
      }
    });
    await syncRequisitionLifecycleByPoId(tx, discrepancy.PoId);

    return { result: resourceResult({ success: true, data: updated, message: "Discrepancy resolved successfully." }), audit: { module: MODULE, action: "record.updated", target: { type: "discrepancy", id: updated.DiscrepancyId, name: updated.DiscrepancyNumber }, description: `${staff.name} resolved discrepancy ${updated.DiscrepancyNumber}` } };

  }, { module: "Inbound Processing", action: "record.updated", target: { type: "operation", id: String(idInput), name: "resolveDiscrepancy" }, description: "Validation refused for resolveDiscrepancy", version: auditVersion([idInput, body]) });
}

export async function resolveAsLoss(idInput: string | number, body: ResolutionInput = {}) {
  const staff = await requireModule(MODULE);
  return mutate(staff, async (tx) => {
    const id = positiveId(idInput);
    validateInput(body);

    const discrepancy = await tx.discrepancies.findUnique({
      where: { DiscrepancyId: id },
      include: {
        GoodsReceipts: { include: { GoodsReceiptItems: true } },
        Items: true,
      },
    });

    if (!discrepancy) {
      return refuse(`Discrepancy ${id} not found.`);
    }

    if (discrepancy.Status === "Resolved" || discrepancy.Status === "Closed") {
      return refuse(`Discrepancy is already resolved or closed.`);
    }

    const now = new Date();
    const year = now.getFullYear();
    const seq = await tx.documentSequences.upsert({
      where: { DocType_Year: { DocType: "LossReport", Year: year } },
      update: { LastNumber: { increment: 1 } },
      create: { DocType: "LossReport", Year: year, LastNumber: 1 },
    });
    let nextSeq = Number(seq.LastNumber || 1);
    const existingLosses = await tx.lossReports.findMany({
      select: { LossReportNumber: true },
    });
    for (const row of existingLosses) {
      const match = row.LossReportNumber?.match(new RegExp(`^LOSS-${year}-(\\d+)$`));
      if (match) {
        const num = parseInt(match[1], 10);
        if (num >= nextSeq) nextSeq = num + 1;
      }
    }
    const lossReportNumber = `LOSS-${year}-${String(nextSeq).padStart(4, "0")}`;

    const matchingGrnItem = discrepancy.GoodsReceipts?.GoodsReceiptItems?.find(
      (line) => line.ItemId === discrepancy.ItemId
    );
    const uomId =
      matchingGrnItem?.PurchaseUomId ??
      discrepancy.Items?.StockUomId ??
      discrepancy.Items?.UomId ??
      1;
    const reasonText = body.reason?.trim() || "Inventory write-off from receiving discrepancy";

    const lossReport = await tx.lossReports.create({
      data: {
        LossReportNumber: lossReportNumber,
        DiscrepancyId: discrepancy.DiscrepancyId,
        GrnId: discrepancy.GrnId,
        PoId: discrepancy.PoId,
        LotId: matchingGrnItem?.LotId ?? null,
        ItemId: discrepancy.ItemId ?? 1,
        LostQuantity: discrepancy.DiscrepancyQuantity ?? 0,
        UomId: uomId,
        Reason: reasonText,
        Notes: body.notes?.trim() || null,
        AuthorisedBy: body.authorisedBy?.trim() || staff.name,
        CreatedBy: staff.username,
        CreatedAt: now,
        IsAcknowledged: false,
      },
    });

    const updated = await tx.discrepancies.update({
      where: { DiscrepancyId: id },
      data: {
        Status: "Resolved",
        ResolutionType: "LossReport",
        LossReportId: lossReport.LossReportId,
        ResolutionNotes: body.notes ? `Loss Report Reason: ${reasonText} - ${body.notes}` : `Loss Report Reason: ${reasonText}`,
        ResolvedBy: staff.username,
        ResolvedAt: now,
      }
    });
    await syncRequisitionLifecycleByPoId(tx, discrepancy.PoId);

    return {
      result: resourceResult({
        success: true,
        data: {
          ...updated,
          lossReportId: lossReport.LossReportId,
          lossReportNumber: lossReport.LossReportNumber,
        },
        message: `Discrepancy resolved via Loss Report ${lossReport.LossReportNumber}.`,
      }),
      audit: {
        module: MODULE,
        action: "record.updated",
        target: { type: "discrepancy", id: updated.DiscrepancyId, name: updated.DiscrepancyNumber },
        description: `${staff.name} resolved discrepancy via loss report ${updated.DiscrepancyNumber}`,
      },
    };

  }, { module: "Inbound Processing", action: "record.updated", target: { type: "operation", id: String(idInput), name: "resolveAsLoss" }, description: "Validation refused for resolveAsLoss", version: auditVersion([idInput, body]) });
}

export async function resolveAsReturn(idInput: string | number, body: ResolutionInput = {}) {
  const staff = await requireModule(MODULE);
  return mutate(staff, async (tx) => {
    const id = positiveId(idInput);
    validateInput(body);

    const discrepancy = await tx.discrepancies.findUnique({
      where: { DiscrepancyId: id },
      include: {
        GoodsReceipts: { include: { GoodsReceiptItems: true } },
        PurchaseOrders: true,
        Items: true,
      },
    });

    if (!discrepancy) {
      return refuse(`Discrepancy ${id} not found.`);
    }

    if (discrepancy.Status === "Resolved" || discrepancy.Status === "Closed") {
      return refuse(`Discrepancy is already resolved or closed.`);
    }

    const now = new Date();
    const year = now.getFullYear();
    const seq = await tx.documentSequences.upsert({
      where: { DocType_Year: { DocType: "ReturnToVendor", Year: year } },
      update: { LastNumber: { increment: 1 } },
      create: { DocType: "ReturnToVendor", Year: year, LastNumber: 1 },
    });
    let nextSeq = Number(seq.LastNumber || 1);
    const existingRtvs = await tx.returnToVendors.findMany({
      select: { RtvNumber: true },
    });
    for (const row of existingRtvs) {
      const match = row.RtvNumber?.match(new RegExp(`^RTV-${year}-(\\d+)$`));
      if (match) {
        const num = parseInt(match[1], 10);
        if (num >= nextSeq) nextSeq = num + 1;
      }
    }
    const rtvNumber = `RTV-${year}-${String(nextSeq).padStart(4, "0")}`;

    const supplierId =
      discrepancy.PurchaseOrders?.SupplierId ??
      discrepancy.GoodsReceipts?.SupplierId ??
      1;
    const itemId = discrepancy.ItemId ?? 1;
    const matchingGrnItem = discrepancy.GoodsReceipts?.GoodsReceiptItems?.find(
      (line) => line.ItemId === itemId
    );
    const uomId =
      matchingGrnItem?.PurchaseUomId ??
      discrepancy.Items?.StockUomId ??
      discrepancy.Items?.UomId ??
      1;

    let lotId = matchingGrnItem?.LotId ?? null;
    if (!lotId) {
      const existingLot = await tx.inventoryLots.findFirst({
        where: {
          ItemId: itemId,
          ...(matchingGrnItem?.GrnItemId ? { GrnLineId: matchingGrnItem.GrnItemId } : {}),
        },
        select: { LotId: true },
      });
      lotId = existingLot?.LotId ?? null;
    }
    if (!lotId) {
      let locationId = discrepancy.GoodsReceipts?.ReceivingLocationId ?? null;
      if (!locationId) {
        const defaultLocation = await tx.locations.findFirst({
          where: { IsActive: true },
          orderBy: { IsSystemLocation: "desc" },
          select: { LocationId: true },
        });
        locationId = defaultLocation?.LocationId ?? 1;
      }
      const quarantineLot = await tx.inventoryLots.create({
        data: {
          LotCode: `RTV-${discrepancy.DiscrepancyNumber}`,
          ItemId: itemId,
          LocationId: locationId,
          SourceType: "GoodsReceipt",
          SupplierId: supplierId,
          SupplierLotNo: matchingGrnItem?.SupplierLotCode || null,
          GrnLineId: matchingGrnItem?.GrnItemId ?? null,
          ReceivedDate: now,
          ManufactureDate: matchingGrnItem?.ManufactureDate ?? null,
          ExpiryDate: matchingGrnItem?.ExpiryDate ?? null,
          IsExpiryEstimated: false,
          QuantityReceived: discrepancy.DiscrepancyQuantity ?? 0,
          QuantityRemaining: discrepancy.DiscrepancyQuantity ?? 0,
          UomId: uomId,
          UnitCost: 0,
          Status: "Quarantine",
          HoldReason: `Pending supplier return (${rtvNumber})`,
          IsOpeningBalance: false,
        },
      });
      lotId = quarantineLot.LotId ?? 1;
    }

    const reasonText = body.reason?.trim() || `Return arising from Discrepancy ${discrepancy.DiscrepancyNumber}`;
    const approvalNotes = [
      body.carrier?.trim() ? `Carrier: ${body.carrier.trim()}` : null,
      body.notes?.trim() || null,
    ]
      .filter(Boolean)
      .join(" | ") || null;

    const rtv = await tx.returnToVendors.create({
      data: {
        RtvNumber: rtvNumber,
        NcrId: discrepancy.NcrId ?? null,
        SupplierId: supplierId,
        ItemId: itemId,
        LotId: lotId,
        ReturnedQuantity: discrepancy.DiscrepancyQuantity ?? 0,
        Reason: reasonText,
        Status: "PendingApproval",
        ApprovalRequestNotes: approvalNotes,
        CreatedBy: staff.username,
        CreatedAt: now,
      },
    });

    const updated = await tx.discrepancies.update({
      where: { DiscrepancyId: id },
      data: {
        Status: "Resolved",
        ResolutionType: "ReturnToSupplier",
        RtvId: rtv.RtvId,
        ResolutionNotes: approvalNotes ? `Return Reason: ${reasonText} - ${approvalNotes}` : `Return Reason: ${reasonText}`,
        ResolvedBy: staff.username,
        ResolvedAt: now,
      }
    });
    await syncRequisitionLifecycleByPoId(tx, discrepancy.PoId);

    return {
      result: resourceResult({
        success: true,
        data: {
          ...updated,
          rtvId: rtv.RtvId,
          rtvNumber: rtv.RtvNumber,
        },
        message: `Return to Supplier ${rtv.RtvNumber} submitted for approval.`,
      }),
      audit: {
        module: MODULE,
        action: "record.updated",
        target: { type: "discrepancy", id: updated.DiscrepancyId, name: updated.DiscrepancyNumber },
        description: `${staff.name} resolved discrepancy via supplier return ${updated.DiscrepancyNumber}`,
      },
    };

  }, { module: "Inbound Processing", action: "record.updated", target: { type: "operation", id: String(idInput), name: "resolveAsReturn" }, description: "Validation refused for resolveAsReturn", version: auditVersion([idInput, body]) });
}
