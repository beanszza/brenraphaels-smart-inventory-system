"use client";

import {
  CATEGORY_LABELS,
  CONFIDENCE_LABELS,
  PRIORITY_LABELS,
  type Insight,
  type InsightRun,
} from "@/lib/ai-insights/types";

function escapeHtml(val: string | number | null | undefined): string {
  const s = val === null || val === undefined ? "" : String(val);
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
 * Downloads a formatted A4 PDF report using the exact Bren Raphael's PR / PO PDF header and tables.
 */
export async function downloadAiInsightsPdf(run: InsightRun, activeInsights: Insight[]) {
  const jspdfModule = await import("jspdf");
  const jsPDF = jspdfModule.jsPDF;
  const autoTableModule = await import("jspdf-autotable");
  const autoTable = autoTableModule.default;

  const doc = new jsPDF({ format: "a4", orientation: "portrait" });
  const meta = formatGeneratedMeta(run.createdAt);
  const periodText = run.days === 7 ? "Last 7 Days" : "Last 30 Days";

  // ─── Company Header (exact PR / PO PDF format) ───
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.setTextColor(20, 20, 20);
  doc.text("BREN RAPHAEL'S UBE JAM & HALAYA", 14, 20);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(80, 80, 80);
  doc.text("Block 14 Lot1A, Marigman St., San Roque,", 14, 25);
  doc.text("Antipolo, 1870 Rizal", 14, 29);
  doc.text("Contact: (02) 8650-1234 | info@brenraphaels.com", 14, 33);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(91, 42, 134);
  doc.text("AI INSIGHTS EXECUTIVE REPORT", 196, 20, { align: "right" });

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(20, 20, 20);
  doc.text(periodText, 196, 26, { align: "right" });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(80, 80, 80);
  doc.text(`Generated: ${meta.date} ${meta.time}`, 196, 32, { align: "right" });

  doc.setDrawColor(30, 30, 30);
  doc.setLineWidth(0.6);
  doc.line(14, 38, 196, 38);

  let cursorY = 44;

  // ─── 1. Executive Brief Box ───
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(42, 15, 63);
  doc.text("1. EXECUTIVE BRIEF", 14, cursorY);
  cursorY += 3;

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

  autoTable(doc, {
    startY: cursorY,
    body: [[`${briefSummary}\n\n${metaLine}`]],
    theme: "grid",
    styles: {
      fontSize: 8.5,
      cellPadding: 4,
      fillColor: [247, 243, 251],
      textColor: [24, 24, 27],
      lineColor: [233, 221, 247],
      lineWidth: 0.3,
    },
    margin: { left: 14, right: 14 },
  });
  cursorY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? cursorY + 20) + 9;

  const addTable = (title: string, head: string[], body: (string | number)[][]) => {
    if (cursorY > 250) {
      doc.addPage();
      cursorY = 20;
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(42, 15, 63);
    doc.text(title, 14, cursorY);

    autoTable(doc, {
      startY: cursorY + 3,
      head: [head],
      body: body.length
        ? body.map((row) => row.map((c) => (typeof c === "string" ? pdfText(c) : c)))
        : [["No records flagged for this period.", ...Array(head.length - 1).fill("")]],
      theme: "grid",
      styles: { fontSize: 8, cellPadding: 2.8, lineColor: [220, 220, 226], lineWidth: 0.25 },
      headStyles: { fillColor: [91, 42, 134], textColor: [255, 255, 255], fontStyle: "bold" },
      alternateRowStyles: { fillColor: [247, 243, 251] },
      margin: { left: 14, right: 14 },
    });

    const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY;
    cursorY = (finalY ?? cursorY + 20) + 9;
  };

  // ─── 2. KPI Summary ───
  addTable(
    "2. KEY OPERATIONAL METRICS",
    ["Metric", "Value", "Status / Notes"],
    [
      ["Stock-out watch", run.stats.stockWatch.value, run.stats.stockWatch.note],
      ["Expiry risk (14d)", run.stats.expiryRisk.value, run.stats.expiryRisk.note],
      ["Supplier alerts", run.stats.supplierAlerts.value, run.stats.supplierAlerts.note],
      ["Batch QC pass", run.stats.batchQcPass.value, run.stats.batchQcPass.note],
      ["Branch demand", run.stats.branchDemand.value, run.stats.branchDemand.note],
    ],
  );

  // ─── 3. Active Insights & Recommended Actions ───
  addTable(
    "3. ACTIVE INSIGHTS & RECOMMENDED ACTIONS",
    ["Priority", "Category", "Headline", "Based On", "Recommended Action"],
    activeInsights.map((i) => [
      PRIORITY_LABELS[i.priority],
      CATEGORY_LABELS[i.category],
      i.headline,
      i.basedOn,
      i.ai ?? i.nextStep,
    ]),
  );

  // ─── 4. Stock-Out Watchlist ───
  if (run.facts.stockRisks.length > 0) {
    addTable(
      "4. STOCK-OUT WATCHLIST",
      ["Item", "On Hand", "Min Level", "Usage / Day", "Est. Cover", "Open PO"],
      run.facts.stockRisks.slice(0, 12).map((s) => [
        s.name,
        `${s.stock} ${s.unit}`,
        `${s.minStock} ${s.unit}`,
        `${s.usedPerDay} ${s.unit}`,
        `~${s.daysLeft}d`,
        s.nextPoNumber ? `${s.nextPoNumber} (${s.openPoQty} ${s.unit})` : "None",
      ]),
    );
  }

  // ─── 5. FEFO Expiring Lots (Next 14 Days) ───
  if (run.facts.expiringLots.length > 0) {
    addTable(
      "5. FEFO EXPIRING LOTS (NEXT 14 DAYS)",
      ["Lot Code", "Item", "Qty Left", "Days to Expiry", "Value at Risk"],
      run.facts.expiringLots.slice(0, 12).map((l) => [
        l.lotCode,
        l.itemName,
        `${l.qtyRemaining} ${l.unit}`,
        l.daysToExpiry <= 0 ? "Expired / Today" : `${l.daysToExpiry}d`,
        `PHP ${Math.round(l.valueAtRisk).toLocaleString("en-PH")}`,
      ]),
    );
  }

  // Page footers
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i += 1) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(120, 120, 130);
    doc.text(
      "Bren Raphael's Smart Inventory System | Admin AI Insights Report (Advisory Only)",
      14,
      288,
    );
    doc.text(`Page ${i} of ${pageCount}`, 196, 288, { align: "right" });
  }

  doc.save(`bren-raphaels-ai-insights-${run.days}d-${meta.stamp}.pdf`);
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
