"use server";
import { auditVersion } from "@/lib/audit";


import { unlinkFile } from "@/lib/files";
import { filesGateway } from "@/lib/gateway/files";
import { purchaseOrderReceipt } from "@/lib/file-routes";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireModule } from "@/lib/portal/staff";
import { isAdminStaff, isQaStaff } from "@/lib/auth-roles";
import type { AuditAction } from "@/lib/audit";
import { resourceResult } from "@/lib/resources/result";
import { PO_INCLUDE, poDto } from "@/lib/orders/dto";
import type { OrderInput, StatusInput, ApproveOrderInput } from "@/lib/orders/inputs";
import { fail, mutate, read } from "@/lib/orders/mutate";
import { changeFor, statusNotice } from "@/lib/orders/notify";
import { queryOrder, queryOrders } from "@/lib/orders/queries";
import { syncRequisitionLifecycle } from "@/lib/orders/requisition-lifecycle";

const MODULE = "Orders & Procurement";
const STATUSES = ["Draft", "Pending Approval", "PendingApproval", "Approved", "Rejected", "Returned", "Partially Delivered", "PartiallyDelivered", "Delivered", "Cancelled", "Ordered"];

const target = (po: { PoId: number; PoNumber: string }) => ({ type: "purchase-order", id: po.PoId, name: po.PoNumber });

/** Prices come from the supplier's catalog, never from the client. */
type Line = { ItemId: number; SupplierId: number; PoItemQuantity: number; TotalPrice: number; PurchaseUomId: number; ReceivedQuantity: number };
type Priced = { problem: string } | { problem?: undefined; lines: Line[]; total: number };

async function priceLines(tx: Prisma.TransactionClient, body: OrderInput): Promise<Priced> {
  const lines: Line[] = [];
  for (const line of body.items) {
    if (line.poItemQuantity <= 0) return { problem: "Quantity must be greater than zero." };
    const item = await tx.items.findUnique({ where: { ItemId: line.itemId } });
    if (!item) return { problem: `Item with ID ${line.itemId} not found.` };
    const catalog = await tx.supplierItems.findFirst({ where: { SupplierId: body.supplierId ?? 0, ItemId: line.itemId } });
    const unitPrice = catalog && Number(catalog.UnitPrice) > 0 ? Number(catalog.UnitPrice) : 0;
    let uomId = line.purchaseUomId ?? (catalog ? catalog.PurchaseUomId : null);
    if (!uomId || uomId <= 0) uomId = item.StockUomId;
    lines.push({
      ItemId: line.itemId,
      SupplierId: body.supplierId ?? 0,
      PoItemQuantity: line.poItemQuantity,
      TotalPrice: unitPrice * Number(line.poItemQuantity),
      PurchaseUomId: uomId,
      ReceivedQuantity: 0,
    });
  }
  return { lines, total: lines.reduce((sum, l) => sum + l.TotalPrice, 0) };
}

export async function listOrders(query = "") {
  await requireModule(MODULE);
  return read(() => queryOrders(query));
}

export async function getOrder(idInput: string | number) {
  await requireModule(MODULE);
  return read(() => queryOrder(parseInt(String(idInput), 10)));
}

/** The number the next order will take; the real one is issued when the order is saved. */
export async function nextOrderNumber() {
  await requireModule(MODULE);
  return read(async () => {
    const year = new Date().getFullYear();
    const seq = await prisma.documentSequences.findUnique({ where: { DocType_Year: { DocType: "PurchaseOrder", Year: year } } });
    return resourceResult({ success: true, data: `PO-${year}-${String((seq ? seq.LastNumber : 0) + 1).padStart(4, "0")}` });
  });
}

/** What is already on non-cancelled orders for a requisition, so a new order only asks for the rest. */
export async function orderedQuantities(prIdInput: string | number) {
  await requireModule(MODULE);
  return read(async () => {
    const prId = parseInt(String(prIdInput), 10);
    const orders = await prisma.purchaseOrders.findMany({
      where: {
        OR: [{ PrId: prId }, { PurchaseRequisitionPrId: prId }],
        Status: { notIn: ["Cancelled", "Rejected", "Draft"] },
      },
      include: { PurchaseOrderItems: true },
    });
    const ordered = new Map<number, number>();
    for (const order of orders) {
      for (const item of order.PurchaseOrderItems) {
        ordered.set(item.ItemId, (ordered.get(item.ItemId) ?? 0) + Number(item.PoItemQuantity));
      }
    }
    return resourceResult({
      success: true,
      data: [...ordered].map(([itemId, orderedQty]) => ({ itemId, orderedQty })),
    });
  });
}

export async function createOrder(body: OrderInput) {
  const staff = await requireModule(MODULE);
  return mutate(staff, async (tx) => {
    const supplier = await tx.suppliers.findUnique({ where: { SupplierId: body.supplierId ?? 0 } });
    if (!supplier) return fail(`Supplier with ID ${body.supplierId} not found.`);
    if (!body.items || body.items.length === 0) return fail("Purchase order must contain at least one item.");

    if (body.prId) {
      const pr = await tx.purchaseRequisitions.findUnique({
        where: { PrId: body.prId },
        include: { PurchaseRequisitionItems: true },
      });
      if (!pr) return fail(`Purchase requisition ${body.prId} not found.`);
      if (pr.Status !== "Approved") {
        return fail(`Purchase requisition ${pr.PrNumber} cannot have new Purchase Orders created (current status: ${pr.Status}).`);
      }

      const existingOrders = await tx.purchaseOrders.findMany({
        where: {
          OR: [{ PrId: body.prId }, { PurchaseRequisitionPrId: body.prId }],
          Status: { notIn: ["Cancelled", "Rejected", "Draft"] },
        },
        include: { PurchaseOrderItems: true },
      });
      const orderedByItem = new Map<number, number>();
      for (const ord of existingOrders) {
        for (const oi of ord.PurchaseOrderItems) {
          orderedByItem.set(oi.ItemId, (orderedByItem.get(oi.ItemId) ?? 0) + Number(oi.PoItemQuantity));
        }
      }

      for (const line of body.items) {
        const prItem = pr.PurchaseRequisitionItems.find((i) => i.ItemId === line.itemId);
        if (!prItem) return fail(`Item ${line.itemId} is not part of Purchase Requisition ${pr.PrNumber}.`);
        const remaining = Number(prItem.RequestedQuantity) - (orderedByItem.get(line.itemId) ?? 0);
        if (line.poItemQuantity > remaining + 1e-6) {
          return fail(`Order quantity (${line.poItemQuantity}) exceeds remaining PR quantity (${Math.max(0, remaining)}) for item ${line.itemId}.`);
        }
      }
    }

    let expected = body.expectedArrivalDate ? new Date(body.expectedArrivalDate) : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    if (expected <= new Date()) expected = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const priced = await priceLines(tx, body);
    if (priced.problem !== undefined) return fail(priced.problem);

    const year = new Date().getFullYear();
    const seq = await tx.documentSequences.upsert({
      where: { DocType_Year: { DocType: "PurchaseOrder", Year: year } },
      update: { LastNumber: { increment: 1 } },
      create: { DocType: "PurchaseOrder", Year: year, LastNumber: 1 },
    });

    const created = await tx.purchaseOrders.create({
      data: {
        PoNumber: `PO-${year}-${String(seq.LastNumber).padStart(4, "0")}`,
        PrId: body.prId || null,
        PurchaseRequisitionPrId: body.prId || null,
        SupplierId: body.supplierId ?? 0,
        OrderDate: new Date(),
        ExpectedArrivalDate: expected,
        Status: body.initialStatus === "Draft" ? "Draft" : "Pending Approval",
        PaymentType: body.paymentType || "Cash",
        ProofImageUrl: body.emailConfirmed === false ? "EMAIL_PENDING" : "",
        TotalAmount: priced.total,
        RequestedBy: staff.username,
      },
    });
    await tx.purchaseOrderItems.createMany({
      data: priced.lines.map((l) => ({ ...l, PoId: created.PoId, PurchaseOrderPoId: created.PoId })),
    });
    if (body.prId) {
      await syncRequisitionLifecycle(tx, body.prId);
    }
    const order = await tx.purchaseOrders.findUniqueOrThrow({ where: { PoId: created.PoId }, include: PO_INCLUDE });

    return {
      result: resourceResult({ success: true, message: "Purchase order created successfully", data: poDto(order) }),
      audit: {
        module: MODULE, action: "purchase_order.created", target: target(order),
        description: `${staff.name} created purchase order ${order.PoNumber}`,
      } satisfies AuditAction,
      after: statusNotice(staff, order.PoNumber, order.RequestedBy, order.Status),
    };
  }, { module: "Orders & Procurement", action: "purchase_order.created", target: { type: "operation", id: "createOrder", name: "createOrder" }, description: "Validation refused for createOrder", version: auditVersion([body]) }, { skipRevalidate: body.emailConfirmed === false });
}

export async function updateOrder(idInput: string | number, body: OrderInput) {
  const staff = await requireModule(MODULE);
  return mutate(staff, async (tx) => {
    const id = parseInt(String(idInput), 10);
    const order = await tx.purchaseOrders.findUnique({ where: { PoId: id } });
    if (!order) return fail(`Purchase order with ID ${id} not found.`);
    if (order.Status !== "Draft" && order.Status !== "Returned") {
      return fail(`Only Draft or Returned orders can be modified. Current status: ${order.Status}.`);
    }
    if (!body.items || body.items.length === 0) return fail("Purchase order must contain at least one item.");

    const priced = await priceLines(tx, body);
    if (priced.problem !== undefined) return fail(priced.problem);

    const status =
      body.initialStatus === "Draft" || body.initialStatus === "Pending Approval"
        ? body.initialStatus
        : order.Status;
    await tx.purchaseOrderItems.deleteMany({ where: { OR: [{ PoId: id }, { PurchaseOrderPoId: id }] } });
    await tx.purchaseOrders.update({
      where: { PoId: id },
      data: {
        SupplierId: body.supplierId || order.SupplierId,
        ExpectedArrivalDate: body.expectedArrivalDate ? new Date(body.expectedArrivalDate) : order.ExpectedArrivalDate,
        PaymentType: body.paymentType || order.PaymentType,
        Status: status,
        TotalAmount: priced.total,
      },
    });
    await tx.purchaseOrderItems.createMany({
      data: priced.lines.map((l) => ({ ...l, PoId: id, PurchaseOrderPoId: id })),
    });
    const linkedPrId = order.PrId ?? order.PurchaseRequisitionPrId;
    if (linkedPrId) {
      await syncRequisitionLifecycle(tx, linkedPrId);
    }
    const updated = await tx.purchaseOrders.findUniqueOrThrow({ where: { PoId: id }, include: PO_INCLUDE });

    return {
      result: resourceResult({ success: true, message: "Purchase order updated successfully", data: poDto(updated) }),
      audit: {
        module: MODULE, action: "record.updated", target: target(updated),
        description: `${staff.name} updated purchase order ${updated.PoNumber}`,
      } satisfies AuditAction,
      after: statusNotice(staff, updated.PoNumber, updated.RequestedBy, status),
    };
  }, { module: "Orders & Procurement", action: "record.updated", target: { type: "operation", id: String(idInput), name: "updateOrder" }, description: "Validation refused for updateOrder", version: auditVersion([idInput, body]) }, { skipRevalidate: body.emailConfirmed === false });
}

/** Approving, rejecting and the other status moves, plus the quality-check notes that come with receiving. */
export async function setOrderStatus(idInput: string | number, body: StatusInput) {
  const staff = await requireModule(MODULE);
  return mutate(staff, async (tx) => {
    const id = parseInt(String(idInput), 10);
    const order = await tx.purchaseOrders.findUnique({ where: { PoId: id } });
    if (!order) return fail(`Purchase order ${id} not found.`);
    if (body.status && !STATUSES.includes(body.status)) {
      return fail(`Invalid status '${body.status}'. Allowed: ${STATUSES.join(", ")}.`);
    }
    if (body.status && ["Approved", "Rejected", "Returned"].includes(body.status)) {
      if (!isAdminStaff(staff)) {
        return fail("Only an Admin can approve, reject, or return a purchase order.");
      }
      if (
        body.status === "Approved" &&
        order.RequestedBy &&
        order.RequestedBy.trim().toLowerCase() === staff.username.trim().toLowerCase()
      ) {
        return fail("You cannot approve your own purchase order.");
      }
    }
    if (body.qaStatus && body.qaStatus !== "Pending" && !isQaStaff(staff) && !isAdminStaff(staff)) {
      return fail("Only Quality Assurance or Admin staff can update order QA status.");
    }
    if (
      body.status === "Cancelled" &&
      ["Approved", "Ordered", "Partially Delivered", "PartiallyDelivered", "Delivered"].includes(order.Status)
    ) {
      return fail(`Cannot cancel a purchase order once it has been ${order.Status}.`);
    }

    const data: Prisma.PurchaseOrdersUpdateInput = {};
    if (body.status) data.Status = body.status;
    if (body.qaStatus) data.QaStatus = body.qaStatus;
    if (body.qaNotes) data.QaNotes = body.qaNotes;
    if (body.qaStatus && body.qaStatus !== "Pending") {
      data.InspectedBy = staff.username;
      data.QaInspectedDate = new Date();
    }
    if (body.adminNotes) data.AdminNotes = body.adminNotes;
    if (body.comments) data.AdminNotes = body.comments;
    if (body.emailConfirmed === true) data.ProofImageUrl = "EMAIL_CONFIRMED";
    if (body.emailConfirmed === false) data.ProofImageUrl = "EMAIL_PENDING";

    const updated = await tx.purchaseOrders.update({ where: { PoId: id }, data, include: PO_INCLUDE });
    const linkedPrId = order.PrId ?? order.PurchaseRequisitionPrId;
    if (linkedPrId) {
      await syncRequisitionLifecycle(tx, linkedPrId);
    }

    const change = changeFor(body.status);
    const what = body.status ?? `quality status ${body.qaStatus}`;
    return {
      result: resourceResult({ success: true, message: `Order status updated to ${body.status || body.qaStatus}.`, data: poDto(updated) }),
      audit: {
        module: MODULE, action: body.status === "Approved" ? "purchase_order.approved" : body.status === "Rejected" ? "purchase_order.rejected" : "record.updated", subjectUsername: updated.RequestedBy, target: target(updated),
        description: `${staff.name} ${change === "updated" ? `set purchase order ${updated.PoNumber} to ${what}` : `${change} purchase order ${updated.PoNumber}`}`,
      } satisfies AuditAction,
      after: statusNotice(staff, updated.PoNumber, updated.RequestedBy, body.status),
    };
  }, { module: "Orders & Procurement", action: "record.updated", target: { type: "operation", id: String(idInput), name: "setOrderStatus" }, description: "Validation refused for setOrderStatus", version: auditVersion([idInput, body]) });
}

export async function approvePurchaseOrder(idInput: string | number, body: ApproveOrderInput) {
  const staff = await requireModule(MODULE);
  return mutate(staff, async (tx) => {
    if (!isAdminStaff(staff)) {
      return fail("Only an Admin can approve a purchase order.");
    }
    const id = parseInt(String(idInput), 10);
    const order = await tx.purchaseOrders.findUnique({
      where: { PoId: id },
      include: { PurchaseOrderItems: true },
    });
    if (!order) return fail(`Purchase order with ID ${id} not found.`);
    if (
      order.RequestedBy &&
      order.RequestedBy.trim().toLowerCase() === staff.username.trim().toLowerCase()
    ) {
      return fail("You cannot approve your own purchase order.");
    }
    if (order.Status !== "Pending Approval" && order.Status !== "PendingApproval" && order.Status !== "Draft") {
      return fail(`Only pending purchase orders can be approved. Current status: ${order.Status}.`);
    }

    if (!body.confirmedItems || body.confirmedItems.length === 0) {
      return fail("Purchase order must have at least one confirmed item.");
    }

    let calculatedTotal = 0;
    for (const conf of body.confirmedItems) {
      if (conf.poItemQuantity <= 0) {
        return fail("Confirmed quantity must be greater than zero.");
      }
      const lineTotal =
        conf.totalPrice !== undefined && conf.totalPrice !== null
          ? Number(conf.totalPrice)
          : Number(conf.poItemQuantity) * Number(conf.unitPrice || 0);
      if (!(lineTotal > 0)) {
        return fail("Total price must be greater than zero for every confirmed item.");
      }
      calculatedTotal += lineTotal;

      const existingItem = order.PurchaseOrderItems.find((i) => i.ItemId === conf.itemId);
      if (existingItem) {
        if (Number(conf.poItemQuantity) > Number(existingItem.PoItemQuantity) + 1e-6) {
          return fail(`Confirmed quantity (${conf.poItemQuantity}) cannot exceed sent quantity (${Number(existingItem.PoItemQuantity)}).`);
        }
        await tx.purchaseOrderItems.update({
          where: { PoItemId: existingItem.PoItemId },
          data: {
            PoItemQuantity: conf.poItemQuantity,
            TotalPrice: lineTotal,
          },
        });
      }
    }

    const metadata = JSON.stringify({
      supplierApprovedBy: body.supplierApprovedBy,
      supplierApprovedDate: body.supplierApprovedDate || new Date().toISOString().split("T")[0],
      notes: body.notes || "",
    });

    const updated = await tx.purchaseOrders.update({
      where: { PoId: id },
      data: {
        Status: "Approved",
        TotalAmount: calculatedTotal,
        AdminNotes: metadata,
      },
      include: PO_INCLUDE,
    });

    const linkedPrId = order.PrId ?? order.PurchaseRequisitionPrId;
    if (linkedPrId) {
      await syncRequisitionLifecycle(tx, linkedPrId);
    }

    return {
      result: resourceResult({
        success: true,
        message: "Purchase order approved successfully with supplier confirmation.",
        data: poDto(updated),
      }),
      audit: {
        module: MODULE,
        action: "purchase_order.approved", subjectUsername: updated.RequestedBy,
        target: target(updated),
        description: `${staff.name} approved purchase order ${updated.PoNumber} (Supplier Rep: ${body.supplierApprovedBy})`,
      } satisfies AuditAction,
      after: statusNotice(staff, updated.PoNumber, updated.RequestedBy, "Approved"),
    };
  }, { module: "Orders & Procurement", action: "purchase_order.approved", target: { type: "operation", id: String(idInput), name: "approvePurchaseOrder" }, description: "Validation refused for approvePurchaseOrder", version: auditVersion([idInput, body]) });
}

/** Discards an unsent Draft purchase order and rolls back its sequence number if it was the latest issued. */
export async function discardDraftOrder(idInput: string | number) {
  const staff = await requireModule(MODULE);
  return mutate(staff, async (tx) => {
    const id = parseInt(String(idInput), 10);
    const order = await tx.purchaseOrders.findUnique({ where: { PoId: id } });
    if (!order) return fail(`Purchase order ${id} not found.`);
    if (order.Status !== "Draft") {
      return fail(`Only Draft purchase orders can be discarded. Current status: ${order.Status}.`);
    }

    await tx.purchaseOrderItems.deleteMany({ where: { OR: [{ PoId: id }, { PurchaseOrderPoId: id }] } });
    await unlinkFile(filesGateway, staff, purchaseOrderReceipt, id, order.ProofImageUrl);
    await tx.purchaseOrders.deleteMany({ where: { PoId: id } });

    const match = /^PO-(\d{4})-(\d+)$/.exec(order.PoNumber || "");
    if (match) {
      const year = parseInt(match[1], 10);
      const num = parseInt(match[2], 10);
      const seq = await tx.documentSequences.findUnique({
        where: { DocType_Year: { DocType: "PurchaseOrder", Year: year } },
      });
      if (seq && seq.LastNumber === num && seq.LastNumber > 0) {
        await tx.documentSequences.update({
          where: { DocType_Year: { DocType: "PurchaseOrder", Year: year } },
          data: { LastNumber: seq.LastNumber - 1 },
        });
      }
    }

    return {
      result: resourceResult({
        success: true,
        message: `Unsent draft ${order.PoNumber} discarded.`,
        data: { poId: order.PoId, poNumber: order.PoNumber },
      }),
      audit: {
        module: MODULE,
        action: "record.deleted",
        target: target(order),
        description: `${staff.name} discarded unsent draft purchase order ${order.PoNumber}`,
      } satisfies AuditAction,
    };
  }, { module: "Orders & Procurement", action: "record.updated", target: { type: "operation", id: String(idInput), name: "discardDraftOrder" }, description: "Validation refused for discardDraftOrder", version: auditVersion([idInput]) });
}
