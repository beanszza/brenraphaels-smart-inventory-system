"use client";
import { FilterRow, StatusTabs } from "@/components/shared/StatusTabs";
import { FilterSelect } from "@/components/shared/FilterSelect";
import { useTrackedTransition } from "@/hooks/use-loading-bar";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ReceivingSkeleton } from "./ReceivingSkeleton";

import { receiving } from "@/lib/receiving/client";

import React, { useState, useMemo } from "react";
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
import ModalWrapper from "@/components/resources-suppliers/ModalWrapper";
import { ModalNativeCloseButton } from "@/components/shared/ModalCloseContext";
import ActionConfirmModal from "@/components/shared/ActionConfirmModal";
import { useStaff } from "@/context/StaffContext";
import { isAdminStaff } from "@/lib/auth-roles";
import { LossReport } from "./types";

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

  const [selectedReport, setSelectedReport] = useState<LossReport | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [confirmAckReport, setConfirmAckReport] = useState<LossReport | null>(null);
  const [actionLoadingId, setActionLoadingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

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
    setModalOpen(true);
  };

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
            <table className="w-full min-w-[940px] border-collapse">
              <thead>
                <tr className="border-b border-divider">
                  <th className="sticky left-0 z-20 bg-surface pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap min-w-[150px]">Report No.</th>
                  <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">Date</th>
                  <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">GRN No.</th>
                  <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">Supplier</th>
                  <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">Item name</th>
                  <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-right whitespace-nowrap">Lost qty</th>
                  <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">Reason</th>
                  <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">Status</th>
                  <th className="w-16 pb-2.5 pt-1 pl-4 type-table-header text-ink-muted text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-divider">
                {paginatedList.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-12 text-center type-body text-ink-muted">
                      No loss reports found
                    </td>
                  </tr>
                ) : (
                  paginatedList.map((r) => {
                  const isAck = !!r.isAcknowledged;
                  return (
                    <tr key={r.lossReportId} className="group hover:bg-page transition-colors">
                      <td className="sticky left-0 z-10 bg-surface group-hover:bg-page transition-colors py-3 pr-4 type-body font-medium text-primary whitespace-nowrap tabular-nums min-w-[150px]">
                        {r.lossReportNumber}
                      </td>
                      <td className="py-3 pr-4 type-body text-ink whitespace-nowrap tabular-nums">
                        {new Date(r.createdAt).toLocaleDateString()}
                      </td>
                      <td className="py-3 pr-4 type-body text-ink whitespace-nowrap tabular-nums">
                        {r.grnNumber || "—"}
                      </td>
                      <td className="py-3 pr-4 type-body text-ink max-w-[160px] truncate" title={r.supplierName}>
                        {r.supplierName || "—"}
                      </td>
                      <td className="py-3 pr-4 type-body text-ink max-w-[200px] truncate" title={r.itemName}>
                        {r.itemName}
                      </td>
                      <td className="py-3 pr-4 type-body font-medium text-ink text-right whitespace-nowrap tabular-nums">
                        {r.lostQuantity.toLocaleString()} {r.uomName || "Units"}
                      </td>
                      <td className="py-3 pr-4 type-body text-ink-muted max-w-[220px] truncate" title={r.reason}>
                        {r.reason}
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap">
                        {isAck ? (
                          <span className="inline-flex h-[22px] items-center rounded-pill px-2.5 py-[3px] type-badge bg-status-green-bg text-status-green-fg">
                            Acknowledged
                          </span>
                        ) : (
                          <span className="inline-flex h-[22px] items-center rounded-pill px-2.5 py-[3px] type-badge bg-status-gray-bg text-status-gray-fg">
                            Awaiting Ack
                          </span>
                        )}
                      </td>
                      <td className="w-16 py-3 pl-4 text-right whitespace-nowrap">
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
                            {!isAck && (
                              <DropdownMenuItem
                                onSelect={() => setConfirmAckReport(r)}
                                disabled={actionLoadingId !== null}
                                className="cursor-pointer type-body-secondary"
                              >
                                Acknowledge
                              </DropdownMenuItem>
                            )}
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

      {/* View Loss Report Details Modal */}
      {selectedReport && (
        <ModalWrapper
          open={modalOpen}
          title={selectedReport.lossReportNumber}
          titleBadge={
            selectedReport.isAcknowledged ? (
              <span className="inline-flex h-[22px] items-center rounded-pill px-2.5 py-[3px] type-badge bg-status-green-bg text-status-green-fg">
                Acknowledged
              </span>
            ) : (
              <span className="inline-flex h-[22px] items-center rounded-pill px-2.5 py-[3px] type-badge bg-status-gray-bg text-status-gray-fg">
                Awaiting Ack
              </span>
            )
          }
          subtitle="Loss & Disposal Report"
          onClose={() => setModalOpen(false)}
          size="max-w-[640px]"
          confirmOnClose={false}
        >
          <div className="space-y-5 text-ink">
            {error && (
              <div className="rounded-control border border-badge-danger-border bg-badge-danger-bg px-3.5 py-2.5 type-caption text-badge-danger-text flex items-center justify-between">
                <span>{error}</span>
                <button
                  type="button"
                  onClick={() => setError(null)}
                  className="font-medium underline ml-2 shrink-0 cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* Traceability */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-3.5 pb-4 border-b border-divider">
              <div>
                <div className="type-caption text-ink-muted">Source Discrepancy</div>
                <div className="type-body font-medium text-ink mt-0.5 tabular-nums">{selectedReport.discrepancyNumber || "Direct"}</div>
              </div>
              <div>
                <div className="type-caption text-ink-muted">Goods Receipt Note</div>
                <div className="type-body font-medium text-ink mt-0.5 tabular-nums">{selectedReport.grnNumber || "—"}</div>
              </div>
              <div>
                <div className="type-caption text-ink-muted">Purchase Order</div>
                <div className="type-body font-medium text-ink mt-0.5 tabular-nums">{selectedReport.poNumber || "—"}</div>
              </div>
              {selectedReport.supplierName && selectedReport.supplierName !== "—" && (
                <div className="col-span-2 sm:col-span-3">
                  <div className="type-caption text-ink-muted">Supplier</div>
                  <div className="type-body font-medium text-ink mt-0.5">{selectedReport.supplierName}</div>
                </div>
              )}
            </div>

            {/* Item & Loss Detail */}
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-x-6 gap-y-3">
                <div>
                  <div className="type-caption text-ink-muted">Item</div>
                  <div className="type-body font-medium text-ink mt-0.5">{selectedReport.itemName}</div>
                </div>
                <div>
                  <div className="type-caption text-ink-muted">Quantity Written Off</div>
                  <div className="type-body font-medium text-ink mt-0.5 tabular-nums">
                    {selectedReport.lostQuantity.toLocaleString()} {selectedReport.uomName || "Units"}
                  </div>
                </div>
              </div>

              <div>
                <div className="type-caption text-ink-muted mb-1">Reason for Loss / Disposal</div>
                <div className="rounded-control bg-subtle px-3.5 py-2.5 type-body text-ink">
                  {selectedReport.reason}
                </div>
              </div>

              {selectedReport.notes && (
                <div>
                  <div className="type-caption text-ink-muted mb-1">Audit Notes</div>
                  <div className="rounded-control bg-subtle px-3.5 py-2.5 type-body text-ink-muted">
                    {selectedReport.notes}
                  </div>
                </div>
              )}

              <div className="pt-1 space-y-1 type-caption text-ink-muted">
                {selectedReport.createdBy && (
                  <div>
                    Recorded by <span className="font-medium text-ink">{selectedReport.createdBy}</span>
                    {selectedReport.createdAt && ` on ${new Date(selectedReport.createdAt).toLocaleString()}`}
                  </div>
                )}
                <div>
                  Authorised by <span className="font-medium text-ink">{selectedReport.authorisedBy || "System Admin"}</span>
                </div>
                {selectedReport.acknowledgedBy ? (
                  <div>
                    Acknowledged by <span className="font-medium text-ink">{selectedReport.acknowledgedBy}</span>
                    {selectedReport.acknowledgedAt && ` on ${new Date(selectedReport.acknowledgedAt).toLocaleString()}`}
                  </div>
                ) : (
                  <div>Not yet acknowledged.</div>
                )}
              </div>
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-end gap-2 pt-4 border-t border-divider">
              <ModalNativeCloseButton
                fallbackOnClose={() => setModalOpen(false)}
                disabled={actionLoadingId !== null}
                className="h-9 rounded-control border border-border bg-surface text-ink px-4 type-label-button hover:bg-subtle transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                Close
              </ModalNativeCloseButton>
              {!selectedReport.isAcknowledged && (
                <button
                  type="button"
                  onClick={() => setConfirmAckReport(selectedReport)}
                  disabled={actionLoadingId !== null}
                  className="h-9 rounded-control bg-primary text-on-brand px-4 type-label-button hover:bg-primary-hover transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {actionLoadingId === selectedReport.lossReportId ? "Acknowledging..." : "Acknowledge Report"}
                </button>
              )}
            </div>
          </div>
        </ModalWrapper>
      )}

      {/* Acknowledge Loss Report Confirmation Modal */}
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
    </div>
  );
}
