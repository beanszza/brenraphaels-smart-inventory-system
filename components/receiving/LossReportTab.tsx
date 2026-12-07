"use client";
import { FilterRow, StatusTabs } from "@/components/shared/StatusTabs";
import { FilterSelect } from "@/components/shared/FilterSelect";
import { useTrackedTransition } from "@/hooks/use-loading-bar";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ReceivingSkeleton } from "./ReceivingSkeleton";

import { receiving } from "@/lib/receiving/client";

import React, { useState, useEffect, useMemo } from "react";
import { MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SearchInput } from "@/components/shared/SearchInput";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import Pagination from "@/components/Pagination";
import ActionConfirmModal from "@/components/shared/ActionConfirmModal";
import { useReceivingFullPage } from "./ReceivingFullPageContext";
import { useStaff } from "@/context/StaffContext";
import { isAdminStaff } from "@/lib/auth-roles";
import { LossReport } from "./types";
import { downloadLossReportPdf } from "./downloadInboundPdf";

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

export default function LossReportTab({ initialLossReports }: { initialLossReports: LossReport[] }) {
  const router = useRouter();
  const staff = useStaff();
  const isAdmin = isAdminStaff(staff);
  const lossReports = initialLossReports;
  const [loading, startRefresh] = useTrackedTransition();
  const [search, setSearch] = useState("");
  const [supplierFilter, setSupplierFilter] = useState("All");
  const [page, setPage] = useState(1);
  const pageSize = 10;

  const { setFullPageActive } = useReceivingFullPage();
  const [selectedReport, setSelectedReport] = useState<LossReport | null>(null);
  const [confirmAckReport, setConfirmAckReport] = useState<LossReport | null>(null);
  const [actionLoadingId, setActionLoadingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setFullPageActive(!!selectedReport);
    return () => setFullPageActive(false);
  }, [selectedReport, setFullPageActive]);

  const fetchLossReports = () => startRefresh(() => router.refresh());

  const handleAcknowledge = async (reportId: number) => {
    setActionLoadingId(reportId);
    setError(null);
    try {
      const res = await receiving.acknowledgeLoss(reportId);
      if (res.data?.success) {
        fetchLossReports();
        if (selectedReport && selectedReport.lossReportId === reportId) {
          const updatedRow = res.data.data as { AcknowledgedBy?: string; AcknowledgedAt?: string } | undefined;
          setSelectedReport({
            ...selectedReport,
            isAcknowledged: true,
            acknowledgedBy: updatedRow?.AcknowledgedBy || staff?.username || "Admin",
            acknowledgedAt: updatedRow?.AcknowledgedAt || new Date().toISOString(),
          });
        }
      } else {
        setError(res.data?.message || "Failed to acknowledge loss report.");
      }
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } }; message?: string };
      setError(e.response?.data?.message || e.message || "Failed to acknowledge loss report.");
    } finally {
      setActionLoadingId(null);
    }
  };

  // Unique Suppliers
  const uniqueSuppliers = useMemo(() => {
    const set = new Set<string>();
    lossReports.forEach((r) => {
      if (r.supplierName) set.add(r.supplierName);
    });
    return Array.from(set).sort();
  }, [lossReports]);

  // Filter
  const filtered = useMemo(() => {
    let filteredList = lossReports;

    if (supplierFilter !== "All") {
      filteredList = filteredList.filter((r) => r.supplierName === supplierFilter);
    }

    if (search.trim()) {
      const s = search.toLowerCase();
      filteredList = filteredList.filter((r) => {
        return (
          r.lossReportNumber?.toLowerCase().includes(s) ||
          r.discrepancyNumber?.toLowerCase().includes(s) ||
          r.grnNumber?.toLowerCase().includes(s) ||
          r.poNumber?.toLowerCase().includes(s) ||
          r.prNumber?.toLowerCase().includes(s) ||
          r.supplierName?.toLowerCase().includes(s) ||
          r.itemName?.toLowerCase().includes(s) ||
          r.reason?.toLowerCase().includes(s) ||
          r.authorisedBy?.toLowerCase().includes(s) ||
          r.acknowledgedBy?.toLowerCase().includes(s)
        );
      });
    }

    return filteredList;
  }, [lossReports, search, supplierFilter]);

  const totalCount = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const paginatedList = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, page, pageSize]);

  const handleSelectReport = (report: LossReport) => {
    setSelectedReport(report);
  };

  const activeReport = selectedReport
    ? lossReports.find((r) => r.lossReportId === selectedReport.lossReportId) || selectedReport
    : null;

  const confirmAckModal = (
    <ActionConfirmModal
      open={Boolean(confirmAckReport)}
      title="Acknowledge Loss Report"
      subtitle={confirmAckReport ? `Loss Report No: ${confirmAckReport.lossReportNumber}` : undefined}
      description={
        confirmAckReport
          ? `Are you sure you want to acknowledge Loss & Disposal Report ${confirmAckReport.lossReportNumber} for ${confirmAckReport.lostQuantity.toLocaleString()} ${confirmAckReport.uomName || "Units"} of ${confirmAckReport.itemName}?`
          : ""
      }
      confirmText="Confirm & Acknowledge"
      loading={Boolean(confirmAckReport && actionLoadingId === confirmAckReport.lossReportId)}
      loadingText="Acknowledging..."
      onConfirm={async () => {
        if (!confirmAckReport) return;
        await handleAcknowledge(confirmAckReport.lossReportId);
        setConfirmAckReport(null);
      }}
      onClose={() => setConfirmAckReport(null)}
    />
  );

  if (activeReport) {
    const isAck = !!activeReport.isAcknowledged;
    return (
      <div className="space-y-6 pb-12 animate-page-in">
        {/* Page Header & Top-Right Actions (matching GrnDetailsView) */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="type-page-title text-ink tabular-nums">{activeReport.lossReportNumber}</h1>
              <span className="inline-flex h-[22px] items-center rounded-pill px-2.5 py-[3px] type-badge bg-status-green-bg text-status-green-fg">
                Finalized
              </span>
            </div>
            <p className="type-body text-ink-muted">
              Loss &amp; disposal report details
              {activeReport.grnNumber ? ` · ${activeReport.grnNumber}` : ""}
              {activeReport.supplierName ? ` · ${activeReport.supplierName}` : ""}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => void downloadLossReportPdf(activeReport)}
              disabled={actionLoadingId !== null}
              className="rounded-control border border-border bg-surface px-4 h-9 type-label-button text-ink hover:bg-subtle shadow-none cursor-pointer"
            >
              Download Report
            </Button>
            <Button
              type="button"
              onClick={() => setSelectedReport(null)}
              disabled={actionLoadingId !== null}
              className="rounded-control bg-primary text-on-brand px-5 h-9 type-label-button hover:bg-primary-hover shadow-none cursor-pointer"
            >
              Close
            </Button>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-control border border-notice-danger-border bg-notice-danger-bg text-notice-danger-text type-body p-3 flex items-center justify-between"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              className="type-caption font-medium underline ml-2 shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Main 2-Column Layout */}
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_300px] 2xl:grid-cols-[minmax(0,1fr)_360px] gap-6 items-start">
          {/* Left Column */}
          <div className="min-w-0 space-y-6">
            {/* Card 1: Loss report details */}
            <div className="rounded-card border border-border bg-surface p-6 space-y-5">
              <h2 className="type-subsection text-ink">Loss report details</h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-4 items-end">
                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Report No.
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary select-all tabular-nums">
                    {activeReport.lossReportNumber}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Source Discrepancy
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary tabular-nums">
                    {activeReport.discrepancyNumber || "Direct"}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Goods Receipt Note No.
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary tabular-nums">
                    {activeReport.grnNumber || "—"}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Purchase Order No.
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary tabular-nums">
                    {activeReport.poNumber || "—"}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Supplier
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary truncate">
                    {activeReport.supplierName || "—"}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Loss Category
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary">
                    {activeReport.lossCategory || "—"}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Incident Date
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary tabular-nums">
                    {activeReport.incidentDate ? formatDisplayDate(activeReport.incidentDate) : formatDisplayDate(activeReport.createdAt)}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Discovered By
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary">
                    {activeReport.discoveredBy || activeReport.createdBy || "—"}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Authorised By
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary">
                    {activeReport.authorisedBy || "System Admin"}
                  </div>
                </div>
              </div>
            </div>

            {/* Card 2: Written-off item */}
            <div className="rounded-card border border-border bg-surface p-6 space-y-4">
              <h2 className="type-subsection text-ink">Written-off item</h2>

              <div className="overflow-x-auto custom-scrollbar">
                <table className="w-full border-collapse type-body-secondary">
                  <thead>
                    <tr className="border-b border-divider">
                      <th className="pb-2.5 pt-1 pr-2 text-left type-table-header text-ink-muted font-medium whitespace-nowrap">
                        Item
                      </th>
                      <th className="pb-2.5 pt-1 px-2 text-left type-table-header text-ink-muted font-medium whitespace-nowrap">
                        Unit
                      </th>
                      <th className="pb-2.5 pt-1 pl-2 text-right type-table-header text-ink-muted font-medium whitespace-nowrap">
                        Lost Qty
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="hover:bg-page transition-colors">
                      <td className="py-3 pr-2 font-medium text-ink">{activeReport.itemName}</td>
                      <td className="py-3 px-2 text-ink-secondary whitespace-nowrap">
                        {activeReport.uomName || "Units"}
                      </td>
                      <td className="py-3 pl-2 text-right font-semibold text-ink tabular-nums whitespace-nowrap">
                        {activeReport.lostQuantity.toLocaleString()}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* Card 3: Reason */}
            <div className="rounded-card border border-border bg-surface p-6 space-y-4">
              <h2 className="type-subsection text-ink">Reason for loss / disposal</h2>
              <div className="w-full rounded-control border border-input bg-page px-3.5 py-2.5 type-body-secondary text-ink leading-relaxed whitespace-pre-wrap">
                {activeReport.reason}
              </div>
            </div>
          </div>

          {/* Right Column: Sticky Summary + Audit Notes */}
          <div className="space-y-6 xl:sticky xl:top-5">
            <div className="rounded-card border border-border bg-surface p-6 space-y-4">
              <h2 className="type-subsection text-ink">Loss summary</h2>

              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3 type-body-secondary">
                  <span className="text-ink-muted">Report No.</span>
                  <span className="font-medium text-ink tabular-nums">{activeReport.lossReportNumber}</span>
                </div>
                <div className="flex items-center justify-between gap-3 type-body-secondary">
                  <span className="text-ink-muted">Status</span>
                  <span className="font-medium text-ink">Finalized</span>
                </div>
                {Number(activeReport.totalCost || 0) > 0 && (
                  <div className="flex items-center justify-between gap-3 type-body-secondary">
                    <span className="text-ink-muted">Est. Loss Value</span>
                    <span className="font-medium text-ink tabular-nums">
                      PHP {Number(activeReport.totalCost).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between gap-3 type-body-secondary">
                  <span className="text-ink-muted">Recorded Date</span>
                  <span className="font-medium text-ink tabular-nums">{formatDisplayDate(activeReport.createdAt)}</span>
                </div>
                <div className="flex items-center justify-between gap-3 type-body-secondary">
                  <span className="text-ink-muted">Recorded By</span>
                  <span className="font-medium text-ink">{activeReport.createdBy || "—"}</span>
                </div>
                <div className="flex items-center justify-between gap-3 type-body-secondary">
                  <span className="text-ink-muted">Authorised By</span>
                  <span className="font-medium text-ink">{activeReport.authorisedBy || "System Admin"}</span>
                </div>
                <div className="flex items-center justify-between gap-3 type-body-secondary">
                  <span className="text-ink-muted">Acknowledged By</span>
                  <span className="font-medium text-ink">{activeReport.acknowledgedBy || "—"}</span>
                </div>
                {activeReport.acknowledgedAt && (
                  <div className="flex items-center justify-between gap-3 type-body-secondary">
                    <span className="text-ink-muted">Acknowledged At</span>
                    <span className="font-medium text-ink tabular-nums">
                      {new Date(activeReport.acknowledgedAt).toLocaleDateString()}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="rounded-card border border-border bg-surface p-6 space-y-3">
              <h2 className="type-subsection text-ink">Audit notes</h2>
              <div
                className={`w-full rounded-control border border-input bg-page px-3.5 py-2.5 type-body-secondary leading-relaxed whitespace-pre-wrap ${
                  activeReport.notes?.trim() ? "text-ink" : "text-ink-muted"
                }`}
              >
                {activeReport.notes?.trim() || "No additional audit notes provided."}
              </div>
            </div>
          </div>
        </div>

        {confirmAckModal}
      </div>
    );
  }

  return (
    <div className="space-y-5 animate-page-in">
      {/* Top Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="type-page-title text-ink">Loss / Disposal</h2>
          <p className="mt-1 type-body text-ink-muted">
            Review and authorize inventory loss reports and disposal records.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={fetchLossReports}
            disabled={loading}
            className="h-9 rounded-control border border-border bg-surface px-3.5 py-2 type-label-button text-ink hover:bg-subtle cursor-pointer shadow-none"
          >
            Refresh
          </Button>
          {isAdmin && (
            <Button
              asChild
              variant="outline"
              size="sm"
              className="h-9 rounded-control border border-border bg-surface px-3.5 py-2 type-label-button text-ink hover:bg-subtle cursor-pointer shadow-none"
            >
              <Link href="/inbound-processing/logs">
                Transaction History
              </Link>
            </Button>
          )}
        </div>
      </div>

      {/* Records tab with the search & filter row */}
      <StatusTabs
        label="Records"
        active="records"
        tabs={[{ key: "records", label: "Loss & Disposal Reports", count: lossReports.length }]}
      >
        <FilterRow>
          <SearchInput
            aria-label="Search records"
            placeholder="Search report, item, or supplier..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
          <FilterSelect
            label="Supplier"
            prefix="Supplier:"
            value={supplierFilter}
            onChange={(val) => {
              setSupplierFilter(val);
              setPage(1);
            }}
            options={[{ value: "All", label: "All suppliers" }, ...uniqueSuppliers.map((supp) => ({ value: supp, label: supp }))]}
          />
        </FilterRow>
      </StatusTabs>

      {/* Padded Table Card */}
      {loading ? (
        <ReceivingSkeleton />
      ) : (
        <div className="rounded-card border border-border bg-surface p-5">
          <div className="overflow-x-auto custom-scrollbar">
            <table className="w-full min-w-[720px] border-collapse">
              <thead>
                <tr className="border-b border-divider">
                  <th className="sticky left-0 z-20 bg-surface pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap min-w-[150px]">Report No.</th>
                  <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">Item</th>
                  <th className="pb-2.5 pt-1 pr-6 type-table-header text-ink-muted text-right whitespace-nowrap">Lost qty</th>
                  <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">Reason</th>
                  <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">Date</th>
                  <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">Status</th>
                  <th className="w-16 pb-2.5 pt-1 pl-4 type-table-header text-ink-muted text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-divider">
                {paginatedList.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center type-body text-ink-muted">
                      No loss reports found
                    </td>
                  </tr>
                ) : (
                  paginatedList.map((r) => {
                  const isAck = !!r.isAcknowledged;
                  return (
                    <tr
                      key={r.lossReportId}
                      onClick={() => handleSelectReport(r)}
                      className="group hover:bg-page transition-colors cursor-pointer"
                    >
                      <td className="sticky left-0 z-10 bg-surface group-hover:bg-page transition-colors py-3 pr-4 type-body font-medium text-primary whitespace-nowrap tabular-nums min-w-[150px]">
                        {r.lossReportNumber}
                      </td>
                      <td className="py-3 pr-4 type-body text-ink max-w-[180px] truncate" title={r.itemName}>
                        {r.itemName}
                      </td>
                      <td className="py-3 pr-6 type-body font-medium text-ink text-right whitespace-nowrap tabular-nums">
                        {r.lostQuantity.toLocaleString()} {r.uomName || "Units"}
                      </td>
                      <td className="py-3 pr-4 type-body text-ink-muted max-w-[240px] truncate" title={r.reason}>
                        {r.reason}
                      </td>
                      <td className="py-3 pr-4 type-body text-ink whitespace-nowrap tabular-nums">
                        {new Date(r.createdAt).toLocaleDateString()}
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap">
                        <span className="inline-flex h-[22px] items-center rounded-pill px-2.5 py-[3px] type-badge bg-status-green-bg text-status-green-fg">
                          Finalized
                        </span>
                      </td>
                      <td
                        className="w-16 py-3 pl-4 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              type="button"
                              aria-label="Record actions"
                              className="p-1.5 rounded-control text-ink-muted hover:text-ink hover:bg-subtle transition-colors focus:outline-none cursor-pointer"
                              title="Actions"
                            >
                              <MoreHorizontal size={18} />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-40">
                            <DropdownMenuItem
                              onSelect={() => handleSelectReport(r)}
                              className="cursor-pointer type-body-secondary"
                            >
                              View Details
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onSelect={() => void downloadLossReportPdf(r)}
                              className="cursor-pointer type-body-secondary"
                            >
                              Download Report
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </td>
                    </tr>
                  );
                }))}
              </tbody>
            </table>
          </div>

          <Pagination
            currentPage={page}
            totalPages={totalPages}
            totalCount={totalCount}
            onPageChange={setPage}
            embedded
          />
        </div>
      )}

      {confirmAckModal}
    </div>
  );
}
