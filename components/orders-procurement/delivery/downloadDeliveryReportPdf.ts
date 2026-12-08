import { Delivery } from "../types";
import {
  createBrenRaphaelsReport,
  formatReportDate,
  formatReportDateTime,
} from "@/lib/pdf/report-template";

export async function downloadDeliveryReportPdf(delivery: Delivery) {
  try {
    const generatedAt = new Date();
    const deliveryNo = delivery.deliveryNumber || "DLV-REPORT";
    const statusText = delivery.status || "Arrived";
    const arrivalDate = delivery.actualArrivalDate || generatedAt.toISOString();

    const report = await createBrenRaphaelsReport({
      title: "Delivery Arrival Report",
      subtitle: deliveryNo,
      context: `Status: ${statusText}`,
      generatedAt,
    });

    report.addMetaStrip([
      {
        label: "VENDOR / SUPPLIER",
        value: delivery.supplierName || "-",
        subValue: `Destination: ${delivery.receivingLocationName || "Commissary (Receiving Bay)"}`,
      },
      {
        label: "PURCHASE ORDER REF",
        value: delivery.poNumber || "-",
        subValue: `Payment: ${delivery.paymentType || "Payable"}`,
      },
      {
        label: "RECEIVED BY",
        value: delivery.receivedBy || "Vince Neil Madeja",
        subValue: `Arrived: ${formatReportDate(arrivalDate)} (Sched: ${formatReportDate(delivery.scheduledDate)})`,
      },
      { label: "GENERATED", value: formatReportDateTime(generatedAt) },
    ]);

    const tableData = (delivery.items || []).map((item, idx) => {
      const supplyNo = item.itemCode || `SPL-${String(item.itemId || idx + 1).padStart(4, "0")}`;
      const poQty = Number(item.poOrderedQuantity || item.declaredQuantity || 0).toLocaleString();
      const arrivedQty = Number(item.declaredQuantity || 0).toLocaleString();
      return [
        String(idx + 1),
        supplyNo,
        item.itemName || "-",
        item.purchaseUomName || "Unit",
        poQty,
        arrivedQty,
      ];
    });

    report.addSectionHeading(
      "1. Arrived items",
      "Declared delivery quantities against Purchase Order quantities",
    );

    report.addTable({
      head: ["#", "Supply No.", "Particulars", "UOM", "PO Qty", "Arrived Qty"],
      body: tableData,
      emptyMessage: "No delivery items listed.",
      columnStyles: {
        0: { cellWidth: 12, halign: "center" },
        1: { cellWidth: 30, halign: "left", fontStyle: "bold" },
        2: { cellWidth: 68, halign: "left" },
        3: { cellWidth: 22, halign: "left" },
        4: { cellWidth: 25, halign: "right" },
        5: { cellWidth: 25, halign: "right", fontStyle: "bold" },
      },
    });

    const totalShipmentQty = (delivery.items || []).reduce(
      (sum, it) => sum + (Number(it.declaredQuantity) || 0),
      0,
    );

    report.addTotalBar(
      "TOTAL ARRIVED SHIPMENT QUANTITY",
      `${totalShipmentQty.toLocaleString()} item unit(s)`,
    );

    report.addReportNotes([
      `Delivery Arrival Report for ${deliveryNo} (PO Ref: ${delivery.poNumber || "-"}).`,
    ]);

    report.addSignatures([
      {
        label: "Received & confirmed by (Inventory Management)",
        name: delivery.receivedBy || "Vince Neil Madeja",
        subLabel: `Date Received: ${formatReportDate(arrivalDate)}`,
      },
      {
        label: "Delivered by (Supplier / Carrier Representative)",
        name: delivery.supplierName || "Authorized Representative",
        subLabel: `Ref: ${delivery.poNumber || "-"} | ${deliveryNo}`,
      },
    ]);

    report.finalizeAndSave(`Delivery-Report-${delivery.deliveryNumber || "Arrival"}.pdf`);
  } catch (error) {
    console.error("Failed to generate Delivery Report PDF:", error);
    window.print();
  }
}
