"use client";

import {
  CATEGORY_LABELS,
  CONFIDENCE_LABELS,
  PRIORITY_LABELS,
  type Insight,
  type InsightRun,
} from "@/lib/ai-insights/types";
import {
  createBrenRaphaelsReport,
  formatReportDateTime,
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

function formatGeneratedMeta(iso: string): { date: string; time: string; stamp: string } {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return { date: "—", time: "", stamp: "export" };
  }
  return {
    date: d.toLocaleDateString("en-US", {
      timeZone: "Asia/Manila",
      month: "2-digit",
      day: "2-digit",
      year: "numeric",
    }),
    time: d.toLocaleTimeString("en-US", {
      timeZone: "Asia/Manila",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }),
    stamp: new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Manila",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(d),
  };
}

/** jsPDF Helvetica does not render the Peso symbol cleanly; normalize ₱ to PHP in PDF cells. */
function pdfText(value: string): string {
  return value.replaceAll("₱", "PHP ").replaceAll("—", "-").replaceAll("·", "|");
}

/**
 * Downloads a formatted A4 PDF report aligned with the Bren Raphael's cross-system report template.
 */
export async function downloadAiInsightsPdf(run: InsightRun, activeInsights: Insight[]) {
  const meta = formatGeneratedMeta(run.createdAt);
  const periodText = run.days === 7 ? "Last 7 Days" : "Last 30 Days";

  const report = await createBrenRaphaelsReport({
    title: "AI Insights Report",
    subtitle: periodText,
    context: "Admin Executive Advisory",
    generatedAt: run.createdAt,
  });

  report.addMetaStrip([
    { label: "ANALYSIS PERIOD", value: periodText },
    { label: "ENGINE", value: run.model ?? "Rules-only" },
    { label: "CONFIDENCE", value: run.confidence ? CONFIDENCE_LABELS[run.confidence] : "N/A" },
    { label: "GENERATED", value: formatReportDateTime(run.createdAt) },
  ]);

  report.addKpiCards([
    { label: "Stock-out watch", value: String(run.stats.stockWatch.value), note: run.stats.stockWatch.note },
    { label: "Expiry risk (14d)", value: String(run.stats.expiryRisk.value), note: run.stats.expiryRisk.note },
    { label: "Supplier alerts", value: String(run.stats.supplierAlerts.value), note: run.stats.supplierAlerts.note },
    { label: "Batch QC pass", value: String(run.stats.batchQcPass.value), note: run.stats.batchQcPass.note },
  ]);

  // ─── 1. Executive Brief ───
  report.addSectionHeading("1. Executive brief", "Advisory summary computed from live IMS records");

  const briefSummary = pdfText(
    !run.enoughData
      ? "Not enough operational activity yet to surface reliable patterns."
      : run.summary ??
          (activeInsights.length > 0
            ? `${activeInsights.length} operational item(s) need Admin review across your IMS modules. All figures below are computed deterministically from live IMS records.`
            : "Inventory, expiry, supplier delivery, and branch demand look steady with no urgent alerts."),
  );
  const metaLine = pdfText(
    `Engine: ${run.model ?? "Rules-only"} | Confidence: ${
      run.confidence ? CONFIDENCE_LABELS[run.confidence] : "N/A"
    } | Mode: Advisory only (no automated inventory changes)`,
  );
  report.addCalloutBox(`${briefSummary}\n\n${metaLine}`);

  // ─── 2. Key Operational Metrics ───
  report.addSectionHeading("2. Key operational metrics", "Snapshot across stock watch, expiry, suppliers, QC, and demand");
  report.addTable({
    head: ["Metric", "Value", "Status / Notes"],
    body: [
      ["Stock-out watch", run.stats.stockWatch.value, run.stats.stockWatch.note],
      ["Expiry risk (14d)", run.stats.expiryRisk.value, run.stats.expiryRisk.note],
      ["Supplier alerts", run.stats.supplierAlerts.value, run.stats.supplierAlerts.note],
      ["Batch QC pass", run.stats.batchQcPass.value, run.stats.batchQcPass.note],
      ["Branch demand", run.stats.branchDemand.value, run.stats.branchDemand.note],
    ],
    emptyMessage: "No records flagged for this period.",
  });

  // ─── 3. Active Insights & Recommended Actions ───
  report.addSectionHeading("3. Active insights & recommended actions", "Prioritized operational items requiring review");
  report.addTable({
    head: ["Priority", "Category", "Headline", "Based On", "Recommended Action"],
    body: activeInsights.map((i) => [
      PRIORITY_LABELS[i.priority],
      CATEGORY_LABELS[i.category],
      i.headline,
      i.basedOn,
      i.ai ?? i.nextStep,
    ]),
    emptyMessage: "No records flagged for this period.",
    fontSize: 7.8,
  });

  // ─── 4. Stock-Out Watchlist ───
  if (run.facts.stockRisks.length > 0) {
    report.addSectionHeading("4. Stock-out watchlist", "Items approaching minimum stock threshold based on recent usage");
    report.addTable({
      head: ["Item", "On Hand", "Min Level", "Usage / Day", "Est. Cover", "Open PO"],
      body: run.facts.stockRisks.slice(0, 12).map((s) => [
        s.name,
        `${s.stock} ${s.unit}`,
        `${s.minStock} ${s.unit}`,
        `${s.usedPerDay} ${s.unit}`,
        `~${s.daysLeft}d`,
        s.nextPoNumber ? `${s.nextPoNumber} (${s.openPoQty} ${s.unit})` : "None",
      ]),
      fontSize: 7.8,
    });
  }

  // ─── 5. FEFO Expiring Lots (Next 14 Days) ───
  if (run.facts.expiringLots.length > 0) {
    report.addSectionHeading("5. FEFO expiring lots (next 14 days)", "Lots requiring priority use or disposition");
    report.addTable({
      head: ["Lot Code", "Item", "Qty Left", "Days to Expiry", "Value at Risk"],
      body: run.facts.expiringLots.slice(0, 12).map((l) => [
        l.lotCode,
        l.itemName,
        `${l.qtyRemaining} ${l.unit}`,
        l.daysToExpiry <= 0 ? "Expired / Today" : `${l.daysToExpiry}d`,
        `PHP ${Math.round(l.valueAtRisk).toLocaleString("en-PH")}`,
      ]),
      fontSize: 7.8,
    });
  }

  report.addReportNotes([
    "Advisory only: no automated inventory, procurement, or production changes are executed from this report.",
  ]);

  report.addSignatures([
    { label: "Prepared by", name: "System Administrator" },
    { label: "Signature" },
  ]);

  report.finalizeAndSave(`bren-raphaels-ai-insights-${run.days}d-${meta.stamp}.pdf`);
}

/**
 * Downloads a styled Excel (.xls) report using the exact Bren Raphael's PR / PO header format.
 */
export function downloadAiInsightsExcel(run: InsightRun, activeInsights: Insight[]) {
  const meta = formatGeneratedMeta(run.createdAt);
  const periodText = run.days === 7 ? "Last 7 Days" : "Last 30 Days";
  const sections: string[] = [];

  const renderSection = (
    title: string,
    headers: { label: string; align?: "left" | "right" }[],
    rows: (string | number | null | undefined)[][],
  ) => {
    const colSpan = headers.length;
    const headerRow = headers
      .map(
        (h) =>
          `<th style="background-color:#5B2A86;color:#FFFFFF;font-weight:600;padding:8px 12px;border:1px solid #4A226E;text-align:${h.align ?? "left"};font-size:10.5pt;">${escapeHtml(h.label)}</th>`,
      )
      .join("");
    const bodyRows = rows.length
      ? rows
          .map((cells, rIdx) => {
            const bg = rIdx % 2 === 1 ? "#F7F3FB" : "#FFFFFF";
            return `<tr>${cells
              .map(
                (cell, cIdx) =>
                  `<td style="background-color:${bg};color:#18181B;padding:7px 12px;border:1px solid #D4D4D8;text-align:${headers[cIdx]?.align ?? "left"};font-size:10pt;vertical-align:top;">${escapeHtml(cell)}</td>`,
              )
              .join("")}</tr>`;
          })
          .join("")
      : `<tr><td colspan="${colSpan}" style="background-color:#FAFAFA;color:#71717A;padding:8px 12px;border:1px solid #D4D4D8;font-style:italic;">No records flagged for this period.</td></tr>`;

    sections.push(`
      <tr><td colspan="5" style="height:12px;border:none;"></td></tr>
      <tr><td colspan="${colSpan}" style="background-color:#EFE8F7;color:#2A0F3F;font-weight:600;padding:8px 12px;border:1px solid #D4D4D8;font-size:11pt;">${escapeHtml(title)}</td></tr>
      <tr>${headerRow}</tr>
      ${bodyRows}
    `);
  };

  renderSection(
    "1. KEY OPERATIONAL METRICS",
    [{ label: "Metric" }, { label: "Value", align: "right" }, { label: "Status / Notes" }],
    [
      ["Stock-out watch", run.stats.stockWatch.value, run.stats.stockWatch.note],
      ["Expiry risk (14d)", run.stats.expiryRisk.value, run.stats.expiryRisk.note],
      ["Supplier alerts", run.stats.supplierAlerts.value, run.stats.supplierAlerts.note],
      ["Batch QC pass", run.stats.batchQcPass.value, run.stats.batchQcPass.note],
      ["Branch demand", run.stats.branchDemand.value, run.stats.branchDemand.note],
    ],
  );

  renderSection(
    "2. ACTIVE INSIGHTS & RECOMMENDED ACTIONS",
    [
      { label: "Priority" },
      { label: "Category" },
      { label: "Headline" },
      { label: "Based On" },
      { label: "Recommended Action" },
    ],
    activeInsights.map((i) => [
      PRIORITY_LABELS[i.priority],
      CATEGORY_LABELS[i.category],
      i.headline,
      i.basedOn,
      i.ai ?? i.nextStep,
    ]),
  );

  const html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">
<head><meta charset="utf-8" /><style>body{font-family:Calibri,Arial,sans-serif;color:#18181B;}table{border-collapse:collapse;}</style></head>
<body>
  <table>
    <tr>
      <td colspan="3" style="font-size:15pt;font-weight:700;color:#18181B;padding:6px 12px;border:none;">BREN RAPHAEL'S UBE JAM &amp; HALAYA</td>
      <td colspan="2" style="font-size:11pt;font-weight:700;color:#5B2A86;text-align:right;padding:6px 12px;border:none;">AI INSIGHTS EXECUTIVE REPORT</td>
    </tr>
    <tr>
      <td colspan="3" style="font-size:9.5pt;color:#52525B;padding:2px 12px;border:none;">Block 14 Lot1A, Marigman St., San Roque, Antipolo, 1870 Rizal</td>
      <td colspan="2" style="font-size:9.5pt;color:#18181B;text-align:right;padding:2px 12px;border:none;"><strong>Period:</strong> ${escapeHtml(periodText)}</td>
    </tr>
    <tr>
      <td colspan="3" style="font-size:9.5pt;color:#52525B;padding:2px 12px 10px 12px;border-bottom:2px solid #18181B;">Contact: (02) 8650-1234 | info@brenraphaels.com</td>
      <td colspan="2" style="font-size:9.5pt;color:#52525B;text-align:right;padding:2px 12px 10px 12px;border-bottom:2px solid #18181B;">Generated: ${escapeHtml(meta.date)} ${escapeHtml(meta.time)}</td>
    </tr>
    ${sections.join("")}
  </table>
</body>
</html>`;

  const blob = new Blob(["\uFEFF", html], { type: "application/vnd.ms-excel;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `bren-raphaels-ai-insights-${run.days}d-${meta.stamp}.xls`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
