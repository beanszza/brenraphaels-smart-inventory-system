"use client";

import { FilterCard, FilterRow } from "@/components/shared/StatusTabs";
import { ProductionSkeleton } from "./ProductionSkeleton";
import { listProductionLossReports } from "@/app/actions/production/loss-reports";
import { actionResponse } from "@/lib/resources/action-response";

import React, { useState, useEffect } from "react";
import { AlertOctagon, Download, Eye, RefreshCw, MoreHorizontal } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { SearchInput } from "@/components/shared/SearchInput";
import type { LossReport } from "./types";
import { toast } from "sonner";
import ProductionLossDetailView from "./ProductionLossDetailView";
import { downloadProductionLossPdf } from "./downloadProductionLossPdf";

function formatDateAndTime(raw?: string | null): { date: string; time: string } {
  if (!raw) return { date: "—", time: "" };
  const d = new Date(raw);
  if (isNaN(d.getTime())) return { date: raw, time: "" };
  return {
    date: d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }),
    time: d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true }),
  };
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

export default function LossTab({
  initialRows,
  onViewOpenChange,
}: {
  initialRows: LossReport[];
  onViewOpenChange?: (open: boolean) => void;
}) {
  const [lossReports, setLossReports] = useState<LossReport[]>(() =>
    Array.isArray(initialRows) ? initialRows : []
  );
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedReport, setSelectedReport] = useState<LossReport | null>(null);

  useEffect(() => {
    onViewOpenChange?.(Boolean(selectedReport));
    return () => onViewOpenChange?.(false);
  }, [selectedReport, onViewOpenChange]);

  const fetchLossReports = async () => {
    try {
      setLoading(true);
      const res = await actionResponse(listProductionLossReports());
      const rows = Array.isArray(res.data)
        ? res.data
        : Array.isArray(res.data?.data)
          ? res.data.data
          : [];
      setLossReports(rows);
    } catch (err: unknown) {
      const msg =
        err && typeof err === "object" && "response" in err
          ? (err as { response?: { data?: { message?: string } } }).response?.data?.message
          : err instanceof Error
            ? err.message
            : undefined;
      toast.error(msg || "Failed to load production loss reports");
    } finally {
      setLoading(false);
    }
  };

  if (selectedReport) {
    return (
      <ProductionLossDetailView
        report={selectedReport}
        onClose={() => setSelectedReport(null)}
      />
    );
  }

  const totalLossReports = lossReports.length;
  const totalUnitsLost = lossReports.reduce(
    (sum, r) => sum + Number(r.lostQuantity ?? r.targetYield ?? 0),
    0
  );
  const affectedBatchCount = new Set(
    lossReports.map((r) => r.batchNumber || String(r.batchId)).filter(Boolean)
  ).size;

  const filteredReports = lossReports.filter((r) => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return true;
    return (
      r.lossId?.toLowerCase().includes(q) ||
      r.batchNumber?.toLowerCase().includes(q) ||
      r.fgLotCode?.toLowerCase().includes(q) ||
      r.productName?.toLowerCase().includes(q) ||
      r.sourceType?.toLowerCase().includes(q) ||
      r.failureStage?.toLowerCase().includes(q) ||
      r.rejectionReason?.toLowerCase().includes(q)
    );
  });

  const handleQuickDownload = async (report: LossReport) => {
    try {
      await downloadProductionLossPdf(report);
    } catch (err) {
      console.error("Failed to download production loss PDF:", err);
      toast.error("Unable to generate production loss PDF.");
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="type-page-title text-text-primary">Production Loss Reports</h2>
          <p className="type-body text-text-muted mt-0.5">
            Automatic loss tracking for rejected batches, packaging shortfalls, and QA rejections.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={fetchLossReports}
          disabled={loading}
          className="flex items-center gap-1.5 h-9 rounded-control border border-divider bg-surface hover:bg-surface-hover font-semibold type-caption text-text-primary cursor-pointer shadow-xs"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      {/* 3 KPI Summary Cards (No Pricing) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Card 1 */}
        <div className="rounded-card border border-divider bg-surface p-5 sm:p-6 shadow-card flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="type-overline tracking-wider text-text-muted uppercase">
              Total Loss Reports
            </span>
            <svg className="w-20 h-6 text-text-primary" viewBox="0 0 80 24" fill="none">
              <path
                d="M 2 8 C 14 10, 24 18, 38 14 C 52 10, 62 20, 76 18"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="76" cy="18" r="2.5" fill="currentColor" />
            </svg>
          </div>
          <div className="mt-4">
            <div className="type-kpi font-semibold tracking-tight text-text-primary tabular-nums">
              {totalLossReports}
            </div>
            <p className="type-caption text-text-muted mt-1">
              Kitchen rejections, packaging shortfalls &amp; QA rejections
            </p>
          </div>
        </div>

        {/* Card 2 */}
        <div className="rounded-card border border-divider bg-surface p-5 sm:p-6 shadow-card flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="type-overline tracking-wider text-text-muted uppercase">
              Total Units Forfeited
            </span>
            <svg className="w-20 h-6 text-text-primary" viewBox="0 0 80 24" fill="none">
              <path
                d="M 2 16 C 16 12, 30 18, 44 8 C 58 16, 68 6, 76 10"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="76" cy="10" r="2.5" fill="currentColor" />
            </svg>
          </div>
          <div className="mt-4">
            <div className="type-kpi font-semibold tracking-tight text-text-primary tabular-nums">
              {totalUnitsLost.toLocaleString()}
            </div>
            <p className="type-caption text-text-muted mt-1">
              Total unfulfilled or rejected finished units
            </p>
          </div>
        </div>

        {/* Card 3 */}
        <div className="rounded-card border border-divider bg-surface p-5 sm:p-6 shadow-card flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="type-overline tracking-wider text-text-muted uppercase">
              Affected Batches
            </span>
            <svg className="w-20 h-6 text-text-muted/70" viewBox="0 0 80 24" fill="none">
              <path
                d="M 2 6 C 14 8, 26 18, 40 12 C 54 18, 64 20, 76 22"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="76" cy="22" r="2.5" fill="currentColor" />
            </svg>
          </div>
          <div className="mt-4">
            <div className="type-kpi font-semibold tracking-tight text-text-primary tabular-nums">
              {affectedBatchCount}
            </div>
            <p className="type-caption text-text-muted mt-1">
              Production batches with recorded loss events
            </p>
          </div>
        </div>
      </div>

      {/* Search row */}
      <FilterCard>
        <FilterRow>
          <SearchInput
            placeholder="Search loss ID, batch, lot, product, or stage..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          <span className="ml-auto type-caption text-ink-muted hidden sm:inline">
            Showing {filteredReports.length} records
          </span>
        </FilterRow>
      </FilterCard>

      {/* Padded Table Card */}
      <div className="rounded-card border border-border bg-surface p-5">
        {loading ? (
          <ProductionSkeleton />
        ) : filteredReports.length === 0 ? (
          <div className="py-12 text-center text-ink-muted type-body">
            {searchQuery
              ? `No loss reports found matching "${searchQuery}".`
              : "No production losses recorded. All active batches met targets and passed inspections."}
          </div>
        ) : (
          <div className="overflow-x-auto custom-scrollbar">
            <table className="w-full min-w-[820px] text-left border-collapse">
              <thead>
                <tr className="border-b border-divider">
                  <th className="sticky left-0 z-20 bg-surface pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap min-w-[140px]">
                    Loss Report No.
                  </th>
                  <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">
                    Batch / Lot
                  </th>
                  <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">
                    Product
                  </th>
                  <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">
                    Loss Source
                  </th>
                  <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-right whitespace-nowrap">
                    Qty Lost
                  </th>
                  <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">
                    Date &amp; Time
                  </th>
                  <th className="w-16 pb-2.5 pt-1 pl-4 type-table-header text-ink-muted text-right whitespace-nowrap">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-divider">
                {filteredReports.map((report) => {
                  const dt = formatDateAndTime(report.loggedAt || report.date);
                  const sourceLabel = report.sourceType || report.failureStage || "Production Loss";
                  const uom = report.yieldUom || "PCS";
                  return (
                    <tr
                      key={report.lossId}
                      onClick={() => setSelectedReport(report)}
                      className="group hover:bg-page transition-colors cursor-pointer"
                    >
                      <td className="sticky left-0 z-10 bg-surface group-hover:bg-page transition-colors py-3 pr-4 type-body font-medium text-primary whitespace-nowrap tabular-nums min-w-[140px]">
                        {report.lossId}
                      </td>
                      <td className="py-3 pr-4 type-body whitespace-nowrap">
                        <div className="text-ink tabular-nums">{report.batchNumber || "—"}</div>
                        {report.fgLotCode && (
                          <div className="type-caption text-ink-muted tabular-nums">
                            Lot: {report.fgLotCode}
                          </div>
                        )}
                      </td>
                      <td className="py-3 pr-4 type-body whitespace-nowrap">
                        <div className="text-ink font-medium">{report.productName}</div>
                        {report.variant && report.variant !== "Standard" && (
                          <div className="type-caption text-ink-muted">{report.variant}</div>
                        )}
                      </td>
                      <td className="py-3 pr-4 type-body whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 rounded-pill px-2.5 py-0.5 type-badge ${getSourceBadgeClasses(
                            report.sourceType
                          )}`}
                        >
                          <AlertOctagon size={12} /> {sourceLabel}
                        </span>
                      </td>
                      <td className="py-3 pr-4 type-body font-semibold text-destructive text-right whitespace-nowrap tabular-nums">
                        {Number(report.lostQuantity ?? report.targetYield ?? 0).toLocaleString()} {uom}
                      </td>
                      <td className="py-3 pr-4 type-body whitespace-nowrap">
                        <div className="text-ink">{dt.date}</div>
                        {dt.time && (
                          <div className="type-caption text-ink-muted tabular-nums">{dt.time}</div>
                        )}
                      </td>
                      <td
                        className="w-16 py-3 pl-4 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              type="button"
                              className="p-1.5 rounded-control text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer focus:outline-none"
                              title="Actions"
                              aria-label="Actions"
                            >
                              <MoreHorizontal size={18} />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-48">
                            <DropdownMenuItem
                              onClick={() => setSelectedReport(report)}
                              className="cursor-pointer type-body-secondary"
                            >
                              <Eye size={14} className="shrink-0" />
                              <span>View Details</span>
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => handleQuickDownload(report)}
                              className="cursor-pointer type-body-secondary"
                            >
                              <Download size={14} className="shrink-0" />
                              <span>Download PDF</span>
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
