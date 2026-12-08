import type { BatchLifecycleSummaryData } from "@/app/actions/production/batch-detail";
import {
  createBrenRaphaelsReport,
  formatReportDate,
  formatReportDateTime,
} from "@/lib/pdf/report-template";

export async function downloadProductionBatchPdf(data: BatchLifecycleSummaryData) {
  const generatedAt = new Date();
  const batchNo = data.batchNumber || `BATCH-${data.batchId}`;
  const statusText = data.status || "In Production";

  const report = await createBrenRaphaelsReport({
    title: "Production Batch Report",
    subtitle: batchNo,
    context: `Status: ${statusText}`,
    generatedAt,
  });

  report.addMetaStrip([
    { label: "BATCH / REQUEST", value: batchNo, subValue: `Req: ${data.request.reqNumber}` },
    { label: "PRODUCT", value: `${data.productName} (${data.variant})`, subValue: `Recipe: ${data.recipeName}` },
    { label: "ASSIGNED COOK", value: data.production.assignedCook || "-", subValue: `Requested by: ${data.request.requestedBy}` },
    { label: "GENERATED", value: formatReportDateTime(generatedAt) },
  ]);

  // 1. Product & Production Request Overview
  report.addSectionHeading(
    "1. Production request & product details",
    "Production order target, recipe, and approval details",
  );
  report.addKeyValueTable([
    ["Request No.", data.request.reqNumber, "Product", `${data.productName} (${data.variant})`],
    ["Recipe", data.recipeName, "Target Output", `${data.request.targetQuantity} ${data.yieldUom}`],
    ["Requested By", data.request.requestedBy, "Approved By", data.request.approvedBy || "-"],
    ["Required Date", formatReportDate(data.request.requiredDate), "Priority", data.request.priority],
  ]);

  // 2. Material Issuance & Consumed Lots
  report.addSectionHeading(
    `2. Material issuance (${data.issuance.issuanceNumber})`,
    `Issued by ${data.issuance.issuedBy} on ${formatReportDateTime(data.issuance.issuedAt)}`,
  );
  report.addTable({
    head: ["Ingredient", "Lot Code", "Required Qty", "Used Qty", "QR Verified"],
    body: data.issuance.materials.map((m) => [
      m.itemName,
      m.lotCode,
      `${m.requiredQuantity} ${m.uomAbbr}`,
      `${m.quantityUsed} ${m.uomAbbr}`,
      m.verifiedByScan ? "Verified" : "Bypassed / Manual",
    ]),
    emptyMessage: "No material consumption records.",
    fontSize: 7.8,
  });

  // 3. Production Tracking (Cooking Stages)
  report.addSectionHeading(
    "3. Production tracking",
    `Cook: ${data.production.assignedCook} · Started: ${formatReportDateTime(data.production.startedAt)}`,
  );
  report.addTable({
    head: ["Stage", "End Time", "Completed By", "Notes"],
    body:
      data.production.stages.length > 0
        ? data.production.stages.map((s) => [s.stage, s.endTime, s.completedBy, s.notes || "-"])
        : [[`Current Stage: ${data.currentStage}`, "-", data.production.assignedCook, "No stage logs recorded"]],
    fontSize: 7.8,
  });

  // 4. Packaging & Finished Goods Lot
  report.addSectionHeading(
    "4. Packaging & finished goods lot",
    "Final packed yield, lot assignment, and expiry",
  );
  report.addKeyValueTable([
    ["FG Lot Code", (data.packaging.fgLotCode || "").replace(/^FG-/i, "") || "-", "FG Lot Status", data.packaging.fgLotStatus],
    ["Packed Quantity", `${data.packaging.finalQuantity} ${data.yieldUom}`, "Yield %", `${data.packaging.yieldPercentage.toFixed(1)}%`],
    ["Packaged By", data.packaging.packagedBy, "Packaged At", formatReportDateTime(data.packaging.packagedAt)],
    ["Expiry Date", formatReportDate(data.packaging.expiryDate), "", ""],
  ]);

  // 5. QA Inspection & Stock-In
  report.addSectionHeading(
    "5. Quality assurance & stock-in",
    "Finished goods quality inspection outcome and warehouse stock-in",
  );
  const qaRows: [string, string, string, string][] = data.qa
    ? [
        ["QA Inspection No.", data.qa.inspectionNumber, "QA Status", data.qa.status],
        ["Inspector", data.qa.inspectorName, "Inspection Date", formatReportDateTime(data.qa.inspectionDate)],
        ["Accepted Qty", `${data.qa.totalAcceptedQuantity} ${data.yieldUom}`, "Rejected Qty", `${data.qa.totalRejectedQuantity} ${data.yieldUom}`],
        ["Loss Report No.", data.qa.lossReportNumber || "None", "Remarks", data.qa.remarks || data.qa.acceptedReason || "-"],
      ]
    : [["QA Inspection", "Pending / Not Yet Inspected", "Stock-In", "Pending"]];

  if (data.stockIn) {
    qaRows.push([
      "Stock-In Location",
      data.stockIn.locationName,
      "Stocked In Qty",
      `${data.stockIn.quantity} ${data.yieldUom} (${formatReportDateTime(data.stockIn.postedAt)})`,
    ]);
  }
  report.addKeyValueTable(qaRows);

  report.addReportNotes([
    `Production batch lifecycle record for ${batchNo} (${data.productName}).`,
  ]);

  report.addSignatures([
    { label: "Prepared by", name: data.production.assignedCook || data.request.requestedBy },
    { label: "Signature" },
  ]);

  report.finalizeAndSave(`${batchNo}-Report.pdf`);
}
