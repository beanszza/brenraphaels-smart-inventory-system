import {
  createBrenRaphaelsReport,
  formatReportDate,
  formatReportDateTime,
  formatReportMoney,
} from "@/lib/pdf/report-template";

export interface RequisitionLifecycleReportData {
  requisition: {
    prId: number;
    prNumber: string;
    department: string;
    requestedBy: string;
    requestDate: string | Date;
    requiredDate: string | Date;
    status: string;
    priority: string;
    purpose: string;
    notes?: string | null;
    adminNotes?: string | null;
    items: Array<{
      itemName: string;
      itemCode: string;
      uomName: string;
      requestedQuantity: number;
    }>;
  };
  purchaseOrders: Array<{
    poId: number;
    poNumber: string;
    supplierName: string;
    status: string;
    paymentType: string;
    orderDate: string;
    expectedArrivalDate: string;
    totalAmount: number;
    requestedBy: string;
    items: Array<{ itemName: string; quantity: number; uom: string; totalPrice: number }>;
  }>;
  deliveries: Array<{
    deliveryId: number;
    deliveryNumber: string;
    poNumber: string;
    supplierName: string;
    locationName: string;
    status: string;
    scheduledDate: string;
    dispatchedDate: string | null;
    actualArrivalDate: string | null;
    carrier: string;
    trackingNumber: string;
    driverName: string;
    receivedBy: string;
    items: Array<{ itemName: string; declaredQuantity: number; uom: string }>;
  }>;
  goodsReceipts: Array<{
    grnId: number;
    grnNumber: string;
    poNumber: string;
    deliveryNumber: string;
    locationName: string;
    status: string;
    receivedDate: string;
    receivedBy: string;
    items: Array<{
      itemName: string;
      orderedQuantity: number;
      declaredQuantity: number | null;
      deliveredQuantity: number;
      varianceQuantity: number;
      varianceType: string;
      uom: string;
    }>;
  }>;
  qualityInspections: Array<{
    inspectionNumber: string;
    grnNumber: string;
    inspectorName: string;
    status: string;
    inspectionDate: string;
    completedAt: string | null;
    totalReceived: number;
    totalAccepted: number;
    totalRejected: number;
    overallNotes: string;
    items: Array<{
      itemName: string;
      deliveredQuantity: number;
      acceptedQuantity: number;
      rejectedQuantity: number;
      concessionQuantity: number;
      defectReason: string;
    }>;
  }>;
  discrepancies: Array<{
    discrepancyNumber: string;
    discrepancyType: string;
    grnNumber: string;
    poNumber: string;
    itemName: string;
    discrepancyQuantity: number;
    status: string;
    resolutionType: string;
    resolutionNotes: string;
    resolvedBy: string;
    resolvedAt: string | null;
  }>;
  lossReports: Array<{
    lossReportNumber: string;
    itemName: string;
    lostQuantity: number;
    uom: string;
    reason: string;
    isAcknowledged: boolean;
    acknowledgedBy: string;
    createdAt: string;
  }>;
  returns: Array<{
    rtvNumber: string;
    supplierName: string;
    itemName: string;
    returnedQuantity: number;
    reason: string;
    status: string;
    dispatchedDate: string | null;
  }>;
  stockIns: Array<{
    stockInNumber: string;
    grnNumber: string;
    status: string;
    createdBy: string;
    committedBy: string;
    committedAt: string | null;
    lines: Array<{
      itemName: string;
      quantityToStock: number;
      uom: string;
      lotCode: string;
      locationName: string;
      unitCost: number;
      expiryDate: string | null;
      committedToInventory: boolean;
    }>;
  }>;
}

export async function downloadRequisitionReportPdf(reportData: RequisitionLifecycleReportData) {
  const generatedAt = new Date();
  const { requisition: pr } = reportData;

  const report = await createBrenRaphaelsReport({
    title: "Procurement Lifecycle Report",
    subtitle: pr.prNumber,
    context: `Status: ${pr.status} · Priority: ${pr.priority}`,
    generatedAt,
  });

  report.addMetaStrip([
    { label: "REQUISITION NO.", value: pr.prNumber, subValue: `Department: ${pr.department || "Inventory"}` },
    { label: "REQUEST / REQUIRED", value: formatReportDate(pr.requestDate), subValue: `Required: ${formatReportDate(pr.requiredDate)}` },
    { label: "REQUESTED BY", value: pr.requestedBy || "-", subValue: `Priority: ${pr.priority || "Medium"}` },
    { label: "GENERATED", value: formatReportDateTime(generatedAt) },
  ]);

  // Section 1: PR Summary & Items
  report.addSectionHeading(
    "1. Purchase requisition details",
    "Requisition metadata and requested supply items",
  );
  report.addKeyValueTable([
    ["Requested By", pr.requestedBy || "-", "Department", pr.department || "Inventory"],
    ["Request Date", formatReportDate(pr.requestDate), "Required Date", formatReportDate(pr.requiredDate)],
    ["Purpose", pr.purpose || "-", "Priority", pr.priority || "Medium"],
    ...(pr.notes ? ([["Notes", pr.notes, "Status", pr.status]] as [string, string, string, string][]) : []),
  ]);

  report.addTable({
    head: ["Supply Code", "Item Name", "UOM", "Requested Qty"],
    body: pr.items.map((i) => [i.itemCode, i.itemName, i.uomName, String(i.requestedQuantity)]),
    emptyMessage: "No requested items recorded.",
    fontSize: 7.8,
  });

  // Section 2: Ordering (Purchase Orders)
  report.addSectionHeading(
    "2. Ordering - Purchase orders",
    "Purchase orders issued under this requisition",
  );
  report.addTable({
    head: ["PO No.", "Supplier", "Order Date", "Status", "Items Ordered", "Total Amount"],
    body: reportData.purchaseOrders.map((po) => [
      po.poNumber,
      po.supplierName || "-",
      formatReportDate(po.orderDate),
      po.status,
      po.items.map((it) => `${it.itemName}: ${it.quantity} ${it.uom}`).join("; "),
      formatReportMoney(po.totalAmount),
    ]),
    emptyMessage: "No Purchase Orders recorded.",
    fontSize: 7.6,
  });

  // Section 3: Deliveries
  report.addSectionHeading(
    "3. Delivery logistics",
    "Scheduled, dispatched, and arrived shipments",
  );
  report.addTable({
    head: ["Delivery No.", "PO Ref", "Status", "Dispatched", "Arrived", "Items Declared"],
    body: reportData.deliveries.map((d) => [
      d.deliveryNumber,
      d.poNumber,
      d.status,
      formatReportDate(d.dispatchedDate),
      formatReportDate(d.actualArrivalDate),
      d.items.map((it) => `${it.itemName}: ${it.declaredQuantity} ${it.uom}`).join("; "),
    ]),
    emptyMessage: "No Deliveries recorded.",
    fontSize: 7.6,
  });

  // Section 4: Receiving, QA, Discrepancies, Loss Reports & Returns
  report.addSectionHeading(
    "4. Receiving & quality assurance",
    "Goods receipts, quality inspections, discrepancies, loss reports, and returns",
  );

  if (reportData.goodsReceipts.length > 0) {
    report.addTable({
      head: ["GRN No.", "Delivery Ref", "Received Date", "Received By", "Status", "Line Summary"],
      body: reportData.goodsReceipts.map((g) => [
        g.grnNumber,
        g.deliveryNumber || "-",
        formatReportDate(g.receivedDate),
        g.receivedBy || "-",
        g.status,
        g.items
          .map((gi) => `${gi.itemName}: ${gi.deliveredQuantity} ${gi.uom} (${gi.varianceType}${gi.varianceQuantity ? ` ${gi.varianceQuantity}` : ""})`)
          .join("; "),
      ]),
      fontSize: 7.5,
    });
  }

  if (reportData.qualityInspections.length > 0) {
    report.addTable({
      head: ["QA Inspection", "GRN Ref", "Inspector", "Status", "Accepted / Rejected", "Completed"],
      body: reportData.qualityInspections.map((q) => [
        q.inspectionNumber,
        q.grnNumber,
        q.inspectorName || "-",
        q.status,
        `${q.totalAccepted} accepted / ${q.totalRejected} rejected`,
        formatReportDate(q.completedAt),
      ]),
      fontSize: 7.5,
    });
  }

  if (reportData.discrepancies.length > 0) {
    report.addTable({
      head: ["Discrepancy", "Type", "Item", "Qty", "Resolution", "Status"],
      body: reportData.discrepancies.map((d) => [
        d.discrepancyNumber,
        d.discrepancyType,
        d.itemName,
        String(d.discrepancyQuantity),
        d.resolutionType ? `${d.resolutionType}${d.resolutionNotes ? ` (${d.resolutionNotes})` : ""}` : "-",
        d.status,
      ]),
      fontSize: 7.5,
    });
  }

  if (reportData.lossReports.length > 0) {
    report.addTable({
      head: ["Loss Report", "Item", "Lost Qty", "Reason", "Acknowledged"],
      body: reportData.lossReports.map((l) => [
        l.lossReportNumber,
        l.itemName,
        `${l.lostQuantity} ${l.uom}`,
        l.reason,
        l.isAcknowledged ? `Yes (${l.acknowledgedBy || "Admin"})` : "No",
      ]),
      fontSize: 7.5,
    });
  }

  if (reportData.returns.length > 0) {
    report.addTable({
      head: ["RTV No.", "Supplier", "Item", "Qty Returned", "Reason", "Status"],
      body: reportData.returns.map((r) => [
        r.rtvNumber,
        r.supplierName,
        r.itemName,
        String(r.returnedQuantity),
        r.reason,
        r.status,
      ]),
      fontSize: 7.5,
    });
  }

  if (
    reportData.goodsReceipts.length === 0 &&
    reportData.qualityInspections.length === 0 &&
    reportData.discrepancies.length === 0 &&
    reportData.lossReports.length === 0 &&
    reportData.returns.length === 0
  ) {
    report.addCalloutBox("No receiving, quality inspection, discrepancy, loss, or return records recorded yet.");
  }

  // Section 5: Inventory Stock-In
  report.addSectionHeading(
    "5. Inventory stock-in & lots",
    "Committed inventory lots resulting from this procurement lifecycle",
  );
  const stockRows = reportData.stockIns.flatMap((s) =>
    s.lines.map((sl) => [
      s.stockInNumber,
      s.grnNumber,
      sl.itemName,
      sl.lotCode,
      `${sl.quantityToStock} ${sl.uom}`,
      sl.locationName || "-",
      formatReportDate(s.committedAt),
      s.status,
    ]),
  );
  report.addTable({
    head: ["Stock-In No.", "GRN Ref", "Item", "Lot Code", "Stocked Qty", "Location", "Committed", "Status"],
    body: stockRows,
    emptyMessage: "No Inventory Stock-Ins recorded.",
    fontSize: 7.4,
  });

  report.addReportNotes([
    `End-to-end procurement lifecycle summary for ${pr.prNumber}.`,
  ]);

  report.addSignatures([
    { label: "Prepared by", name: pr.requestedBy || "Inventory Manager" },
    { label: "Signature" },
  ]);

  report.finalizeAndSave(`${pr.prNumber}-Lifecycle-Report.pdf`);
}
