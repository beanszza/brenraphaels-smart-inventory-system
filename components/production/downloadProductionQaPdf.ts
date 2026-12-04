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

const fmtDate = (d?: string | Date | null) =>
  d
    ? new Date(d).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : "—";

/**
 * Generates and downloads an official Production QA Inspection Report PDF
 * matching the Bren Raphael's PR / PO PDF layout and branding.
 */
export async function downloadProductionQaPdf(input: ProductionQaPdfInput) {
  const jspdfModule = await import("jspdf");
  const jsPDF =
    jspdfModule.jsPDF ||
    (jspdfModule as unknown as { default: typeof jspdfModule.jsPDF }).default;
  const autoTableModule = await import("jspdf-autotable");
  const autoTable = autoTableModule.default;

  const doc = new jsPDF({ format: "a4", orientation: "portrait" });
  const report = input.qaReport;
  const reportNo = report?.pqaNumber || input.lotCode || input.batchNumber;
  const qaOutcome = report?.status || input.qualityStatus || input.batchStatus || "Passed";
  const totalPacked = report?.totalPacked ?? input.packedQty;
  const acceptedQty = report?.acceptedQty ?? (qaOutcome === "Rejected" ? 0 : input.packedQty);
  const rejectedQty = report?.rejectedQty ?? Math.max(0, totalPacked - acceptedQty);

  // Header — Company Branding (matching PR / PO PDF format)
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.setTextColor(24, 24, 27);
  doc.text("BREN RAPHAEL'S UBE JAM & HALAYA", 14, 20);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(113, 113, 122);
  doc.text("Production Quality Assurance Report", 14, 25.5);
  doc.text(`Exported: ${new Date().toLocaleString("en-US")}`, 14, 30);

  // Header — QA Report Number & Status (right-aligned)
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(113, 113, 122);
  doc.text("QA REPORT NO.", 196, 20, { align: "right" });

  doc.setFontSize(13);
  doc.setTextColor(91, 42, 134);
  doc.text(reportNo, 196, 26, { align: "right" });

  doc.setFontSize(8);
  doc.setTextColor(82, 82, 91);
  doc.text(
    `QA OUTCOME: ${qaOutcome.toUpperCase()}  |  BATCH STATUS: ${input.batchStatus.toUpperCase()}`,
    196,
    31,
    { align: "right" }
  );

  // Divider line
  doc.setDrawColor(230, 225, 238);
  doc.setLineWidth(0.5);
  doc.line(14, 35, 196, 35);

  // Section 1: Batch & Inspection Details
  let y = 43;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(91, 42, 134);
  doc.text("BATCH & INSPECTION DETAILS", 14, y);
  y += 4;

  const productDisplay = input.variant
    ? `${input.productName} (${input.variant})`
    : input.productName || "—";

  const detailRows: string[][] = [
    ["Finished Goods Lot", input.lotCode || "—", "Batch Number", input.batchNumber || "—"],
    ["Product", productDisplay, "Production Request", input.reqNumber || "—"],
    ["Manufacturing Date", fmtDate(input.mfgDate), "Expiry Date", fmtDate(input.expiryDate)],
    [
      "Inspector",
      report?.inspectorName || "Quality Assurance",
      "Inspection Date",
      fmtDate(report?.inspectedAt || input.mfgDate),
    ],
    [
      "Requested / Packed",
      `${Number(input.requestQty || 0).toLocaleString()} / ${Number(totalPacked || 0).toLocaleString()} units`,
      "Batch Yield",
      `${Number(input.yieldPercentage || 0).toFixed(1)}%`,
    ],
  ];

  if (report?.lossReportNumber) {
    detailRows.push(["Loss Report Ref.", report.lossReportNumber, "QA Outcome", qaOutcome]);
  }

  autoTable(doc, {
    startY: y,
    theme: "grid",
    styles: {
      fontSize: 8.5,
      cellPadding: 3,
      textColor: [24, 24, 27],
      lineColor: [230, 225, 238],
    },
    columnStyles: {
      0: { fontStyle: "bold", fillColor: [250, 250, 250], textColor: [82, 82, 91], cellWidth: 40 },
      1: { cellWidth: 51 },
      2: { fontStyle: "bold", fillColor: [250, 250, 250], textColor: [82, 82, 91], cellWidth: 38 },
      3: { cellWidth: 53 },
    },
    body: detailRows,
  });

  y = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? y) + 9;

  // Section 2: Inspection Outcome Summary
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(91, 42, 134);
  doc.text("QA INSPECTION SUMMARY", 14, y);
  y += 4;

  const summaryBody: string[][] = [
    [
      "Accepted (Cleared for Stock-In)",
      `${Number(acceptedQty).toLocaleString()} units`,
      report?.acceptedReason || (acceptedQty > 0 ? "Meets All Sensory & Packaging Standards" : "—"),
    ],
    [
      "Rejected (Loss & Disposal)",
      `${Number(rejectedQty).toLocaleString()} units`,
      report?.rejectedReason || "—",
    ],
  ];

  autoTable(doc, {
    startY: y,
    theme: "striped",
    styles: { fontSize: 8.5, cellPadding: 3, textColor: [24, 24, 27] },
    headStyles: { fillColor: [91, 42, 134], textColor: [255, 255, 255], fontStyle: "bold" },
    columnStyles: {
      0: { fontStyle: "bold", cellWidth: 58 },
      1: { halign: "right", fontStyle: "bold", cellWidth: 34 },
      2: { cellWidth: 90 },
    },
    head: [["Disposition", "Quantity", "Reason / Notes"]],
    body: summaryBody,
  });

  y = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? y) + 9;

  // Section 3: Quality Inspection Checklist
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(91, 42, 134);
  doc.text("QUALITY INSPECTION CHECKLIST", 14, y);
  y += 4;

  const checklistObj = report?.checklist || {};
  const hasChecklistData = Object.keys(checklistObj).length > 0;
  const checklistBody = CHECKLIST_LABELS.map((item, idx) => {
    const passed = hasChecklistData ? Boolean(checklistObj[item.key]) : qaOutcome !== "Rejected";
    return [String(idx + 1), item.label, passed ? "Passed" : "Failed"];
  });

  autoTable(doc, {
    startY: y,
    theme: "striped",
    styles: { fontSize: 8.5, cellPadding: 3, textColor: [24, 24, 27] },
    headStyles: { fillColor: [91, 42, 134], textColor: [255, 255, 255], fontStyle: "bold" },
    columnStyles: {
      0: { cellWidth: 12, halign: "center" },
      1: { cellWidth: 136 },
      2: { cellWidth: 34, halign: "center", fontStyle: "bold" },
    },
    head: [["#", "Inspection Parameter", "Result"]],
    body: checklistBody,
  });

  y = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? y) + 9;

  // Section 4: Inspector Remarks (if present)
  if (report?.remarks && report.remarks.trim()) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(91, 42, 134);
    doc.text("INSPECTOR REMARKS", 14, y);
    y += 4;

    autoTable(doc, {
      startY: y,
      theme: "grid",
      styles: {
        fontSize: 8.5,
        cellPadding: 3.5,
        textColor: [24, 24, 27],
        lineColor: [230, 225, 238],
      },
      body: [[report.remarks.trim()]],
    });
  }

  // Footer
  const pageHeight = doc.internal.pageSize.getHeight();
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(113, 113, 122);
  doc.text(
    `QA Outcome: ${qaOutcome}  •  Accepted: ${Number(acceptedQty).toLocaleString()} / ${Number(totalPacked).toLocaleString()} units  •  Bren Raphael's Inventory Management System`,
    14,
    pageHeight - 12
  );

  const safeName = reportNo.replace(/[^a-zA-Z0-9_-]/g, "_");
  doc.save(`${safeName}-QA-Report.pdf`);
}
