import {
  createBrenRaphaelsReport,
  formatReportDate,
  formatReportDateTime,
  PDF_COLORS,
} from "@/lib/pdf/report-template";

export interface GrnExportItem {
  itemId: number;
  itemName: string;
  itemCode?: string;
  categoryName?: string;
  purchaseUomName?: string;
  declaredQuantity?: number | string | null;
  deliveredQuantity?: number | string | null;
  acceptedQuantity?: number | string | null;
  rejectedQuantity?: number | string | null;
  acceptedReason?: string;
  defectReason?: string;
  supplierLotCode?: string;
  expiryDate?: string | null;
  notes?: string;
}

export interface GrnExportData {
  grnNumber: string;
  deliveryNumber?: string;
  poNumber?: string;
  supplierName?: string;
  carrier?: string;
  deliveryNoteNumber?: string;
  receivedDate?: string | Date;
  status?: string;
  receivedBy?: string;
  inspectorName?: string;
  notes?: string;
  items: GrnExportItem[];
}

export async function downloadGrnReportPdf(data: GrnExportData) {
  try {
    const generatedAt = new Date();
    const grnNo = data.grnNumber || "GRN-REPORT";
    const statusText = data.status || "Posted";

    const report = await createBrenRaphaelsReport({
      title: "Goods Receipt Note",
      subtitle: grnNo,
      context: `Status: ${statusText}`,
      generatedAt,
    });

    report.addMetaStrip([
      {
        label: "VENDOR / SUPPLIER",
        value: data.supplierName || "-",
        subValue: `Carrier: ${data.carrier || "Supplier Fleet"}`,
      },
      {
        label: "DELIVERY / PO REF",
        value: data.deliveryNumber || "-",
        subValue: `PO: ${data.poNumber || "-"} · DR: ${data.deliveryNoteNumber || data.deliveryNumber || "-"}`,
      },
      {
        label: "RECEIVED BY",
        value: data.receivedBy || data.inspectorName || "Quality Assurance Specialist",
        subValue: `Received: ${formatReportDate(data.receivedDate || generatedAt)} · Factory / Central Commissary`,
      },
      { label: "GENERATED", value: formatReportDateTime(generatedAt) },
    ]);

    const tableData = (data.items || []).map((item, idx) => {
      const supplyNo = item.itemCode || `SPL-${String(item.itemId || idx + 1).padStart(4, "0")}`;
      const declaredQty = Number(item.declaredQuantity ?? item.deliveredQuantity ?? 0).toLocaleString();
      const deliveredQty = Number(item.deliveredQuantity ?? 0).toLocaleString();
      const acceptedQty = Number(item.acceptedQuantity ?? item.deliveredQuantity ?? 0).toLocaleString();
      const rejectedQty = Number(item.rejectedQuantity ?? 0).toLocaleString();

      const reasons = [
        Number(item.acceptedQuantity ?? 0) > 0 && item.acceptedReason ? `Good: ${item.acceptedReason}` : "",
        Number(item.rejectedQuantity ?? 0) > 0 && item.defectReason ? `Bad: ${item.defectReason}` : "",
        item.notes || "",
      ]
        .filter(Boolean)
        .join(" | ");

      return [
        String(idx + 1),
        supplyNo,
        item.itemName || "-",
        item.purchaseUomName || "Unit",
        declaredQty,
        deliveredQty,
        acceptedQty,
        rejectedQty,
        reasons || "Meets Standard",
      ];
    });

    report.addSectionHeading(
      "1. Received & inspected items",
      "Declared, received, accepted (good), and rejected (bad) quantities per line item",
    );

    report.addTable({
      head: ["#", "Supply No.", "Particulars", "UOM", "Declared", "Received", "Good", "Bad", "Status / Reason"],
      body: tableData,
      emptyMessage: "No received items recorded.",
      fontSize: 7.5,
      columnStyles: {
        0: { cellWidth: 9, halign: "center" },
        1: { cellWidth: 25, halign: "left", fontStyle: "bold" },
        2: { cellWidth: 44, halign: "left" },
        3: { cellWidth: 16, halign: "left" },
        4: { cellWidth: 16, halign: "right" },
        5: { cellWidth: 16, halign: "right" },
        6: { cellWidth: 15, halign: "right", fontStyle: "bold", textColor: PDF_COLORS.green },
        7: { cellWidth: 15, halign: "right", fontStyle: "bold", textColor: PDF_COLORS.red },
        8: { cellWidth: 26, halign: "left" },
      },
    });

    const totalDelivered = (data.items || []).reduce(
      (sum, it) => sum + (Number(it.deliveredQuantity) || 0),
      0,
    );
    const totalAccepted = (data.items || []).reduce(
      (sum, it) => sum + (Number(it.acceptedQuantity ?? it.deliveredQuantity) || 0),
      0,
    );
    const totalRejected = (data.items || []).reduce(
      (sum, it) => sum + (Number(it.rejectedQuantity) || 0),
      0,
    );

    report.addTotalBar(
      "TOTAL RECEIVING & QA SUMMARY",
      `Received: ${totalDelivered.toLocaleString()} | Accepted: ${totalAccepted.toLocaleString()} | Rejected: ${totalRejected.toLocaleString()}`,
    );

    if (data.notes) {
      report.addCalloutBox(data.notes, "Receiving Remarks");
    }

    report.addReportNotes([
      `Official Goods Receipt Note ${grnNo} (PO: ${data.poNumber || "-"} · Delivery: ${data.deliveryNumber || "-"}).`,
    ]);

    report.addSignatures([
      {
        label: "Received & inspected by (QA & Receiving)",
        name: data.receivedBy || data.inspectorName || "Quality Assurance Specialist",
        subLabel: `Date Inspected: ${formatReportDate(data.receivedDate || generatedAt)}`,
      },
      {
        label: "Delivered by (Supplier / Carrier Representative)",
        name: data.carrier || data.supplierName || "Authorized Carrier / Representative",
        subLabel: `Ref: ${data.poNumber || "-"} | ${data.deliveryNumber || "-"}`,
      },
    ]);

    report.finalizeAndSave(`GoodsReceiptNote-${data.grnNumber || "Report"}.pdf`);
  } catch (error) {
    console.error("Failed to generate Goods Receipt Note PDF:", error);
    window.print();
  }
}
