"use client";

import type { DashboardAnalytics } from "@/lib/dashboard/types";
import {
  createBrenRaphaelsReport,
  formatReportDateTime,
  type ReportKpiCard,
} from "@/lib/pdf/report-template";

function escapeHtml(val: string | number | null | undefined): string {
  const raw = val === null || val === undefined ? "" : String(val);
  const s = typeof val === "string" && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatPeriodLabel(analytics: DashboardAnalytics): string {
  if (analytics.dateRange) {
    const { from, to, label } = analytics.dateRange;
    return label ? `${label} (${from} to ${to})` : `${from} to ${to}`;
  }
  return "Live Snapshot (Present)";
}

function formatGeneratedMeta(iso: string): { date: string; time: string; stamp: string } {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return { date: "—", time: "", stamp: "export" };
  }
  return {
    date: d.toLocaleDateString("en-US", { month: "2-digit", day: "2-digit", year: "numeric" }),
    time: d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true }),
    stamp: iso.slice(0, 10),
  };
}

/**
 * Downloads a styled Microsoft Excel workbook (.xls) modeled on the Bren Raphael's
 * PO / PR PDF report format: company header block, spaced columns, borders, and
 * brand-purple section headers.
 */
export function downloadDashboardExcel(analytics: DashboardAnalytics) {
  const meta = formatGeneratedMeta(analytics.generatedAt);
  const periodText = formatPeriodLabel(analytics);

  const sections: string[] = [];

  const renderSection = (
    title: string,
    headers: { label: string; align?: "left" | "right" | "center" }[],
    rows: (string | number | null | undefined)[][],
  ) => {
    const colSpan = headers.length;
    const headerRow = headers
      .map(
        (h) =>
          `<th style="background-color:#5B2A86;color:#FFFFFF;font-weight:600;padding:8px 12px;border:1px solid #4A226E;text-align:${h.align ?? "left"};font-size:11pt;">${escapeHtml(h.label)}</th>`,
      )
      .join("");

    const bodyRows = rows.length
      ? rows
          .map((cells, rIdx) => {
            const bg = rIdx % 2 === 1 ? "#F7F3FB" : "#FFFFFF";
            const tds = cells
              .map((cell, cIdx) => {
                const align = headers[cIdx]?.align ?? "left";
                return `<td style="background-color:${bg};color:#18181B;padding:7px 12px;border:1px solid #D4D4D8;text-align:${align};font-size:10.5pt;vertical-align:top;">${escapeHtml(cell)}</td>`;
              })
              .join("");
            return `<tr>${tds}</tr>`;
          })
          .join("")
      : `<tr><td colspan="${colSpan}" style="background-color:#FAFAFA;color:#71717A;padding:8px 12px;border:1px solid #D4D4D8;font-style:italic;">No records available for this period.</td></tr>`;

    sections.push(`
      <tr><td colspan="6" style="height:14px;border:none;"></td></tr>
      <tr><td colspan="${colSpan}" style="background-color:#EFE8F7;color:#2A0F3F;font-weight:600;padding:8px 12px;border:1px solid #D4D4D8;font-size:11.5pt;letter-spacing:0.3px;">${escapeHtml(title)}</td></tr>
      <tr>${headerRow}</tr>
      ${bodyRows}
    `);
  };

  // 1. Key Metrics
  const kpiRows: (string | number)[][] = [];
  if (analytics.kpis.activeInventory) {
    kpiRows.push(["Active Inventory", analytics.kpis.activeInventory.value, analytics.kpis.activeInventory.unit, "Current live count"]);
  }
  if (analytics.kpis.lowStockAlerts) {
    kpiRows.push(["Low Stock Alerts", analytics.kpis.lowStockAlerts.value, analytics.kpis.lowStockAlerts.unit, "Items at or below minimum"]);
  }
  if (analytics.kpis.productionBatches) {
    const t = analytics.kpis.productionBatches.trend;
    kpiRows.push([
      "Production Batches",
      analytics.kpis.productionBatches.value,
      analytics.kpis.productionBatches.unit,
      t === null ? "No prior period comparison" : `${t >= 0 ? "+" : ""}${t}% vs prior period`,
    ]);
  }
  if (analytics.kpis.activeSuppliers) {
    kpiRows.push(["Active Suppliers", analytics.kpis.activeSuppliers.value, analytics.kpis.activeSuppliers.unit, "Registered vendor partners"]);
  }
  if (kpiRows.length) {
    renderSection(
      "1. KEY PERFORMANCE INDICATORS",
      [
        { label: "Metric" },
        { label: "Value", align: "right" },
        { label: "Unit" },
        { label: "Notes" },
      ],
      kpiRows,
    );
  }

  // 2. Procurement Trend
  if (analytics.procurementTrend) {
    renderSection(
      "2. PROCUREMENT TREND",
      [
        { label: "Period" },
        { label: "Purchase Orders", align: "right" },
        { label: "Order Value (PHP K)", align: "right" },
      ],
      analytics.procurementTrend.map((m) => [m.month, m.orders, `PHP ${m.valueK.toLocaleString()}K`]),
    );
  }

  // 3. Procurement Recommendations
  if (analytics.procurementRecommendations) {
    renderSection(
      "3. PROCUREMENT RECOMMENDATIONS",
      [
        { label: "Item Code" },
        { label: "Item Name" },
        { label: "Preferred Supplier" },
        { label: "Order Qty", align: "right" },
        { label: "Urgency", align: "center" },
        { label: "Basis / Reason" },
      ],
      analytics.procurementRecommendations.map((r) => [
        r.id,
        r.item,
        r.supplier,
        `${r.recommendedQty.toLocaleString()} ${r.unit}`,
        r.urgency,
        r.reason,
      ]),
    );
  }

  // 4. Inventory Demand Forecast
  if (analytics.inventoryForecasts) {
    renderSection(
      "4. INVENTORY DEMAND FORECAST (30-DAY PROJECTION)",
      [
        { label: "SKU" },
        { label: "Item Name" },
        { label: "Current Stock", align: "right" },
        { label: "30-Day Demand", align: "right" },
        { label: "Days Left", align: "right" },
        { label: "Urgency", align: "center" },
      ],
      analytics.inventoryForecasts.map((f) => [
        f.sku,
        f.item,
        `${f.currentStock.toLocaleString()} ${f.unit}`,
        `${f.forecastedDemand.toLocaleString()} ${f.unit}`,
        `~${f.daysRemaining}d`,
        f.urgency,
      ]),
    );
  }

  // 5. Supplier Performance
  if (analytics.supplierPerformance) {
    renderSection(
      "5. SUPPLIER PERFORMANCE",
      [
        { label: "Supplier" },
        { label: "On-Time Rate", align: "right" },
        { label: "Avg Lead Time", align: "right" },
        { label: "Defect Rate", align: "right" },
      ],
      analytics.supplierPerformance.map((s) => [
        s.supplier,
        `${s.onTimeRate}%`,
        `${s.avgLeadDays}d`,
        `${s.defectRate}%`,
      ]),
    );
  }

  // 6. Inventory Distribution
  if (analytics.inventoryDistribution) {
    const total = analytics.inventoryDistribution.reduce((sum, c) => sum + c.value, 0) || 1;
    renderSection(
      "6. INVENTORY DISTRIBUTION BY CATEGORY",
      [
        { label: "Category" },
        { label: "Active Items", align: "right" },
        { label: "Share", align: "right" },
      ],
      analytics.inventoryDistribution.map((c) => [
        c.name,
        c.value,
        `${Math.round((c.value / total) * 100)}%`,
      ]),
    );
  }

  // 7. Production Quality
  if (analytics.productionQuality) {
    const total = analytics.productionQuality.reduce((sum, q) => sum + q.value, 0) || 1;
    renderSection(
      "7. PRODUCTION QUALITY OUTCOMES",
      [
        { label: "Outcome" },
        { label: "Batches", align: "right" },
        { label: "Share", align: "right" },
      ],
      analytics.productionQuality.map((q) => [
        q.name,
        q.value,
        `${Math.round((q.value / total) * 100)}%`,
      ]),
    );
  }

  // 8. Distribution Analytics
  if (analytics.distribution) {
    renderSection(
      "8. DISTRIBUTION ANALYTICS BY BRANCH",
      [
        { label: "Branch / Destination" },
        { label: "Received", align: "right" },
        { label: "Total Transfers", align: "right" },
      ],
      analytics.distribution.map((d) => [d.branch, d.received, d.transfers]),
    );
  }

  const html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:x="urn:schemas-microsoft-com:office:excel"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="utf-8" />
  <style>
    body { font-family: Calibri, Arial, sans-serif; color: #18181B; }
    table { border-collapse: collapse; }
  </style>
</head>
<body>
  <table>
    <colgroup>
      <col style="width:200px;" />
      <col style="width:220px;" />
      <col style="width:200px;" />
      <col style="width:150px;" />
      <col style="width:110px;" />
      <col style="width:320px;" />
    </colgroup>
    <tr>
      <td colspan="4" style="font-size:15pt;font-weight:700;color:#18181B;padding:6px 12px;border:none;">BREN RAPHAEL'S UBE JAM &amp; HALAYA</td>
      <td colspan="2" style="font-size:11pt;font-weight:700;color:#5B2A86;text-align:right;padding:6px 12px;border:none;">DASHBOARD ANALYTICS REPORT</td>
    </tr>
    <tr>
      <td colspan="4" style="font-size:9.5pt;color:#52525B;padding:2px 12px;border:none;">Block 14 Lot1A, Marigman St., San Roque, Antipolo, 1870 Rizal</td>
      <td colspan="2" style="font-size:9.5pt;color:#18181B;text-align:right;padding:2px 12px;border:none;"><strong>Period:</strong> ${escapeHtml(periodText)}</td>
    </tr>
    <tr>
      <td colspan="4" style="font-size:9.5pt;color:#52525B;padding:2px 12px 10px 12px;border-bottom:2px solid #18181B;">Contact: (02) 8650-1234 | info@brenraphaels.com</td>
      <td colspan="2" style="font-size:9.5pt;color:#52525B;text-align:right;padding:2px 12px 10px 12px;border-bottom:2px solid #18181B;">Generated: ${escapeHtml(meta.date)} ${escapeHtml(meta.time)}</td>
    </tr>
    ${sections.join("")}
  </table>
</body>
</html>`;

  const blob = new Blob(["\uFEFF", html], {
    type: "application/vnd.ms-excel;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const suffix = analytics.dateRange
    ? `${analytics.dateRange.from}_to_${analytics.dateRange.to}`
    : meta.stamp;
  const link = document.createElement("a");
  link.href = url;
  link.download = `bren-raphaels-dashboard-${suffix}.xls`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/**
 * Downloads a formatted A4 PDF report aligned with the Bren Raphael's cross-system report template.
 */
export async function downloadDashboardPdf(analytics: DashboardAnalytics) {
  const meta = formatGeneratedMeta(analytics.generatedAt);
  const periodText = formatPeriodLabel(analytics);
  const generatedAt = analytics.generatedAt || new Date().toISOString();

  const report = await createBrenRaphaelsReport({
    title: "Dashboard Analytics Report",
    subtitle: periodText,
    context: "Bren Raphael's Commissary & Operations",
    generatedAt,
  });

  report.addMetaStrip([
    { label: "REPORT PERIOD", value: periodText },
    { label: "SCOPE", value: "All Active IMS Modules" },
    { label: "PREPARED BY", value: "System Administrator" },
    { label: "GENERATED", value: formatReportDateTime(generatedAt) },
  ]);

  const kpiCards: ReportKpiCard[] = [];
  const kpiRows: (string | number)[][] = [];
  if (analytics.kpis.activeInventory) {
    kpiCards.push({
      label: "Active Inventory",
      value: `${analytics.kpis.activeInventory.value.toLocaleString()}`,
      note: analytics.kpis.activeInventory.unit,
    });
    kpiRows.push(["Active Inventory", analytics.kpis.activeInventory.value, analytics.kpis.activeInventory.unit]);
  }
  if (analytics.kpis.lowStockAlerts) {
    kpiCards.push({
      label: "Low Stock Alerts",
      value: `${analytics.kpis.lowStockAlerts.value.toLocaleString()}`,
      note: analytics.kpis.lowStockAlerts.unit,
      tone: analytics.kpis.lowStockAlerts.value > 0 ? "negative" : "positive",
    });
    kpiRows.push(["Low Stock Alerts", analytics.kpis.lowStockAlerts.value, analytics.kpis.lowStockAlerts.unit]);
  }
  if (analytics.kpis.productionBatches) {
    const t = analytics.kpis.productionBatches.trend;
    kpiCards.push({
      label: "Production Batches",
      value: `${analytics.kpis.productionBatches.value.toLocaleString()}`,
      note: t === null ? analytics.kpis.productionBatches.unit : `${t >= 0 ? "+" : ""}${t}% vs prior period`,
      tone: t === null ? "default" : t >= 0 ? "positive" : "negative",
    });
    kpiRows.push(["Production Batches", analytics.kpis.productionBatches.value, analytics.kpis.productionBatches.unit]);
  }
  if (analytics.kpis.activeSuppliers) {
    kpiCards.push({
      label: "Active Suppliers",
      value: `${analytics.kpis.activeSuppliers.value.toLocaleString()}`,
      note: analytics.kpis.activeSuppliers.unit,
    });
    kpiRows.push(["Active Suppliers", analytics.kpis.activeSuppliers.value, analytics.kpis.activeSuppliers.unit]);
  }

  if (kpiCards.length) {
    report.addKpiCards(kpiCards);
  }

  let sectionIndex = 1;
  const addSectionTable = (
    title: string,
    subtitle: string,
    head: string[],
    body: (string | number)[][],
  ) => {
    report.addSectionHeading(`${sectionIndex++}. ${title}`, subtitle);
    report.addTable({
      head,
      body,
      emptyMessage: "No records available for this period.",
    });
  };

  if (kpiRows.length) {
    addSectionTable(
      "Key performance indicators",
      "Current operational metrics across inventory, production, and suppliers",
      ["Metric", "Value", "Unit"],
      kpiRows,
    );
  }

  if (analytics.procurementTrend) {
    addSectionTable(
      "Procurement trend",
      "Monthly purchase order volume and total order value",
      ["Period", "Purchase Orders", "Order Value (PHP K)"],
      analytics.procurementTrend.map((m) => [m.month, m.orders, `PHP ${m.valueK.toLocaleString()}K`]),
    );
  }

  if (analytics.procurementRecommendations) {
    addSectionTable(
      "Procurement recommendations",
      "Suggested replenishment orders based on stock levels and supplier lead times",
      ["Code", "Item", "Supplier", "Order Qty", "Urgency"],
      analytics.procurementRecommendations.map((r) => [r.id, r.item, r.supplier, `${r.recommendedQty} ${r.unit}`, r.urgency]),
    );
  }

  if (analytics.inventoryForecasts) {
    addSectionTable(
      "Inventory demand forecast",
      "30-day projected consumption and estimated days of stock remaining",
      ["SKU", "Item", "Current Stock", "30-Day Demand", "Days Left", "Urgency"],
      analytics.inventoryForecasts.map((f) => [f.sku, f.item, `${f.currentStock} ${f.unit}`, `${f.forecastedDemand} ${f.unit}`, `~${f.daysRemaining}d`, f.urgency]),
    );
  }

  if (analytics.supplierPerformance) {
    addSectionTable(
      "Supplier performance",
      "On-time delivery rate, average lead time, and defect rate by vendor",
      ["Supplier", "On-Time Rate", "Avg Lead Time", "Defect Rate"],
      analytics.supplierPerformance.map((s) => [s.supplier, `${s.onTimeRate}%`, `${s.avgLeadDays}d`, `${s.defectRate}%`]),
    );
  }

  if (analytics.inventoryDistribution) {
    const total = analytics.inventoryDistribution.reduce((s, c) => s + c.value, 0) || 1;
    addSectionTable(
      "Inventory distribution",
      "Active inventory count and share by category",
      ["Category", "Active Items", "Share"],
      analytics.inventoryDistribution.map((c) => [c.name, c.value, `${Math.round((c.value / total) * 100)}%`]),
    );
  }

  if (analytics.productionQuality) {
    const total = analytics.productionQuality.reduce((s, q) => s + q.value, 0) || 1;
    addSectionTable(
      "Production quality",
      "Batch quality assurance outcomes and share",
      ["Outcome", "Batches", "Share"],
      analytics.productionQuality.map((q) => [q.name, q.value, `${Math.round((q.value / total) * 100)}%`]),
    );
  }

  if (analytics.distribution) {
    addSectionTable(
      "Distribution analytics",
      "Stock transfer volume received and dispatched by branch",
      ["Branch", "Received", "Transfers"],
      analytics.distribution.map((d) => [d.branch, d.received, d.transfers]),
    );
  }

  report.addReportNotes([
    `Report period: ${periodText}.`,
  ]);

  report.addSignatures([
    { label: "Prepared by", name: "System Administrator" },
    { label: "Signature" },
  ]);

  const suffix = analytics.dateRange
    ? `${analytics.dateRange.from}_to_${analytics.dateRange.to}`
    : meta.stamp;
  report.finalizeAndSave(`bren-raphaels-dashboard-${suffix}.pdf`);
}
