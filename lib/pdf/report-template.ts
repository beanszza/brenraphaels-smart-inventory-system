"use client";

import type { jsPDF as JsPDFType } from "jspdf";
import type { UserOptions } from "jspdf-autotable";

export const PDF_COLORS = {
  brandPurple: [91, 42, 134] as [number, number, number],
  ink: [24, 24, 27] as [number, number, number],
  secondary: [82, 82, 91] as [number, number, number],
  muted: [113, 113, 122] as [number, number, number],
  border: [228, 228, 231] as [number, number, number],
  rowBorder: [236, 238, 240] as [number, number, number],
  headerBg: [248, 249, 250] as [number, number, number],
  summaryBg: [244, 244, 246] as [number, number, number],
  purpleTintBg: [247, 243, 251] as [number, number, number],
  white: [255, 255, 255] as [number, number, number],
  green: [21, 128, 61] as [number, number, number],
  red: [185, 28, 28] as [number, number, number],
  signatureLine: [161, 161, 170] as [number, number, number],
} as const;

export const PAGE_MARGIN_X = 14;
export const PAGE_WIDTH = 210;
export const CONTENT_WIDTH = PAGE_WIDTH - PAGE_MARGIN_X * 2; // 182mm
export const PAGE_RIGHT = PAGE_WIDTH - PAGE_MARGIN_X; // 196mm
export const PAGE_BOTTOM_SAFE = 272;
export const FOOTER_Y = 287;

export const COMPANY_INFO = {
  brandName: "Bren Raphael's",
  legalName: "Bren Raphael's Ube Jam & Halaya",
  systemName: "INVENTORY MANAGEMENT SYSTEM",
  address: "Block 14 Lot 1A, Marigman St., San Roque, Antipolo, 1870 Rizal",
  contact: "(02) 8650-1234 | info@brenraphaels.com",
} as const;

export interface ReportHeaderOptions {
  title: string;
  subtitle?: string;
  context?: string;
  systemSubtitle?: string;
  generatedAt?: Date | string;
}

export interface ReportMetaItem {
  label: string;
  value: string;
  subValue?: string;
}

export interface ReportKpiCard {
  label: string;
  value: string;
  note?: string;
  tone?: "default" | "positive" | "negative";
}

export interface ReportSignature {
  label: string;
  name?: string;
  subLabel?: string;
}

export interface ReportTableOptions {
  head: string[];
  body: (string | number | null | undefined)[][];
  emptyMessage?: string;
  columnStyles?: UserOptions["columnStyles"];
  fontSize?: number;
  cellPadding?: number;
}

/**
 * Normalizes Unicode characters that jsPDF's built-in Helvetica (WinAnsi) cannot render cleanly.
 */
export function sanitizePdfText(value: unknown): string {
  if (value === null || value === undefined) return "-";
  return String(value)
    .replaceAll("\u20B1", "PHP ")
    .replaceAll("\u2014", "-")
    .replaceAll("\u2013", "-")
    .replaceAll("\u2022", "\u00B7")
    .replaceAll("\u2018", "'")
    .replaceAll("\u2019", "'")
    .replaceAll("\u201C", '"')
    .replaceAll("\u201D", '"');
}

export function formatReportDate(raw?: Date | string | null): string {
  if (!raw) return "-";
  const d = raw instanceof Date ? raw : new Date(raw);
  if (Number.isNaN(d.getTime())) return sanitizePdfText(raw);
  return d.toLocaleDateString("en-US", {
    timeZone: "Asia/Manila",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function formatReportDateTime(raw?: Date | string | null): string {
  if (!raw) return "-";
  const d = raw instanceof Date ? raw : new Date(raw);
  if (Number.isNaN(d.getTime())) return sanitizePdfText(raw);
  const datePart = d.toLocaleDateString("en-US", {
    timeZone: "Asia/Manila",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const timePart = d.toLocaleTimeString("en-US", {
    timeZone: "Asia/Manila",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  return `${datePart}, ${timePart}`;
}

export function formatReportMoney(amount: number | string | null | undefined): string {
  const n = Number(amount || 0);
  return `PHP ${n.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

let cachedLogoDataUrl: string | null | undefined;

async function loadBrandLogoDataUrl(): Promise<string | null> {
  if (cachedLogoDataUrl !== undefined) return cachedLogoDataUrl;
  if (typeof window === "undefined" || typeof fetch !== "function") {
    cachedLogoDataUrl = null;
    return null;
  }
  try {
    const res = await fetch("/images/brand/logo-tile.png");
    if (!res.ok) {
      cachedLogoDataUrl = null;
      return null;
    }
    const blob = await res.blob();
    const dataUrl = await new Promise<string | null>((resolve) => {
      if (typeof FileReader === "undefined") {
        resolve(null);
        return;
      }
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === "string" ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
    cachedLogoDataUrl = dataUrl;
    return dataUrl;
  } catch {
    cachedLogoDataUrl = null;
    return null;
  }
}

type AutoTableFn = (doc: JsPDFType, options: UserOptions) => void;

export interface BrenRaphaelsReport {
  doc: JsPDFType;
  autoTable: AutoTableFn;
  y: number;
  generatedAt: Date;
  title: string;
  ensureSpace: (neededHeight: number) => void;
  addMetaStrip: (items: ReportMetaItem[], maxColumns?: number) => void;
  addKpiCards: (cards: ReportKpiCard[]) => void;
  addSectionHeading: (title: string, subtitle?: string) => void;
  addTable: (options: ReportTableOptions) => void;
  addKeyValueTable: (rows: [string, string, string, string][]) => void;
  addCalloutBox: (text: string, label?: string) => void;
  addTotalBar: (label: string, value: string) => void;
  addReportNotes: (customNotes?: string[]) => void;
  addSignatures: (signatures: ReportSignature[]) => void;
  finalizeAndSave: (filename: string) => void;
}

/**
 * Creates a standardized A4 portrait PDF report aligned with the Bren Raphael's
 * cross-system report format (logo lockup, brand purple divider, metadata strip,
 * clean rounded tables, system-generated notes with dates, signatures, and page footers).
 */
export async function createBrenRaphaelsReport(
  options: ReportHeaderOptions,
): Promise<BrenRaphaelsReport> {
  const [jspdfModule, autoTableModule, logoDataUrl] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
    loadBrandLogoDataUrl(),
  ]);

  const jsPDFCtor =
    jspdfModule.jsPDF ||
    (jspdfModule as unknown as { default: typeof jspdfModule.jsPDF }).default;
  const autoTable = (
    (autoTableModule as unknown as { default?: AutoTableFn }).default ||
    (autoTableModule as unknown as AutoTableFn)
  ) as AutoTableFn;

  const doc = new jsPDFCtor({ format: "a4", orientation: "portrait", unit: "mm" });
  const generatedAt =
    options.generatedAt instanceof Date
      ? options.generatedAt
      : options.generatedAt
        ? new Date(options.generatedAt)
        : new Date();
  const safeGeneratedAt = Number.isNaN(generatedAt.getTime()) ? new Date() : generatedAt;

  // ─── Top Header Block ───
  const headerTopY = 12;
  const logoSize = 12.5;

  // Rounded logo tile
  doc.setFillColor(...PDF_COLORS.white);
  doc.setDrawColor(...PDF_COLORS.border);
  doc.setLineWidth(0.3);
  doc.roundedRect(PAGE_MARGIN_X, headerTopY, logoSize, logoSize, 2.2, 2.2, "FD");

  if (logoDataUrl) {
    try {
      doc.addImage(logoDataUrl, "PNG", PAGE_MARGIN_X + 1, headerTopY + 1, logoSize - 2, logoSize - 2);
    } catch {
      drawMonogramFallback(doc, PAGE_MARGIN_X, headerTopY, logoSize);
    }
  } else {
    drawMonogramFallback(doc, PAGE_MARGIN_X, headerTopY, logoSize);
  }

  // Brand lockup text beside logo
  const brandX = PAGE_MARGIN_X + logoSize + 3.5;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14.5);
  doc.setTextColor(...PDF_COLORS.ink);
  doc.text(COMPANY_INFO.brandName, brandX, headerTopY + 5.6);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.8);
  doc.setTextColor(...PDF_COLORS.muted);
  doc.text(
    sanitizePdfText((options.systemSubtitle || COMPANY_INFO.systemName).toUpperCase()),
    brandX,
    headerTopY + 10.2,
  );

  // Right-aligned report title, subtitle, and context
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.setTextColor(...PDF_COLORS.ink);
  doc.text(sanitizePdfText(options.title), PAGE_RIGHT, headerTopY + 4.2, { align: "right" });

  if (options.subtitle) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.2);
    doc.setTextColor(...PDF_COLORS.secondary);
    doc.text(sanitizePdfText(options.subtitle), PAGE_RIGHT, headerTopY + 8.6, { align: "right" });
  }

  if (options.context) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.6);
    doc.setTextColor(...PDF_COLORS.muted);
    doc.text(sanitizePdfText(options.context), PAGE_RIGHT, headerTopY + 12.4, { align: "right" });
  }

  // Brand purple full-width divider bar
  const dividerY = headerTopY + logoSize + 4;
  doc.setDrawColor(...PDF_COLORS.brandPurple);
  doc.setLineWidth(0.85);
  doc.line(PAGE_MARGIN_X, dividerY, PAGE_RIGHT, dividerY);

  const state: BrenRaphaelsReport = {
    doc,
    autoTable,
    y: dividerY + 5,
    generatedAt: safeGeneratedAt,
    title: options.title,

    ensureSpace(neededHeight: number) {
      if (state.y + neededHeight > PAGE_BOTTOM_SAFE) {
        doc.addPage();
        state.y = 18;
      }
    },

    addMetaStrip(items: ReportMetaItem[], maxColumns = 4) {
      if (!items.length) return;
      const cols = Math.min(Math.max(1, maxColumns), items.length);
      const rows: ReportMetaItem[][] = [];
      for (let i = 0; i < items.length; i += cols) {
        rows.push(items.slice(i, i + cols));
      }

      const padX = 4;
      const padY = 3.5;
      const colGap = 4;
      const colWidth = (CONTENT_WIDTH - padX * 2 - colGap * (cols - 1)) / cols;

      // Pre-measure total height
      const rowHeights = rows.map((row) => {
        let maxH = 9.5;
        for (const item of row) {
          doc.setFont("helvetica", "bold");
          doc.setFontSize(8.4);
          const valLines = doc.splitTextToSize(sanitizePdfText(item.value || "-"), colWidth) as string[];
          let h = 4 + valLines.length * 3.8;
          if (item.subValue) {
            doc.setFont("helvetica", "normal");
            doc.setFontSize(7.2);
            const subLines = doc.splitTextToSize(sanitizePdfText(item.subValue), colWidth) as string[];
            h += subLines.length * 3.2 + 0.6;
          }
          if (h > maxH) maxH = h;
        }
        return maxH;
      });

      const rowSpacing = 3;
      const totalHeight =
        padY * 2 +
        rowHeights.reduce((sum, h) => sum + h, 0) +
        Math.max(0, rows.length - 1) * rowSpacing;

      state.ensureSpace(totalHeight + 4);

      // Outer rounded card
      doc.setFillColor(...PDF_COLORS.white);
      doc.setDrawColor(...PDF_COLORS.border);
      doc.setLineWidth(0.3);
      doc.roundedRect(PAGE_MARGIN_X, state.y, CONTENT_WIDTH, totalHeight, 2.2, 2.2, "FD");

      let rowY = state.y + padY;
      rows.forEach((row, rIdx) => {
        if (rIdx > 0) {
          doc.setDrawColor(...PDF_COLORS.rowBorder);
          doc.setLineWidth(0.2);
          doc.line(PAGE_MARGIN_X + padX, rowY - rowSpacing / 2, PAGE_RIGHT - padX, rowY - rowSpacing / 2);
        }

        row.forEach((item, cIdx) => {
          const x = PAGE_MARGIN_X + padX + cIdx * (colWidth + colGap);
          doc.setFont("helvetica", "bold");
          doc.setFontSize(6.6);
          doc.setTextColor(...PDF_COLORS.muted);
          doc.text(sanitizePdfText(item.label).toUpperCase(), x, rowY + 2.4);

          doc.setFont("helvetica", "bold");
          doc.setFontSize(8.4);
          doc.setTextColor(...PDF_COLORS.ink);
          const valLines = doc.splitTextToSize(sanitizePdfText(item.value || "-"), colWidth) as string[];
          doc.text(valLines, x, rowY + 6.4);

          if (item.subValue) {
            doc.setFont("helvetica", "normal");
            doc.setFontSize(7.2);
            doc.setTextColor(...PDF_COLORS.secondary);
            const subLines = doc.splitTextToSize(sanitizePdfText(item.subValue), colWidth) as string[];
            doc.text(subLines, x, rowY + 6.4 + valLines.length * 3.8 + 0.4);
          }
        });

        rowY += rowHeights[rIdx] + rowSpacing;
      });

      state.y += totalHeight + 5;
    },

    addKpiCards(cards: ReportKpiCard[]) {
      if (!cards.length) return;
      const cols = Math.min(4, cards.length);
      const gap = 3;
      const cardWidth = (CONTENT_WIDTH - gap * (cols - 1)) / cols;
      const cardHeight = 22;

      for (let i = 0; i < cards.length; i += cols) {
        const slice = cards.slice(i, i + cols);
        state.ensureSpace(cardHeight + 4);

        slice.forEach((card, idx) => {
          const x = PAGE_MARGIN_X + idx * (cardWidth + gap);
          doc.setFillColor(...PDF_COLORS.white);
          doc.setDrawColor(...PDF_COLORS.border);
          doc.setLineWidth(0.3);
          doc.roundedRect(x, state.y, cardWidth, cardHeight, 2.2, 2.2, "FD");

          doc.setFont("helvetica", "bold");
          doc.setFontSize(6.6);
          doc.setTextColor(...PDF_COLORS.muted);
          const labelLines = doc.splitTextToSize(sanitizePdfText(card.label).toUpperCase(), cardWidth - 6) as string[];
          doc.text(labelLines.slice(0, 2), x + 3.2, state.y + 4.8);

          const valY = labelLines.length > 1 ? state.y + 12.2 : state.y + 11;
          doc.setFont("helvetica", "bold");
          doc.setFontSize(12);
          doc.setTextColor(...PDF_COLORS.ink);
          doc.text(sanitizePdfText(card.value), x + 3.2, valY);

          if (card.note) {
            doc.setFont("helvetica", "normal");
            doc.setFontSize(6.8);
            const toneColor =
              card.tone === "positive"
                ? PDF_COLORS.green
                : card.tone === "negative"
                  ? PDF_COLORS.red
                  : PDF_COLORS.muted;
            doc.setTextColor(...toneColor);
            const noteLines = doc.splitTextToSize(sanitizePdfText(card.note), cardWidth - 6) as string[];
            doc.text(noteLines.slice(0, 2), x + 3.2, valY + 4.4);
          }
        });

        state.y += cardHeight + 4.5;
      }
    },

    addSectionHeading(title: string, subtitle?: string) {
      state.ensureSpace(subtitle ? 18 : 14);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10.2);
      doc.setTextColor(...PDF_COLORS.ink);
      doc.text(sanitizePdfText(title), PAGE_MARGIN_X, state.y);
      state.y += 3.8;

      if (subtitle) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7.6);
        doc.setTextColor(...PDF_COLORS.muted);
        doc.text(sanitizePdfText(subtitle), PAGE_MARGIN_X, state.y);
        state.y += 3.2;
      } else {
        state.y += 0.6;
      }
    },

    addTable(tableOpts: ReportTableOptions) {
      const sanitizedHead = tableOpts.head.map((h) => sanitizePdfText(h).toUpperCase());
      const sanitizedBody = tableOpts.body.length
        ? tableOpts.body.map((row) => row.map((cell) => sanitizePdfText(cell)))
        : [
            [
              sanitizePdfText(tableOpts.emptyMessage || "No records available."),
              ...Array(Math.max(0, sanitizedHead.length - 1)).fill(""),
            ],
          ];

      state.ensureSpace(18);

      autoTable(doc, {
        startY: state.y,
        head: [sanitizedHead],
        body: sanitizedBody,
        theme: "plain",
        styles: {
          font: "helvetica",
          fontSize: tableOpts.fontSize ?? 8,
          cellPadding: tableOpts.cellPadding ?? 2.8,
          textColor: PDF_COLORS.ink,
          lineColor: PDF_COLORS.rowBorder,
          lineWidth: { bottom: 0.2, top: 0, left: 0, right: 0 },
          overflow: "linebreak",
          valign: "middle",
        },
        headStyles: {
          fillColor: PDF_COLORS.headerBg,
          textColor: PDF_COLORS.muted,
          fontStyle: "bold",
          fontSize: Math.max(6.8, (tableOpts.fontSize ?? 8) - 0.8),
          lineColor: PDF_COLORS.border,
          lineWidth: { top: 0.3, bottom: 0.35, left: 0, right: 0 },
        },
        columnStyles: tableOpts.columnStyles,
        margin: { left: PAGE_MARGIN_X, right: PAGE_MARGIN_X, bottom: 20 },
        didDrawCell: (data) => {
          // Draw crisp outer left & right table borders to match the rounded card table style
          const isFirstCol = data.column.index === 0;
          const isLastCol = data.column.index === sanitizedHead.length - 1;
          const isLastRow =
            data.section === "body" && data.row.index === sanitizedBody.length - 1;

          doc.setDrawColor(...PDF_COLORS.border);
          doc.setLineWidth(0.28);
          if (isFirstCol) {
            doc.line(data.cell.x, data.cell.y, data.cell.x, data.cell.y + data.cell.height);
          }
          if (isLastCol) {
            const rightX = data.cell.x + data.cell.width;
            doc.line(rightX, data.cell.y, rightX, data.cell.y + data.cell.height);
          }
          if (isLastRow) {
            const bottomY = data.cell.y + data.cell.height;
            doc.line(data.cell.x, bottomY, data.cell.x + data.cell.width, bottomY);
          }
        },
      });

      const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY;
      state.y = (finalY ?? state.y + 18) + 6;
    },

    addKeyValueTable(rows: [string, string, string, string][]) {
      if (!rows.length) return;
      state.ensureSpace(16);

      autoTable(doc, {
        startY: state.y,
        body: rows.map((r) => r.map((c) => sanitizePdfText(c))),
        theme: "grid",
        styles: {
          font: "helvetica",
          fontSize: 8,
          cellPadding: 2.6,
          textColor: PDF_COLORS.ink,
          lineColor: PDF_COLORS.border,
          lineWidth: 0.25,
          overflow: "linebreak",
        },
        columnStyles: {
          0: { fontStyle: "bold", fillColor: PDF_COLORS.headerBg, textColor: PDF_COLORS.secondary, cellWidth: 36 },
          1: { cellWidth: 55 },
          2: { fontStyle: "bold", fillColor: PDF_COLORS.headerBg, textColor: PDF_COLORS.secondary, cellWidth: 36 },
          3: { cellWidth: 55 },
        },
        margin: { left: PAGE_MARGIN_X, right: PAGE_MARGIN_X, bottom: 20 },
      });

      const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY;
      state.y = (finalY ?? state.y + 16) + 6;
    },

    addCalloutBox(text: string, label?: string) {
      const cleanText = sanitizePdfText(text).trim();
      if (!cleanText) return;

      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.2);
      const lines = doc.splitTextToSize(cleanText, CONTENT_WIDTH - 8) as string[];
      const boxHeight = (label ? 6.5 : 3.5) + lines.length * 4 + 3.5;

      state.ensureSpace(boxHeight + 4);

      doc.setFillColor(...PDF_COLORS.headerBg);
      doc.setDrawColor(...PDF_COLORS.border);
      doc.setLineWidth(0.3);
      doc.roundedRect(PAGE_MARGIN_X, state.y, CONTENT_WIDTH, boxHeight, 2, 2, "FD");

      let textY = state.y + 4.5;
      if (label) {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(6.8);
        doc.setTextColor(...PDF_COLORS.muted);
        doc.text(sanitizePdfText(label).toUpperCase(), PAGE_MARGIN_X + 4, textY);
        textY += 4.2;
      }

      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.2);
      doc.setTextColor(...PDF_COLORS.ink);
      doc.text(lines, PAGE_MARGIN_X + 4, textY);

      state.y += boxHeight + 5;
    },

    addTotalBar(label: string, value: string) {
      const barHeight = 9.5;
      state.ensureSpace(barHeight + 4);

      doc.setFillColor(...PDF_COLORS.summaryBg);
      doc.setDrawColor(...PDF_COLORS.border);
      doc.setLineWidth(0.35);
      doc.roundedRect(PAGE_MARGIN_X, state.y, CONTENT_WIDTH, barHeight, 1.8, 1.8, "FD");

      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.setTextColor(...PDF_COLORS.ink);
      doc.text(sanitizePdfText(label), PAGE_MARGIN_X + 4, state.y + 6.1);

      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.setTextColor(...PDF_COLORS.brandPurple);
      doc.text(sanitizePdfText(value), PAGE_RIGHT - 4, state.y + 6.1, { align: "right" });

      state.y += barHeight + 6;
    },

    addReportNotes(customNotes: string[] = []) {
      const generatedStamp = formatReportDateTime(safeGeneratedAt);
      const notes = [
        ...customNotes.filter((n) => Boolean(n && n.trim())),
        `This is a system-generated report produced by ${COMPANY_INFO.brandName} Inventory Management System on ${generatedStamp} (Asia/Manila).`,
        `All figures and records reflect system data as of ${formatReportDate(safeGeneratedAt)}. For internal use only.`,
      ];

      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.6);
      const measured = notes.map((note, idx) =>
        doc.splitTextToSize(`${idx + 1}. ${sanitizePdfText(note)}`, CONTENT_WIDTH - 4) as string[],
      );
      const totalHeight =
        8 + measured.reduce((sum, lines) => sum + lines.length * 3.5 + 1.4, 0);

      state.ensureSpace(totalHeight + 4);

      doc.setDrawColor(...PDF_COLORS.border);
      doc.setLineWidth(0.3);
      doc.line(PAGE_MARGIN_X, state.y, PAGE_RIGHT, state.y);
      state.y += 5;

      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.2);
      doc.setTextColor(...PDF_COLORS.ink);
      doc.text("Notes", PAGE_MARGIN_X, state.y);
      state.y += 4.2;

      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.6);
      doc.setTextColor(...PDF_COLORS.secondary);
      for (const lines of measured) {
        if (state.y + lines.length * 3.5 > PAGE_BOTTOM_SAFE) {
          doc.addPage();
          state.y = 18;
        }
        doc.text(lines, PAGE_MARGIN_X + 1.5, state.y);
        state.y += lines.length * 3.5 + 1.4;
      }

      state.y += 4;
    },

    addSignatures(signatures: ReportSignature[]) {
      if (!signatures.length) return;
      const count = signatures.length;
      const gap = 10;
      const colWidth = (CONTENT_WIDTH - gap * (count - 1)) / count;

      state.ensureSpace(24);
      state.y += 5;

      const nameY = state.y + 4;
      const lineY = state.y + 6.5;
      const labelY = lineY + 4;
      const subY = labelY + 3.6;

      signatures.forEach((sig, idx) => {
        const x = PAGE_MARGIN_X + idx * (colWidth + gap);

        if (sig.name) {
          doc.setFont("helvetica", "bold");
          doc.setFontSize(8.8);
          doc.setTextColor(...PDF_COLORS.ink);
          const nameLines = doc.splitTextToSize(sanitizePdfText(sig.name), colWidth) as string[];
          doc.text(nameLines[0] || "", x, nameY);
        }

        doc.setDrawColor(...PDF_COLORS.signatureLine);
        doc.setLineWidth(0.35);
        doc.line(x, lineY, x + colWidth, lineY);

        doc.setFont("helvetica", "normal");
        doc.setFontSize(7.6);
        doc.setTextColor(...PDF_COLORS.muted);
        doc.text(sanitizePdfText(sig.label), x, labelY);

        if (sig.subLabel) {
          doc.setFontSize(7.2);
          doc.setTextColor(...PDF_COLORS.muted);
          doc.text(sanitizePdfText(sig.subLabel), x, subY);
        }
      });

      state.y = subY + 5;
    },

    finalizeAndSave(filename: string) {
      const pageCount =
        typeof doc.getNumberOfPages === "function"
          ? doc.getNumberOfPages()
          : (doc as unknown as { internal?: { getNumberOfPages?: () => number } }).internal?.getNumberOfPages?.() ?? 1;
      const dateShort = formatReportDate(safeGeneratedAt);
      const footerLeft = sanitizePdfText(
        `${COMPANY_INFO.brandName} \u00B7 ${options.title} \u00B7 System-generated (${dateShort}) \u00B7 For internal use`,
      );

      for (let i = 1; i <= pageCount; i += 1) {
        doc.setPage(i);
        doc.setDrawColor(...PDF_COLORS.rowBorder);
        doc.setLineWidth(0.25);
        doc.line(PAGE_MARGIN_X, FOOTER_Y - 4, PAGE_RIGHT, FOOTER_Y - 4);

        doc.setFont("helvetica", "normal");
        doc.setFontSize(7.4);
        doc.setTextColor(...PDF_COLORS.muted);
        doc.text(footerLeft, PAGE_MARGIN_X, FOOTER_Y);
        doc.text(`Page ${i} of ${pageCount}`, PAGE_RIGHT, FOOTER_Y, { align: "right" });
      }

      doc.save(filename);
    },
  };

  return state;
}

function drawMonogramFallback(doc: JsPDFType, x: number, y: number, size: number) {
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(...PDF_COLORS.brandPurple);
  doc.text("BR", x + size / 2, y + size / 2 + 1.2, { align: "center" });
}
