import type { StockWriteOffDto } from "./types";
import {
  createBrenRaphaelsReport,
  formatReportDate,
  formatReportDateTime,
} from "@/lib/pdf/report-template";

export async function downloadStockWriteOffPdf(swo: StockWriteOffDto) {
  try {
    const generatedAt = new Date();
    const report = await createBrenRaphaelsReport({
      title: "Stock Write-Off Report",
      subtitle: swo.swoNumber,
      context: `Status: ${swo.status}`,
      generatedAt,
    });

    const requestedBy = swo.requestedByName || swo.requestedBy || "-";
    const approvedBy = swo.approvedByName || swo.approvedBy || "Pending";
    const removedBy = swo.removedByName || swo.removedBy || "Pending";

    report.addMetaStrip([
      { label: "DOCUMENT NO.", value: swo.swoNumber, subValue: `Total Items: ${swo.items.length}` },
      { label: "REQUESTED BY", value: requestedBy, subValue: `Date: ${formatReportDate(swo.requestedAt)}` },
      {
        label: "APPROVED BY",
        value: approvedBy,
        subValue: swo.approvedAt ? `Date: ${formatReportDate(swo.approvedAt)}` : undefined,
      },
      { label: "GENERATED", value: formatReportDateTime(generatedAt) },
    ]);

    const tableData: string[][] = [];
    let rowIdx = 1;
    let totalQty = 0;

    for (const item of swo.items) {
      const isFinishedGood =
        (item.itemType || "").toLowerCase().includes("finished") || Boolean(item.variantName);
      const name = item.variantName ? `${item.itemName} - ${item.variantName}` : item.itemName;

      for (const line of item.lines) {
        totalQty += Number(line.quantity || 0);
        const reason =
          line.reason === "Other" && line.reasonOther ? `Other: ${line.reasonOther}` : line.reason;
        const disposition =
          line.disposition === "Other" && line.dispositionOther
            ? `Other: ${line.dispositionOther}`
            : line.disposition;

        tableData.push([
          String(rowIdx++),
          name,
          item.itemType,
          line.lotCode,
          item.hasExpiry && line.expiryDate ? formatReportDate(line.expiryDate) : "-",
          isFinishedGood ? `${line.quantity}` : `${line.quantity} ${item.uomName}`,
          reason,
          disposition,
        ]);
      }
    }

    report.addSectionHeading(
      "1. Written-off items",
      "Affected batches, quantities, reasons, and disposition actions",
    );

    report.addTable({
      head: [
        "#",
        "Item Name",
        "Category",
        "Batch / Lot No.",
        "Expiry Date",
        "Affected Qty",
        "Reason",
        "Disposition",
      ],
      body: tableData,
      emptyMessage: "No written-off item lines recorded.",
      fontSize: 7.6,
      columnStyles: {
        0: { cellWidth: 9, halign: "center" },
        1: { cellWidth: 38, halign: "left", fontStyle: "bold" },
        2: { cellWidth: 22, halign: "left" },
        3: { cellWidth: 28, halign: "left", fontStyle: "bold" },
        4: { cellWidth: 20, halign: "center" },
        5: { cellWidth: 21, halign: "right", fontStyle: "bold" },
        6: { cellWidth: 22, halign: "left" },
        7: { cellWidth: 22, halign: "left" },
      },
    });

    report.addTotalBar("TOTAL WRITTEN-OFF QUANTITY", `${totalQty.toLocaleString()} unit(s)`);

    if (swo.generalRemarks) {
      report.addCalloutBox(swo.generalRemarks, "General Remarks");
    }

    report.addReportNotes([
      `Stock Write-Off reference ${swo.swoNumber} (${swo.status}).`,
    ]);

    report.addSignatures([
      {
        label: "Requested by",
        name: swo.requestedByName || swo.requestedBy || "Inventory Personnel",
        subLabel: formatReportDate(swo.requestedAt),
      },
      {
        label: "Approved by",
        name: swo.approvedByName || swo.approvedBy || "Operations Manager / Admin",
        subLabel: swo.approvedAt ? formatReportDate(swo.approvedAt) : "Pending",
      },
      {
        label: "Removed from inventory by",
        name: removedBy === "Pending" ? "Inventory Manager" : removedBy,
        subLabel: swo.removedAt ? formatReportDate(swo.removedAt) : "Pending",
      },
    ]);

    report.finalizeAndSave(`${swo.swoNumber}_Report.pdf`);
  } catch (error) {
    console.error("Failed to generate Stock Write-Off PDF report:", error);
  }
}
