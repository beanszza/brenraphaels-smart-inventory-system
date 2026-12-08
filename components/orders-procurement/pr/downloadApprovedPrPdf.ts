import type { PurchaseRequisition } from "../types";
import { normalizePrPriority } from "@/lib/orders/requisition-lifecycle";
import {
  createBrenRaphaelsReport,
  formatReportDate,
  formatReportDateTime,
} from "@/lib/pdf/report-template";

/**
 * Generates and downloads an Approved Purchase Requisition PDF aligned with the
 * Bren Raphael's cross-system report template.
 */
export async function downloadApprovedPrPdf(pr: PurchaseRequisition) {
  const generatedAt = new Date();
  const priority = normalizePrPriority(pr.priority);
  const requestedBy =
    pr.requestedBy && pr.requestedBy !== "Unauthenticated"
      ? pr.requestedBy
      : "Inventory Manager";

  const report = await createBrenRaphaelsReport({
    title: "Approved Purchase Requisition",
    subtitle: pr.prNumber,
    context: `Status: ${pr.status} · Priority: ${priority}`,
    generatedAt,
  });

  report.addMetaStrip([
    { label: "REQUISITION NO.", value: pr.prNumber, subValue: `Department: ${pr.department || "Inventory"}` },
    { label: "REQUEST / REQUIRED", value: formatReportDate(pr.requestDate), subValue: `Required: ${formatReportDate(pr.requiredDate)}` },
    { label: "REQUESTED BY", value: requestedBy, subValue: `Priority: ${priority}` },
    { label: "GENERATED", value: formatReportDateTime(generatedAt) },
  ]);

  // Section 1: Requisition Details
  report.addSectionHeading(
    "1. Requisition details",
    "Overview of purchase requisition metadata and purpose",
  );

  report.addKeyValueTable([
    ["Purchase Requisition No.", pr.prNumber, "Status", pr.status],
    ["Request Date", formatReportDate(pr.requestDate), "Required Date", formatReportDate(pr.requiredDate)],
    ["Requested By", requestedBy, "Department", pr.department || "Inventory"],
    ["Purpose", pr.purpose || pr.requestType || "Stock Replenishment", "Priority", priority],
  ]);

  // Section 2: Requested Items
  report.addSectionHeading(
    `2. Requested items (${pr.items?.length || 0})`,
    "Supplies requested for procurement and current inventory reference",
  );

  const itemsBody =
    pr.items && pr.items.length > 0
      ? pr.items.map((item, idx) => [
          String(idx + 1),
          item.itemName || "-",
          item.itemCode || `SPL-${item.itemId}`,
          item.uomName || "Unit",
          Number(item.actualInventory || 0).toLocaleString(),
          Number(item.requestedQuantity || 0).toLocaleString(),
        ])
      : [];

  report.addTable({
    head: ["#", "Supply Name", "Supply No.", "Unit", "Actual Inv.", "Qty (To Order)"],
    body: itemsBody,
    emptyMessage: "No items listed.",
    columnStyles: {
      0: { cellWidth: 10, halign: "center" },
      4: { halign: "right" },
      5: { halign: "right", fontStyle: "bold" },
    },
  });

  // Section 3: Notes (if present)
  if (pr.notes && pr.notes.trim()) {
    report.addSectionHeading("3. Requisition notes");
    report.addCalloutBox(pr.notes.trim());
  }

  report.addReportNotes([
    `Total items requested: ${pr.items?.length || 0} item(s).`,
  ]);

  report.addSignatures([
    { label: "Prepared by", name: requestedBy, subLabel: `Date: ${formatReportDate(pr.requestDate)}` },
    { label: "Signature" },
  ]);

  report.finalizeAndSave(`${pr.prNumber}.pdf`);
}
