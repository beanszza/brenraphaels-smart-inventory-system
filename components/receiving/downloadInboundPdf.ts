import type { Discrepancy, LossReport, RtvRecord } from "./types";
import {
  createBrenRaphaelsReport,
  formatReportDate,
  formatReportDateTime,
  formatReportMoney,
} from "@/lib/pdf/report-template";

export async function downloadDiscrepancyReportPdf(d: Discrepancy) {
  try {
    const generatedAt = new Date();
    const isShort = d.discrepancyType === "PartialShort" || d.discrepancyType === "Short";
    const isOver = d.discrepancyType === "OverSupply" || d.discrepancyType === "Over";
    const typeLabel = isShort
      ? "Partial / Short Delivery"
      : isOver
        ? "Over Supply"
        : "Rejected / Damaged in QA";

    const report = await createBrenRaphaelsReport({
      title: "Discrepancy Report",
      subtitle: d.discrepancyNumber,
      context: `Status: ${d.status}`,
      generatedAt,
    });

    const supplierContact = [d.supplierContactPerson, d.supplierEmail].filter(Boolean).join(" · ");

    report.addMetaStrip([
      {
        label: "VENDOR / SUPPLIER",
        value: d.supplierName || "-",
        subValue: supplierContact || undefined,
      },
      {
        label: "DISCREPANCY TYPE",
        value: typeLabel,
        subValue: d.deliveryNumber ? `Delivery Ref: ${d.deliveryNumber}` : undefined,
      },
      {
        label: "GRN / PO REFERENCE",
        value: [d.grnNumber, d.poNumber].filter(Boolean).join(" | ") || "-",
        subValue: `Recorded: ${formatReportDateTime(d.createdAt)}`,
      },
      { label: "GENERATED", value: formatReportDateTime(generatedAt) },
    ]);

    const uom = d.uomName || "Unit";
    const varianceStr = `${isOver ? "+" : "-"}${Number(d.discrepancyQuantity).toLocaleString()} ${uom}`;

    report.addSectionHeading(
      "1. Discrepancy details",
      "Ordered versus received quantities and resulting variance",
    );

    report.addTable({
      head: ["Particulars", "Ordered Qty", "Received Qty", "Variance"],
      body: [
        [
          `${d.itemName}\n(Unit of Measure: ${uom})`,
          `${Number(d.orderedQuantity).toLocaleString()} ${uom}`,
          `${Number(d.currentReceivedQty).toLocaleString()} ${uom}`,
          varianceStr,
        ],
      ],
      columnStyles: {
        0: { cellWidth: 80, halign: "left" },
        1: { cellWidth: 34, halign: "right" },
        2: { cellWidth: 34, halign: "right" },
        3: { cellWidth: 34, halign: "right", fontStyle: "bold" },
      },
    });

    report.addTotalBar("DISCREPANCY QUANTITY", varianceStr);

    if (d.resolutionNotes) {
      report.addCalloutBox(d.resolutionNotes, "Remarks / Resolution Notes");
    }

    report.addReportNotes([
      `Discrepancy report ${d.discrepancyNumber} (${typeLabel}).`,
    ]);

    report.addSignatures([
      {
        label: "Prepared by (Inventory Management)",
        name: d.resolvedBy || "Inventory Manager",
        subLabel: "Inventory Management · Bren Raphael's Ube Jam & Halaya",
      },
      {
        label: "Acknowledged by (Supplier Representative)",
        subLabel: "Authorized Representative · Date: _______________",
      },
    ]);

    report.finalizeAndSave(`Discrepancy-Report-${d.discrepancyNumber}.pdf`);
  } catch (error) {
    console.error("Failed to generate Discrepancy Report PDF:", error);
  }
}

export async function downloadReturnToSupplierPdf(r: RtvRecord) {
  try {
    const generatedAt = new Date();
    const qty = r.returnedQuantity ?? r.quantityReturned ?? 0;
    const uom = r.uomName || "Unit";
    const statusLabel =
      r.status === "PendingApproval"
        ? "Pending Approval"
        : r.status === "PendingDispatch"
          ? "Pending Dispatch"
          : r.status;

    const report = await createBrenRaphaelsReport({
      title: "Return to Supplier",
      subtitle: r.rtvNumber,
      context: `Status: ${statusLabel}`,
      generatedAt,
    });

    report.addMetaStrip([
      {
        label: "VENDOR / SUPPLIER",
        value: r.supplierName || `Supplier #${r.supplierId}`,
        subValue: r.creditNoteNumber ? `Credit Note: ${r.creditNoteNumber}` : undefined,
      },
      {
        label: "GRN / PO REFERENCE",
        value: [r.grnNumber, r.poNumber].filter(Boolean).join(" | ") || "-",
        subValue: r.discrepancyNumber ? `Source Discrepancy: ${r.discrepancyNumber}` : undefined,
      },
      {
        label: "RECORDED",
        value: formatReportDateTime(r.createdAt),
        subValue: `Prepared by: ${r.createdBy || "Inventory Manager"}`,
      },
      { label: "GENERATED", value: formatReportDateTime(generatedAt) },
    ]);

    report.addSectionHeading(
      "1. Returned items",
      "Items scheduled or dispatched for return to supplier",
    );

    report.addTable({
      head: ["Particulars", "Return Qty", "Reason for Return"],
      body: [
        [
          `${r.itemName || `Item #${r.itemId}`}\n(Unit of Measure: ${uom})`,
          `${Number(qty).toLocaleString()} ${uom}`,
          r.returnReason || "Defective stock",
        ],
      ],
      columnStyles: {
        0: { cellWidth: 68, halign: "left" },
        1: { cellWidth: 34, halign: "center", fontStyle: "bold" },
        2: { cellWidth: 80, halign: "left" },
      },
    });

    report.addSectionHeading(
      "2. Logistics & rider details",
      "Pickup schedule, carrier, driver, and tracking references",
    );

    report.addKeyValueTable([
      ["Driver / Rider", r.driverName || "-", "Carrier / Courier", r.carrier || "-"],
      ["Contact Number", r.driverContact || "-", "Vehicle Plate No.", r.vehiclePlateNumber || "-"],
      [
        "Scheduled Pickup",
        r.scheduledPickupDate ? formatReportDate(r.scheduledPickupDate) : "-",
        "Tracking No.",
        r.trackingNumber || "-",
      ],
    ]);

    if (r.approvalRequestNotes) {
      report.addCalloutBox(r.approvalRequestNotes, "Notes");
    }

    report.addReportNotes([
      `Return to Supplier document ${r.rtvNumber} (${statusLabel}).`,
    ]);

    report.addSignatures([
      {
        label: "Prepared by (Inventory Management)",
        name: r.createdBy || "Inventory Manager",
        subLabel: "Inventory Management · Bren Raphael's Ube Jam & Halaya",
      },
      {
        label: "Received by (Driver / Supplier Representative)",
        name: r.driverName || undefined,
        subLabel: "Signature Over Printed Name · Date: _______________",
      },
    ]);

    report.finalizeAndSave(`Return-To-Supplier-${r.rtvNumber}.pdf`);
  } catch (error) {
    console.error("Failed to generate Return to Supplier PDF:", error);
  }
}

export async function downloadLossReportPdf(l: LossReport) {
  try {
    const generatedAt = new Date();
    const uom = l.uomName || "Unit";
    const statusLabel = l.isAcknowledged ? "Finalized" : "Recorded";

    const report = await createBrenRaphaelsReport({
      title: "Loss & Disposal Report",
      subtitle: l.lossReportNumber,
      context: `Status: ${statusLabel}`,
      generatedAt,
    });

    report.addMetaStrip([
      {
        label: "VENDOR / SUPPLIER",
        value: l.supplierName || "-",
        subValue: l.lossCategory ? `Category: ${l.lossCategory}` : undefined,
      },
      {
        label: "GRN / PO REFERENCE",
        value: [l.grnNumber, l.poNumber].filter(Boolean).join(" | ") || "-",
        subValue: l.discrepancyNumber ? `Discrepancy: ${l.discrepancyNumber}` : undefined,
      },
      {
        label: "INCIDENT / RECORDED",
        value: formatReportDateTime(l.createdAt),
        subValue: l.incidentDate ? `Incident: ${formatReportDate(l.incidentDate)}` : undefined,
      },
      { label: "GENERATED", value: formatReportDateTime(generatedAt) },
    ]);

    const hasCost = Number(l.unitCost || 0) > 0;

    report.addSectionHeading(
      "1. Loss particulars",
      "Affected supply item, quantity lost, and estimated valuation",
    );

    report.addTable({
      head: ["Particulars", "Lost Qty", "Est. Unit Cost", "Est. Total Loss"],
      body: [
        [
          `${l.itemName}\n(Unit of Measure: ${uom})`,
          `${Number(l.lostQuantity).toLocaleString()} ${uom}`,
          hasCost ? formatReportMoney(l.unitCost) : "-",
          hasCost ? formatReportMoney(l.totalCost) : "-",
        ],
      ],
      columnStyles: {
        0: { cellWidth: 76, halign: "left" },
        1: { cellWidth: 32, halign: "center", fontStyle: "bold" },
        2: { cellWidth: 37, halign: "right" },
        3: { cellWidth: 37, halign: "right", fontStyle: "bold" },
      },
    });

    report.addTotalBar(
      "TOTAL ESTIMATED LOSS VALUE",
      hasCost ? formatReportMoney(l.totalCost) : `${Number(l.lostQuantity).toLocaleString()} ${uom}`,
    );

    report.addCalloutBox(l.reason || "-", "Reason for Loss / Disposal");
    if (l.notes) {
      report.addCalloutBox(l.notes, "Additional Notes");
    }

    report.addReportNotes([
      `Loss & Disposal Report ${l.lossReportNumber} (${statusLabel}).`,
    ]);

    report.addSignatures([
      {
        label: "Discovered / recorded by",
        name: l.discoveredBy || l.createdBy || "Warehouse Staff",
        subLabel: "Bren Raphael's Ube Jam & Halaya",
      },
      {
        label: "Authorised by (Inventory Management)",
        name: l.authorisedBy || "Inventory Manager",
        subLabel: `Finalized Date: ${formatReportDate(l.acknowledgedAt || l.createdAt)}`,
      },
    ]);

    report.finalizeAndSave(`Loss-Report-${l.lossReportNumber}.pdf`);
  } catch (error) {
    console.error("Failed to generate Loss Report PDF:", error);
  }
}
