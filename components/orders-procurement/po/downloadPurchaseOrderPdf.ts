import { PurchaseOrderPO } from "../types";
import {
  createBrenRaphaelsReport,
  formatReportDate,
  formatReportDateTime,
  formatReportMoney,
} from "@/lib/pdf/report-template";

export async function downloadPurchaseOrderPdf(po: PurchaseOrderPO) {
  try {
    const generatedAt = new Date();
    const isApproved =
      po.status === "Approved" ||
      po.status === "Ordered" ||
      po.status === "Partially Delivered" ||
      po.status === "Delivered";

    const report = await createBrenRaphaelsReport({
      title: "Purchase Order",
      subtitle: po.poNumber,
      context: `Status: ${po.status}`,
      generatedAt,
    });

    const supplierContact = [po.supplierContactPerson, po.supplierEmail]
      .filter(Boolean)
      .join(" · ");

    report.addMetaStrip([
      {
        label: "VENDOR / SUPPLIER",
        value: po.supplierName || "-",
        subValue: [po.supplierAddress, supplierContact].filter(Boolean).join("\n") || undefined,
      },
      {
        label: "ORDER DATE",
        value: formatReportDateTime(po.orderDate || generatedAt),
        subValue: po.prNumber ? `PR Ref: ${po.prNumber}` : undefined,
      },
      {
        label: "PREPARED BY",
        value: po.requestedBy || "Vince Neil Madeja",
        subValue: "Inventory Management",
      },
      { label: "GENERATED", value: formatReportDateTime(generatedAt) },
    ]);

    const tableData = (po.items || []).map((item) => {
      const unitPrice =
        item.unitPrice ||
        (item.poItemQuantity > 0 ? item.totalPrice / item.poItemQuantity : 0);
      const hasPrice = unitPrice > 0;
      const formattedUnitPrice = hasPrice
        ? formatReportMoney(unitPrice)
        : "Pending Confirmation";
      const formattedLineTotal =
        item.totalPrice > 0 ? formatReportMoney(item.totalPrice) : "-";

      return [
        `${item.itemName}\n(Unit of Measure: ${item.purchaseUomName || "Unit"})`,
        `${Number(item.poItemQuantity).toLocaleString()} ${item.purchaseUomName || ""}`.trim(),
        formattedUnitPrice,
        formattedLineTotal,
      ];
    });

    report.addSectionHeading(
      "1. Order particulars",
      "Requested supplies, quantities, unit pricing, and line totals",
    );

    report.addTable({
      head: ["Particulars", "Quantity", "Unit Price", "Amount"],
      body: tableData,
      emptyMessage: "No order items specified.",
      columnStyles: {
        0: { cellWidth: 80, halign: "left" },
        1: { cellWidth: 32, halign: "center", fontStyle: "bold" },
        2: { cellWidth: 38, halign: "right" },
        3: { cellWidth: 32, halign: "right", fontStyle: "bold" },
      },
    });

    const totalStr =
      po.totalAmount > 0
        ? formatReportMoney(po.totalAmount)
        : isApproved
          ? "PHP 0.00"
          : "Pending Confirmation";

    report.addTotalBar("TOTAL AMOUNT DUE", totalStr);

    report.addReportNotes([
      `Official procurement document for Purchase Order ${po.poNumber}${po.prNumber ? ` (PR Ref: ${po.prNumber})` : ""}.`,
      "All amounts are in Philippine pesos (PHP).",
    ]);

    const approverDate = po.supplierApprovedDate
      ? formatReportDate(po.supplierApprovedDate)
      : "Pending";

    report.addSignatures([
      {
        label: "Prepared by (Inventory Management)",
        name: po.requestedBy || "Vince Neil Madeja",
        subLabel: "Inventory Manager · Bren Raphael's Ube Jam & Halaya",
      },
      {
        label: "Approved by (Authorized Supplier Representative)",
        name: po.supplierApprovedBy || undefined,
        subLabel: `Authorized Representative · Date: ${approverDate}`,
      },
    ]);

    report.finalizeAndSave(`Purchase-Order-${po.poNumber}.pdf`);
  } catch (error) {
    console.error("Failed to generate Purchase Order PDF:", error);
    window.print();
  }
}
