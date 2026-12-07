"use server";
import { auditVersion } from "@/lib/audit";


import { prisma } from "@/lib/prisma";
import { requireModule } from "@/lib/portal/staff";
import { resourceResult } from "@/lib/resources/result";
import { mutate, read, refuse, positiveId, validateInput } from "@/lib/receiving/mutate";
import { ensureInboundDetailColumns } from "@/lib/receiving/ensure-columns";
import { syncRequisitionLifecycleByPoId } from "@/lib/orders/requisition-lifecycle";
import type { ResolutionInput } from "@/lib/receiving/inputs";

const MODULE = "Inbound Processing";
const PH_CONTACT_PATTERN = /^09\d{9}$/;

export async function listDiscrepancies(query = "") {
  await requireModule(MODULE);
  await ensureInboundDetailColumns();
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
        Items: { include: { Uom: true, UnitOfMeasures_Items_StockUomIdToUnitOfMeasures: true } },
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
      supplierEmail: d.PurchaseOrders?.Suppliers?.Email || "",
      supplierContactPerson: d.PurchaseOrders?.Suppliers?.ContactPerson || "",
      deliveryId: d.DeliveryId,
      deliveryNumber: d.DeliveryNumber,
      itemId: d.ItemId,
      itemName: d.Items?.ItemName || "",
      uomName: d.Items?.Uom?.Abbreviation || d.Items?.UnitOfMeasures_Items_StockUomIdToUnitOfMeasures?.Abbreviation || "Unit",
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
      fulfilledByGrnId: d.FulfilledByGrnId ?? undefined,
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
  await ensureInboundDetailColumns();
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

    const maxQty = Number(discrepancy.DiscrepancyQuantity ?? 0);
    const lostQty =
      body.lostQuantity !== undefined && body.lostQuantity !== null
        ? Number(body.lostQuantity)
        : maxQty;
    if (!Number.isFinite(lostQty) || lostQty < 0 || (maxQty > 0 && lostQty <= 0)) {
      return refuse("Lost quantity must be greater than zero.");
    }
    if (maxQty > 0 && lostQty > maxQty) {
      return refuse(`Lost quantity (${lostQty}) cannot exceed discrepancy quantity (${maxQty}).`);
    }

    const unitCostVal =
      body.unitCost !== undefined && body.unitCost !== null && Number.isFinite(Number(body.unitCost))
        ? Number(body.unitCost)
        : 0;
    if (unitCostVal < 0) {
      return refuse("Estimated unit cost cannot be negative.");
    }
    const totalCostVal = Number((unitCostVal * lostQty).toFixed(4));

    let incidentDateVal: Date | null = null;
    if (body.incidentDate) {
      const parsed = new Date(body.incidentDate);
      if (isNaN(parsed.getTime())) {
        return refuse("Invalid incident date.");
      }
      incidentDateVal = parsed;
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
    const categoryText = body.lossCategory?.trim() || null;

    // Finalized immediately by the IMS Manager — no separate admin acknowledgement step required.
    const lossReport = await tx.lossReports.create({
      data: {
        LossReportNumber: lossReportNumber,
        DiscrepancyId: discrepancy.DiscrepancyId,
        GrnId: discrepancy.GrnId,
        PoId: discrepancy.PoId,
        LotId: matchingGrnItem?.LotId ?? null,
        ItemId: discrepancy.ItemId ?? 1,
        LostQuantity: lostQty,
        UomId: uomId,
        LossCategory: categoryText,
        UnitCost: unitCostVal > 0 ? unitCostVal : null,
        TotalCost: totalCostVal > 0 ? totalCostVal : null,
        IncidentDate: incidentDateVal ?? now,
        DiscoveredBy: body.discoveredBy?.trim() || staff.name,
        Reason: reasonText,
        Notes: body.notes?.trim() || null,
        AuthorisedBy: body.authorisedBy?.trim() || staff.name,
        CreatedBy: staff.username,
        CreatedAt: now,
        IsAcknowledged: true,
        AcknowledgedBy: staff.username,
        AcknowledgedAt: now,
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
        message: `Loss Report ${lossReport.LossReportNumber} recorded and discrepancy closed.`,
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
  await ensureInboundDetailColumns();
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

    const trimmedContact = body.driverContact?.trim() || "";
    if (trimmedContact && !PH_CONTACT_PATTERN.test(trimmedContact)) {
      return refuse("Driver contact number must be an 11-digit Philippine mobile number starting with 09.");
    }

    let pickupDateVal: Date | null = null;
    if (body.scheduledPickupDate) {
      const parsed = new Date(body.scheduledPickupDate);
      if (isNaN(parsed.getTime())) {
        return refuse("Invalid scheduled pickup date.");
      }
      pickupDateVal = parsed;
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
    const approvalNotes = body.notes?.trim() || null;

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
        DriverName: body.driverName?.trim() || null,
        DriverContact: trimmedContact || null,
        VehiclePlateNumber: body.vehiclePlateNumber?.trim().toUpperCase() || null,
        Carrier: body.carrier?.trim() || null,
        TrackingNumber: body.trackingNumber?.trim() || null,
        ScheduledPickupDate: pickupDateVal,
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
