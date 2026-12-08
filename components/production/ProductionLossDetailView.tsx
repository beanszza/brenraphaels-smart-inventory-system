"use client";

import React, { useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import type { LossReport } from "./types";
import { downloadProductionLossPdf } from "./downloadProductionLossPdf";

interface ProductionLossDetailViewProps {
  report: LossReport;
  onClose: () => void;
}

function formatDisplayDate(raw?: string | null): string {
  if (!raw) return "—";
  const d = new Date(raw);
  if (isNaN(d.getTime())) return raw;
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatDisplayTime(raw?: string | null): string {
  if (!raw) return "—";
  const d = new Date(raw);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

function formatDisplayDateTime(raw?: string | null): string {
  if (!raw) return "—";
  const d = new Date(raw);
  if (isNaN(d.getTime())) return raw;
  return `${formatDisplayDate(raw)} · ${formatDisplayTime(raw)}`;
}

function getSourceBadgeClasses(sourceType?: string): string {
  if (sourceType === "Packaging Shortfall") {
    return "bg-status-amber-bg text-status-amber-fg";
  }
  if (sourceType === "Partial QA Rejection") {
    return "bg-status-purple-bg text-status-purple-fg";
  }
  return "bg-status-red-bg text-status-red-fg";
}

/**
 * Full-page Production Loss Report detail view inspired by View GRN / Create GRN.
 * Displays batch, lot, timestamps (date & time), quantities, and ingredients used — without pricing.
 */
export default function ProductionLossDetailView({
  report,
  onClose,
}: ProductionLossDetailViewProps) {
  const [exporting, setExporting] = useState(false);

  const sourceLabel = report.sourceType || report.failureStage || "Production Loss";
  const uom = report.yieldUom || "PCS";
  const loggedAt = report.loggedAt || report.date;
  const productDisplay =
    report.variant && report.variant !== "Standard"
      ? `${report.productName} (${report.variant})`
      : report.productName || "—";
  const items = report.items || [];

  const handleExport = async () => {
    try {
      setExporting(true);
      await downloadProductionLossPdf(report);
    } catch (err) {
      console.error("Failed to export production loss PDF:", err);
      toast.error("Unable to generate production loss PDF.");
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-6 pb-12 animate-page-in">
      {/* Page Title, Source Badge & Top-Right Actions (Matching View GRN) */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="type-page-title text-ink tabular-nums">{report.lossId}</h1>
            <span
              className={`inline-flex items-center rounded-pill px-2.5 py-0.5 type-badge ${getSourceBadgeClasses(
                report.sourceType
              )}`}
            >
              {sourceLabel}
            </span>
          </div>
          <p className="type-body text-ink-muted">
            Production loss report details
            {report.batchNumber ? ` · ${report.batchNumber}` : ""}
            {report.fgLotCode ? ` · Lot ${report.fgLotCode}` : ""}
            {report.productName ? ` · ${report.productName}` : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            onClick={handleExport}
            disabled={exporting}
            className="rounded-control border border-border bg-surface px-4 h-9 type-label-button-sm text-ink hover:bg-subtle shadow-none cursor-pointer inline-flex items-center gap-1.5"
          >
            <Download className="w-4 h-4 text-primary" />
            <span>{exporting ? "Exporting…" : "Export Loss Report"}</span>
          </Button>

          <Button
            type="button"
            onClick={onClose}
            className="rounded-control bg-primary text-on-brand px-5 h-9 type-label-button hover:bg-primary-hover shadow-none cursor-pointer"
          >
            Close
          </Button>
        </div>
      </div>

      {/* Main 2-Column Layout (Matching View GRN & Create GRN) */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_300px] 2xl:grid-cols-[minmax(0,1fr)_360px] gap-6 items-start">
        {/* Left Column */}
        <div className="min-w-0 space-y-6">
          {/* Loss Source Banner */}
          <div className="rounded-inner border border-notice-danger-border bg-notice-danger-bg px-4 py-3.5 flex items-center gap-3 text-notice-danger-text">
            <span className="w-2 h-2 rounded-pill bg-destructive shrink-0" />
            <div>
              <div className="type-body-secondary font-semibold">
                {sourceLabel} — {Number(report.lostQuantity || 0).toLocaleString()} {uom} forfeited
              </div>
              <div className="type-caption mt-0.5">
                {report.rejectionReason || "Automatically recorded from production loss event."}
              </div>
            </div>
          </div>

          {/* Card 1: Loss & Batch Details (2-column read-only text boxes matching View GRN) */}
          <div className="rounded-card border border-border bg-surface p-6 space-y-5">
            <h2 className="type-subsection text-ink">Loss &amp; batch details</h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-4 items-end">
              <div>
                <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                  Loss Report No.
                </label>
                <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary select-all tabular-nums">
                  {report.lossId}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                  Loss Source / Stage
                </label>
                <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary">
                  {sourceLabel}
                  {report.failureStage && report.failureStage !== sourceLabel
                    ? ` (${report.failureStage})`
                    : ""}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                  Batch Number
                </label>
                <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary select-all tabular-nums">
                  {report.batchNumber || "—"}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                  Finished Goods Lot
                </label>
                <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary tabular-nums">
                  {report.fgLotCode || "Not Packaged"}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                  Product &amp; Variant
                </label>
                <div
                  className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary truncate"
                  title={productDisplay}
                >
                  {productDisplay}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                  Production Request No.
                </label>
                <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary tabular-nums">
                  {report.reqNumber || "—"}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                  Logged Date
                </label>
                <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary">
                  {formatDisplayDate(loggedAt)}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                  Logged Time
                </label>
                <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary tabular-nums">
                  {formatDisplayTime(loggedAt)}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                  Recorded / Evaluated By
                </label>
                <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary truncate">
                  {report.inspector || "—"}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                  Production Date &amp; Time
                </label>
                <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary">
                  {formatDisplayDateTime(report.productionDate)}
                </div>
              </div>

              {report.packagedAt && (
                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Packaged Date &amp; Time
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary">
                    {formatDisplayDateTime(report.packagedAt)}
                  </div>
                </div>
              )}

              {report.recipeName && (
                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Recipe
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary truncate">
                    {report.recipeName}
                  </div>
                </div>
              )}

              {report.pqaNumber && (
                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    QA Inspection No.
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary tabular-nums">
                    {report.pqaNumber}
                  </div>
                </div>
              )}

              {report.inspectedAt && (
                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    QA Inspected Date &amp; Time
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary">
                    {formatDisplayDateTime(report.inspectedAt)}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Card 2: Ingredients & Materials Used (No Pricing) */}
          <div className="rounded-card border border-border bg-surface p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="type-subsection text-ink">Ingredients &amp; materials used</h2>
                <p className="mt-0.5 type-caption text-ink-muted">
                  Issued raw materials and lot numbers consumed by this production batch.
                </p>
              </div>
              <span className="type-caption font-medium text-ink-muted tabular-nums">
                {items.length} item(s) listed
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full type-table-cell text-left border-collapse">
                <thead>
                  <tr className="border-b border-divider">
                    <th className="pb-2.5 pt-1 pr-2 type-table-header text-ink-muted font-medium whitespace-nowrap">
                      Ingredient / Material
                    </th>
                    <th className="pb-2.5 pt-1 px-2 type-table-header text-ink-muted font-medium whitespace-nowrap">
                      Lot Code
                    </th>
                    <th className="pb-2.5 pt-1 px-2 text-right type-table-header text-ink-muted font-medium whitespace-nowrap">
                      Required Qty
                    </th>
                    <th className="pb-2.5 pt-1 px-2 text-right type-table-header text-ink-muted font-medium whitespace-nowrap">
                      Used Qty
                    </th>
                    <th className="pb-2.5 pt-1 pl-2 type-table-header text-ink-muted font-medium whitespace-nowrap">
                      Unit
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-divider">
                  {items.length > 0 ? (
                    items.map((item, idx) => (
                      <tr
                        key={`${item.itemName}-${item.lotNumber}-${idx}`}
                        className="hover:bg-page transition-colors"
                      >
                        <td className="py-3 pr-2 font-medium text-ink leading-snug">
                          {item.itemName || "—"}
                        </td>
                        <td className="py-3 px-2 text-ink-secondary tabular-nums whitespace-nowrap">
                          {item.lotNumber || "—"}
                        </td>
                        <td className="py-3 px-2 text-right text-ink-secondary tabular-nums whitespace-nowrap">
                          {item.requiredQuantity !== undefined
                            ? Number(item.requiredQuantity).toLocaleString()
                            : "—"}
                        </td>
                        <td className="py-3 px-2 text-right font-semibold text-ink tabular-nums whitespace-nowrap">
                          {Number(item.quantity || 0).toLocaleString()}
                        </td>
                        <td className="py-3 pl-2 text-ink-secondary whitespace-nowrap">
                          {item.uom || "—"}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td
                        colSpan={5}
                        className="py-8 text-center type-body-secondary text-ink-muted"
                      >
                        No ingredient consumption records logged for this batch.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Right Column: Loss Summary + Reason & Notes (Matching View GRN Right Rail) */}
        <div className="space-y-6 xl:sticky xl:top-5">
          <div className="rounded-card border border-border bg-surface p-6 space-y-4">
            <h2 className="type-subsection text-ink">Loss summary</h2>

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3 type-body-secondary">
                <span className="text-ink-muted">Loss Report No.</span>
                <span className="font-medium text-ink tabular-nums">{report.lossId}</span>
              </div>
              <div className="flex items-center justify-between gap-3 type-body-secondary">
                <span className="text-ink-muted">Source</span>
                <span className="font-medium text-ink text-right">{sourceLabel}</span>
              </div>
              <div className="flex items-center justify-between gap-3 type-body-secondary">
                <span className="text-ink-muted">Batch No.</span>
                <span className="font-medium text-ink tabular-nums">
                  {report.batchNumber || "—"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 type-body-secondary">
                <span className="text-ink-muted">FG Lot</span>
                <span className="font-medium text-ink tabular-nums">
                  {report.fgLotCode || "Not Packaged"}
                </span>
              </div>
              <div className="flex items-start justify-between gap-3 type-body-secondary">
                <span className="text-ink-muted shrink-0">Product</span>
                <span className="font-medium text-ink text-right break-words">
                  {productDisplay}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 type-body-secondary">
                <span className="text-ink-muted">Proposed / Target Qty</span>
                <span className="font-medium text-ink tabular-nums">
                  {Number(report.targetYield || 0).toLocaleString()} {uom}
                </span>
              </div>
              {report.actualPacked !== null && report.actualPacked !== undefined && (
                <div className="flex items-center justify-between gap-3 type-body-secondary">
                  <span className="text-ink-muted">Actual Packed Qty</span>
                  <span className="font-medium text-ink tabular-nums">
                    {Number(report.actualPacked).toLocaleString()} {uom}
                  </span>
                </div>
              )}
              {report.acceptedQty !== null && report.acceptedQty !== undefined && (
                <div className="flex items-center justify-between gap-3 type-body-secondary">
                  <span className="text-ink-muted">QA Accepted Qty</span>
                  <span className="font-medium text-ink tabular-nums">
                    {Number(report.acceptedQty).toLocaleString()} {uom}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between gap-3 type-body-secondary">
                <span className="text-ink-muted">Logged Date</span>
                <span className="font-medium text-ink">{formatDisplayDate(loggedAt)}</span>
              </div>
              <div className="flex items-center justify-between gap-3 type-body-secondary">
                <span className="text-ink-muted">Logged Time</span>
                <span className="font-medium text-ink tabular-nums">
                  {formatDisplayTime(loggedAt)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 type-body-secondary">
                <span className="text-ink-muted">Recorded By</span>
                <span className="font-medium text-ink truncate max-w-[170px]">
                  {report.inspector || "—"}
                </span>
              </div>
            </div>

            <div className="border-t border-divider pt-3.5 flex items-center justify-between gap-3">
              <span className="type-subsection text-ink">Total lost qty</span>
              <span className="type-card-title text-destructive tabular-nums">
                {Number(report.lostQuantity || 0).toLocaleString()} {uom}
              </span>
            </div>
          </div>

          {/* Right Rail Card 2: Reason & Notes */}
          <div className="rounded-card border border-border bg-surface p-6 space-y-3.5">
            <h2 className="type-subsection text-ink">Reason &amp; remarks</h2>
            <div className="space-y-3">
              <div>
                <div className="mb-1 type-caption font-medium text-ink-muted">Reason</div>
                <div className="w-full rounded-control border border-input bg-page px-3.5 py-2.5 type-body-secondary text-ink leading-relaxed">
                  {report.rejectionReason || "—"}
                </div>
              </div>
              <div>
                <div className="mb-1 type-caption font-medium text-ink-muted">Additional Notes</div>
                <div
                  className={`w-full rounded-control border border-input bg-page px-3.5 py-2.5 type-body-secondary leading-relaxed whitespace-pre-wrap ${
                    report.notes && report.notes.trim() ? "text-ink" : "text-ink-muted"
                  }`}
                >
                  {report.notes && report.notes.trim()
                    ? report.notes
                    : "No additional notes provided."}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
