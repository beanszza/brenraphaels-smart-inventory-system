import {
  createBrenRaphaelsReport,
  formatReportDate,
  formatReportDateTime,
} from "@/lib/pdf/report-template";

export interface ProductionQaPdfInput {
  lotCode: string;
  batchNumber: string;
  reqNumber?: string;
  productName: string;
  variant?: string;
  mfgDate?: string | null;
  expiryDate?: string | null;
  requestQty: number;
  packedQty: number;
  yieldPercentage: number;
  batchStatus: string;
  qualityStatus?: string | null;
  qaReport?: {
    pqaNumber: string;
    status: string;
    inspectorName: string;
    inspectedAt?: string | null;
    totalPacked: number;
    acceptedQty: number;
    rejectedQty: number;
    acceptedReason?: string;
    rejectedReason?: string;
    remarks?: string;
    checklist?: Record<string, boolean>;
    lossReportNumber?: string | null;
  } | null;
}

const CHECKLIST_LABELS: { key: string; label: string }[] = [
  { key: "sealIntegrity", label: "Packaging seal integrity & tightness" },
  { key: "labelClarity", label: "Label accuracy & expiry date clarity" },
  { key: "colorConsistency", label: "Visual appearance & color consistency" },
  { key: "flavorProfile", label: "Aroma & sensory flavor profile" },
  { key: "fillWeightTolerance", label: "Fill weight within tolerance bounds" },
];

/**
 * Generates and downloads an official Production QA Inspection Report PDF
 * aligned with the Bren Raphael's cross-system report template.
 */
export async function downloadProductionQaPdf(input: ProductionQaPdfInput) {
  const generatedAt = new Date();
  const qaData = input.qaReport;
  const reportNo = qaData?.pqaNumber || input.lotCode || input.batchNumber;
  const qaOutcome = qaData?.status || input.qualityStatus || input.batchStatus || "Passed";
  const totalPacked = qaData?.totalPacked ?? input.packedQty;
  const acceptedQty = qaData?.acceptedQty ?? (qaOutcome === "Rejected" ? 0 : input.packedQty);
  const rejectedQty = qaData?.rejectedQty ?? Math.max(0, totalPacked - acceptedQty);

  const report = await createBrenRaphaelsReport({
    title: "Production QA Report",
    subtitle: reportNo,
    context: `QA Outcome: ${qaOutcome} · Batch: ${input.batchStatus}`,
    generatedAt,
  });

  const productDisplay = input.variant
    ? `${input.productName} (${input.variant})`
    : input.productName || "-";

  report.addMetaStrip([
    { label: "QA REPORT / LOT", value: reportNo, subValue: `Batch: ${input.batchNumber || "-"}` },
    { label: "PRODUCT", value: productDisplay, subValue: `Yield: ${Number(input.yieldPercentage || 0).toFixed(1)}%` },
    {
      label: "INSPECTOR",
      value: qaData?.inspectorName || "Quality Assurance",
      subValue: `Inspected: ${formatReportDate(qaData?.inspectedAt || input.mfgDate)}`,
    },
    { label: "GENERATED", value: formatReportDateTime(generatedAt) },
  ]);

  // Section 1: Batch & Inspection Details
  report.addSectionHeading(
    "1. Batch & inspection details",
    "Finished goods lot identifiers, dates, and yield figures",
  );

  const detailRows: [string, string, string, string][] = [
    ["Finished Goods Lot", input.lotCode || "-", "Batch Number", input.batchNumber || "-"],
    ["Product", productDisplay, "Production Request", input.reqNumber || "-"],
    ["Manufacturing Date", formatReportDate(input.mfgDate), "Expiry Date", formatReportDate(input.expiryDate)],
    [
      "Inspector",
      qaData?.inspectorName || "Quality Assurance",
      "Inspection Date",
      formatReportDate(qaData?.inspectedAt || input.mfgDate),
    ],
    [
      "Requested / Packed",
      `${Number(input.requestQty || 0).toLocaleString()} / ${Number(totalPacked || 0).toLocaleString()} units`,
      "Batch Yield",
      `${Number(input.yieldPercentage || 0).toFixed(1)}%`,
    ],
  ];

  if (qaData?.lossReportNumber) {
    detailRows.push(["Loss Report Ref.", qaData.lossReportNumber, "QA Outcome", qaOutcome]);
  }

  report.addKeyValueTable(detailRows);

  // Section 2: Inspection Outcome Summary
  report.addSectionHeading(
    "2. QA inspection summary",
    "Disposition breakdown of accepted and rejected quantities",
  );

  report.addTable({
    head: ["Disposition", "Quantity", "Reason / Notes"],
    body: [
      [
        "Accepted (Cleared for Stock-In)",
        `${Number(acceptedQty).toLocaleString()} units`,
        qaData?.acceptedReason || (acceptedQty > 0 ? "Meets All Sensory & Packaging Standards" : "-"),
      ],
      [
        "Rejected (Loss & Disposal)",
        `${Number(rejectedQty).toLocaleString()} units`,
        qaData?.rejectedReason || "-",
      ],
    ],
    columnStyles: {
      0: { fontStyle: "bold", cellWidth: 58 },
      1: { halign: "right", fontStyle: "bold", cellWidth: 34 },
      2: { cellWidth: 90 },
    },
  });

  // Section 3: Quality Inspection Checklist
  report.addSectionHeading(
    "3. Quality inspection checklist",
    "Standard sensory, packaging, and tolerance checks",
  );

  const checklistObj = qaData?.checklist || {};
  const hasChecklistData = Object.keys(checklistObj).length > 0;
  const checklistBody = CHECKLIST_LABELS.map((item, idx) => {
    const passed = hasChecklistData ? Boolean(checklistObj[item.key]) : qaOutcome !== "Rejected";
    return [String(idx + 1), item.label, passed ? "Passed" : "Failed"];
  });

  report.addTable({
    head: ["#", "Inspection Parameter", "Result"],
    body: checklistBody,
    columnStyles: {
      0: { cellWidth: 12, halign: "center" },
      1: { cellWidth: 136 },
      2: { cellWidth: 34, halign: "center", fontStyle: "bold" },
    },
  });

  // Section 4: Inspector Remarks (if present)
  if (qaData?.remarks && qaData.remarks.trim()) {
    report.addSectionHeading("4. Inspector remarks");
    report.addCalloutBox(qaData.remarks.trim());
  }

  report.addReportNotes([
    `QA Outcome: ${qaOutcome} · Accepted: ${Number(acceptedQty).toLocaleString()} / ${Number(totalPacked).toLocaleString()} units.`,
  ]);

  report.addSignatures([
    {
      label: "Inspected by",
      name: qaData?.inspectorName || "Quality Assurance",
      subLabel: `Date: ${formatReportDate(qaData?.inspectedAt || input.mfgDate)}`,
    },
    { label: "Signature" },
  ]);

  const safeName = reportNo.replace(/[^a-zA-Z0-9_-]/g, "_");
  report.finalizeAndSave(`${safeName}-QA-Report.pdf`);
}
