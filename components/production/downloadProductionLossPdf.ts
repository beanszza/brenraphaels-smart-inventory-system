import {
  createBrenRaphaelsReport,
  formatReportDate,
  formatReportDateTime,
} from "@/lib/pdf/report-template";
import type { LossReport } from "./types";

/**
 * Generates and downloads an official Production Loss Report PDF
 * aligned with the Bren Raphael's final cross-system report template.
 * Deliberately excludes pricing / financial cost columns.
 */
export async function downloadProductionLossPdf(data: LossReport) {
  const generatedAt = new Date();
  const reportNo = data.lossId || `LOSS-${data.batchNumber || data.batchId}`;
  const sourceLabel = data.sourceType || data.failureStage || "Production Loss";
  const uom = data.yieldUom || "PCS";
  const productDisplay = data.variant && data.variant !== "Standard"
    ? `${data.productName} (${data.variant})`
    : data.productName || "-";
  const loggedTimestamp = data.loggedAt || data.date;

  const report = await createBrenRaphaelsReport({
    title: "Production Loss Report",
    subtitle: reportNo,
    context: `Source: ${sourceLabel} · Stage: ${data.failureStage || "-"}`,
    generatedAt,
  });

  report.addMetaStrip([
    {
      label: "LOSS REPORT / BATCH",
      value: reportNo,
      subValue: `Batch: ${data.batchNumber || "-"}`,
    },
    {
      label: "PRODUCT / LOT",
      value: productDisplay,
      subValue: `FG Lot: ${data.fgLotCode || "Not Packaged"}`,
    },
    {
      label: "RECORDED BY",
      value: data.inspector || "Production Staff",
      subValue: `Logged: ${formatReportDateTime(loggedTimestamp)}`,
    },
    {
      label: "GENERATED",
      value: formatReportDateTime(generatedAt),
    },
  ]);

  // Section 1: Loss & Batch Details
  report.addSectionHeading(
    "1. Loss & batch details",
    "Production batch identifiers, source stage, timestamps, and personnel",
  );

  const detailRows: [string, string, string, string][] = [
    ["Loss Report No.", reportNo, "Loss Source", sourceLabel],
    ["Batch Number", data.batchNumber || "-", "Finished Goods Lot", data.fgLotCode || "Not Packaged"],
    ["Product", productDisplay, "Production Request", data.reqNumber || "-"],
    ["Failure Stage", data.failureStage || "-", "Recorded / Evaluated By", data.inspector || "-"],
    ["Logged Date & Time", formatReportDateTime(loggedTimestamp), "Production Date", formatReportDateTime(data.productionDate)],
  ];

  if (data.packagedAt || data.recipeName) {
    detailRows.push([
      "Packaged Date & Time",
      data.packagedAt ? formatReportDateTime(data.packagedAt) : "-",
      "Recipe",
      data.recipeName || "-",
    ]);
  }

  if (data.pqaNumber || data.inspectedAt) {
    detailRows.push([
      "QA Inspection No.",
      data.pqaNumber || "-",
      "QA Inspected At",
      data.inspectedAt ? formatReportDateTime(data.inspectedAt) : "-",
    ]);
  }

  report.addKeyValueTable(detailRows);

  // Section 2: Quantity & Loss Breakdown
  report.addSectionHeading(
    "2. Quantity & loss breakdown",
    "Proposed production quantity, packed yield, and forfeited units",
  );

  const qtyRows: string[][] = [
    [
      "Proposed / Target Quantity",
      `${Number(data.targetYield || 0).toLocaleString()} ${uom}`,
      data.reqNumber ? `Per Production Request ${data.reqNumber}` : "Batch target yield",
    ],
  ];

  if (data.actualPacked !== null && data.actualPacked !== undefined) {
    qtyRows.push([
      "Actual Packed Quantity",
      `${Number(data.actualPacked).toLocaleString()} ${uom}`,
      data.packagedAt ? `Packaged on ${formatReportDate(data.packagedAt)}` : "Recorded at packaging",
    ]);
  }

  if (data.acceptedQty !== null && data.acceptedQty !== undefined) {
    qtyRows.push([
      "QA Accepted Quantity",
      `${Number(data.acceptedQty).toLocaleString()} ${uom}`,
      data.qaStatus ? `QA Outcome: ${data.qaStatus}` : "Cleared for stock-in",
    ]);
  }

  qtyRows.push([
    "Lost / Rejected Quantity",
    `${Number(data.lostQuantity || 0).toLocaleString()} ${uom}`,
    data.rejectionReason || "-",
  ]);

  report.addTable({
    head: ["Metric", "Quantity", "Reference / Reason"],
    body: qtyRows,
    columnStyles: {
      0: { fontStyle: "bold", cellWidth: 56 },
      1: { halign: "right", fontStyle: "bold", cellWidth: 36 },
      2: { cellWidth: 90 },
    },
  });

  // Section 3: Ingredients & Materials Used (No Pricing)
  report.addSectionHeading(
    "3. Ingredients & materials used",
    "Raw materials and lot numbers issued to this production batch",
  );

  report.addTable({
    head: ["Ingredient / Material", "Lot Code", "Required Qty", "Used Qty"],
    body: (data.items ?? []).map((item) => [
      item.itemName || "-",
      item.lotNumber || "-",
      item.requiredQuantity !== undefined
        ? `${Number(item.requiredQuantity).toLocaleString()} ${item.uom || ""}`.trim()
        : "-",
      `${Number(item.quantity || 0).toLocaleString()} ${item.uom || ""}`.trim(),
    ]),
    emptyMessage: "No ingredient consumption records found for this batch.",
    fontSize: 8.2,
    columnStyles: {
      0: { cellWidth: 68 },
      1: { cellWidth: 46 },
      2: { halign: "right", cellWidth: 34 },
      3: { halign: "right", fontStyle: "bold", cellWidth: 34 },
    },
  });

  // Section 4: Reason & Remarks
  const remarksParts = [
    data.rejectionReason ? `Reason: ${data.rejectionReason}` : "",
    data.notes && data.notes.trim() ? `Notes: ${data.notes.trim()}` : "",
  ].filter(Boolean);

  if (remarksParts.length > 0) {
    report.addSectionHeading("4. Reason & remarks");
    report.addCalloutBox(remarksParts.join("\n"));
  }

  report.addReportNotes([
    `Production loss record ${reportNo} · Source: ${sourceLabel} · Lost Quantity: ${Number(data.lostQuantity || 0).toLocaleString()} ${uom}.`,
  ]);

  report.addSignatures([
    {
      label: "Recorded / Evaluated by",
      name: data.inspector || "Production Staff",
      subLabel: `Date: ${formatReportDate(loggedTimestamp)}`,
    },
    { label: "Verified by / Signature" },
  ]);

  const safeName = reportNo.replace(/[^a-zA-Z0-9_-]/g, "_");
  report.finalizeAndSave(`${safeName}-Production-Loss-Report.pdf`);
}
