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
import { StatusBadge } from "@/components/shared/StatusBadge";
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
import { RtvRecord } from "./types";
import { downloadReturnToSupplierPdf } from "./downloadInboundPdf";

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

function formatRtvStatus(status?: string | null): string {
  if (!status) return "—";
  if (status === "PendingApproval") return "Pending Approval";
  if (status === "PendingDispatch") return "Pending Dispatch";
  return status.replace(/([a-z])([A-Z])/g, "$1 $2");
}

export default function RtvTab({ initialReturns }: { initialReturns: RtvRecord[] }) {
  const router = useRouter();
  const staff = useStaff();
  const isAdmin = isAdminStaff(staff);
  const rtvs = initialReturns;
  const [loading, startRefresh] = useTrackedTransition();
  const [search, setSearch] = useState("");
  const [supplierFilter, setSupplierFilter] = useState("All");
  const [page, setPage] = useState(1);
  const pageSize = 10;

  // Full-page Details view state
  const { setFullPageActive } = useReceivingFullPage();
  const [selectedRtv, setSelectedRtv] = useState<RtvRecord | null>(null);

  useEffect(() => {
    setFullPageActive(!!selectedRtv);
    return () => setFullPageActive(false);
  }, [selectedRtv, setFullPageActive]);

  // Modals for actions
  const [approvingRtv, setApprovingRtv] = useState<RtvRecord | null>(null);
  const [rejectingRtv, setRejectingRtv] = useState<RtvRecord | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const [rejectionError, setRejectionError] = useState<string | null>(null);
  const [dispatchingRtv, setDispatchingRtv] = useState<RtvRecord | null>(null);
  const [creditNoteNumber, setCreditNoteNumber] = useState("");
  const [actionLoading, setActionLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const fetchRtvs = () => startRefresh(() => router.refresh());

  const handleApprove = async (rtv: RtvRecord) => {
    setActionLoading(true);
    setActionError(null);
    try {
      const res = await receiving.approveReturn(rtv.rtvId);
      if (res.data?.success) {
        setApprovingRtv(null);
        setSelectedRtv(null);
        fetchRtvs();
      } else {
        setActionError(res.data?.message || "Failed to approve return request.");
      }
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } }; message?: string };
      setActionError(e.response?.data?.message || e.message || "Failed to approve return request.");
    } finally {
      setActionLoading(false);
    }
  };

  const handleConfirmReject = async () => {
    if (!rejectingRtv) return;
    if (!rejectionReason.trim()) {
      setRejectionError("Please provide a reason for rejecting this return request.");
      return;
    }
    setActionLoading(true);
    setActionError(null);
    setRejectionError(null);
    try {
      const res = await receiving.rejectReturn(rejectingRtv.rtvId, {
        reason: rejectionReason.trim(),
      });
      if (res.data?.success) {
        setRejectingRtv(null);
        setRejectionReason("");
        setRejectionError(null);
        setSelectedRtv(null);
        fetchRtvs();
      } else {
        setActionError(res.data?.message || "Failed to reject return request.");
      }
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } }; message?: string };
      setActionError(e.response?.data?.message || e.message || "Failed to reject return request.");
    } finally {
      setActionLoading(false);
    }
  };

  const handleConfirmDispatch = async () => {
    if (!dispatchingRtv) return;
    setActionLoading(true);
    setActionError(null);
    try {
      const res = await receiving.dispatchReturn(dispatchingRtv.rtvId, {
        creditNoteNumber: creditNoteNumber.trim() || undefined,
      });
      if (res.data?.success) {
        setDispatchingRtv(null);
        setCreditNoteNumber("");
        setSelectedRtv(null);
        fetchRtvs();
      } else {
        setActionError(res.data?.message || "Failed to dispatch return shipment.");
      }
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } }; message?: string };
      setActionError(e.response?.data?.message || e.message || "Failed to dispatch return shipment.");
    } finally {
      setActionLoading(false);
    }
  };

  // Unique Suppliers
  const uniqueSuppliers = useMemo(() => {
    const set = new Set<string>();
    rtvs.forEach((r) => {
      if (r.supplierName) set.add(r.supplierName);
    });
    return Array.from(set).sort();
  }, [rtvs]);

  // Filter
  const filtered = useMemo(() => {
    let filteredList = rtvs;

    if (supplierFilter !== "All") {
      filteredList = filteredList.filter((r) => r.supplierName === supplierFilter);
    }

    if (search.trim()) {
      const s = search.toLowerCase();
      filteredList = filteredList.filter((r) => {
        return (
          r.rtvNumber?.toLowerCase().includes(s) ||
          r.ncrNumber?.toLowerCase().includes(s) ||
          r.discrepancyNumber?.toLowerCase().includes(s) ||
          r.grnNumber?.toLowerCase().includes(s) ||
          r.poNumber?.toLowerCase().includes(s) ||
          r.supplierName?.toLowerCase().includes(s) ||
          r.itemName?.toLowerCase().includes(s) ||
          r.returnReason?.toLowerCase().includes(s) ||
          r.status?.toLowerCase().includes(s)
        );
      });
    }

    return filteredList;
  }, [rtvs, search, supplierFilter]);

  const totalCount = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const paginatedList = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, page, pageSize]);

  const activeRtv = selectedRtv
    ? rtvs.find((r) => r.rtvId === selectedRtv.rtvId) || selectedRtv
    : null;

  const confirmModals = (
    <>
      {/* APPROVE RTV MODAL */}
      <ActionConfirmModal
        open={Boolean(approvingRtv)}
        title="Approve Return Request"
        subtitle={approvingRtv ? `Return to Vendor No: ${approvingRtv.rtvNumber}` : undefined}
        description={
          approvingRtv
            ? `Are you sure you want to approve return request ${approvingRtv.rtvNumber} for ${(approvingRtv.returnedQuantity ?? approvingRtv.quantityReturned ?? 0).toLocaleString()} ${approvingRtv.uomName || "Units"} of ${approvingRtv.itemName} to ${approvingRtv.supplierName}? This will authorize the return shipment for dispatch.`
            : ""
        }
        confirmText="Confirm Approval"
        loading={actionLoading}
        loadingText="Approving..."
        errorMessage={actionError}
        onConfirm={() => {
          if (approvingRtv) return handleApprove(approvingRtv);
        }}
        onClose={() => {
          setApprovingRtv(null);
          setActionError(null);
        }}
      />

      {/* REJECT RTV MODAL */}
      <ActionConfirmModal
        open={Boolean(rejectingRtv)}
        title="Reject Return Request"
        subtitle={rejectingRtv ? `Return to Vendor No: ${rejectingRtv.rtvNumber}` : undefined}
        description={
          rejectingRtv
            ? `Please provide a reason for rejecting supplier return request ${rejectingRtv.rtvNumber} (${(rejectingRtv.returnedQuantity ?? rejectingRtv.quantityReturned ?? 0).toLocaleString()} ${rejectingRtv.uomName || "Units"} of ${rejectingRtv.itemName}).`
            : ""
        }
        confirmText="Confirm Rejection"
        loading={actionLoading}
        loadingText="Rejecting..."
        errorMessage={actionError}
        onConfirm={handleConfirmReject}
        onClose={() => {
          setRejectingRtv(null);
          setRejectionReason("");
          setRejectionError(null);
          setActionError(null);
        }}
      >
        <div>
          <label className="type-caption font-semibold text-text-primary block mb-1.5">
            Rejection Reason <span className="text-badge-danger-text">*</span>
          </label>
          <textarea
            rows={3}
            placeholder="Explain why this supplier return request is being rejected..."
            value={rejectionReason}
            onChange={(e) => {
              setRejectionReason(e.target.value);
              if (rejectionError) setRejectionError(null);
            }}
            className={`w-full bg-surface border ${
              rejectionError ? "!border-badge-danger-border focus:!border-badge-danger-border" : "border-divider"
            } rounded-control p-3 type-caption text-text-primary resize-none focus:outline-none focus:border-border-focus`}
          />
          {rejectionError && (
            <p className="mt-1.5 type-caption font-medium text-badge-danger-text">
              {rejectionError}
            </p>
          )}
        </div>
      </ActionConfirmModal>

      {/* DISPATCH RTV MODAL */}
      <ActionConfirmModal
        open={Boolean(dispatchingRtv)}
        title="Dispatch Return Shipment"
        subtitle={dispatchingRtv ? `Return to Vendor No: ${dispatchingRtv.rtvNumber}` : undefined}
        description={
          dispatchingRtv
            ? `Are you sure you want to dispatch ${(dispatchingRtv.returnedQuantity ?? dispatchingRtv.quantityReturned ?? 0).toLocaleString()} ${dispatchingRtv.uomName || "Units"} of ${dispatchingRtv.itemName} back to ${dispatchingRtv.supplierName}? This will remove the quarantined items and log the return in the stock ledger.`
            : ""
        }
        confirmText="Confirm Dispatch"
        loading={actionLoading}
        loadingText="Dispatching..."
        errorMessage={actionError}
        onConfirm={handleConfirmDispatch}
        onClose={() => {
          setDispatchingRtv(null);
          setCreditNoteNumber("");
          setActionError(null);
        }}
      >
        <div>
          <label className="type-caption font-semibold text-text-primary block mb-1.5">
            Supplier Credit Note / Settlement Ref (Optional)
          </label>
          <input
            type="text"
            placeholder="e.g. CN-2026-9901"
            value={creditNoteNumber}
            onChange={(e) => setCreditNoteNumber(e.target.value)}
            className="w-full bg-surface border border-divider rounded-control px-3 py-2 type-caption text-text-primary focus:outline-none focus:border-border-focus"
          />
        </div>
      </ActionConfirmModal>
    </>
  );

  if (activeRtv) {
    const isPendingApproval = activeRtv.status === "PendingApproval" || activeRtv.status === "Pending Approval";
    const isReadyDispatch =
      activeRtv.status === "Approved" ||
      activeRtv.status === "PendingDispatch" ||
      activeRtv.status === "Pending Dispatch";
    const qty = activeRtv.returnedQuantity ?? activeRtv.quantityReturned ?? 0;

    return (
      <div className="space-y-6 pb-12 animate-page-in">
        {/* Page Header & Top-Right Actions (matching GrnDetailsView) */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="type-page-title text-ink tabular-nums">{activeRtv.rtvNumber}</h1>
              <StatusBadge status={activeRtv.status} />
            </div>
            <p className="type-body text-ink-muted">
              Supplier return details
              {activeRtv.grnNumber ? ` · ${activeRtv.grnNumber}` : ""}
              {activeRtv.supplierName ? ` · ${activeRtv.supplierName}` : ""}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => void downloadReturnToSupplierPdf(activeRtv)}
              disabled={actionLoading}
              className="rounded-control border border-border bg-surface px-4 h-9 type-label-button text-ink hover:bg-subtle shadow-none cursor-pointer"
            >
              Download Report
            </Button>

            {isPendingApproval && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setRejectingRtv(activeRtv);
                    setRejectionReason("");
                    setRejectionError(null);
                    setActionError(null);
                  }}
                  disabled={actionLoading}
                  className="rounded-control border border-border bg-surface px-4 h-9 type-label-button text-destructive hover:bg-notice-danger-bg shadow-none cursor-pointer"
                >
                  Reject
                </Button>
                <Button
                  type="button"
                  onClick={() => {
                    setApprovingRtv(activeRtv);
                    setActionError(null);
                  }}
                  disabled={actionLoading}
                  className="rounded-control bg-primary text-on-brand px-4 h-9 type-label-button hover:bg-primary-hover shadow-none cursor-pointer"
                >
                  Approve Return
                </Button>
              </>
            )}

            {isReadyDispatch && (
              <Button
                type="button"
                onClick={() => {
                  setDispatchingRtv(activeRtv);
                  setCreditNoteNumber("");
                  setActionError(null);
                }}
                disabled={actionLoading}
                className="rounded-control bg-primary text-on-brand px-4 h-9 type-label-button hover:bg-primary-hover shadow-none cursor-pointer"
              >
                Dispatch Shipment
              </Button>
            )}

            <Button
              type="button"
              variant={!isPendingApproval && !isReadyDispatch ? "default" : "outline"}
              onClick={() => setSelectedRtv(null)}
              disabled={actionLoading}
              className={
                !isPendingApproval && !isReadyDispatch
                  ? "rounded-control bg-primary text-on-brand px-5 h-9 type-label-button hover:bg-primary-hover shadow-none cursor-pointer"
                  : "rounded-control border border-border bg-surface px-4 h-9 type-label-button text-ink hover:bg-subtle shadow-none cursor-pointer"
              }
            >
              Close
            </Button>
          </div>
        </div>

        {/* Main 2-Column Layout */}
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_300px] 2xl:grid-cols-[minmax(0,1fr)_360px] gap-6 items-start">
          {/* Left Column */}
          <div className="min-w-0 space-y-6">
            {/* Card 1: Return details */}
            <div className="rounded-card border border-border bg-surface p-6 space-y-5">
              <h2 className="type-subsection text-ink">Return details</h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-4 items-end">
                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Return to Vendor No.
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary select-all tabular-nums">
                    {activeRtv.rtvNumber}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Source Discrepancy
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary tabular-nums">
                    {activeRtv.discrepancyNumber || "Direct"}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Goods Receipt Note No.
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary tabular-nums">
                    {activeRtv.grnNumber || "—"}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Purchase Order No.
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary tabular-nums">
                    {activeRtv.poNumber || "—"}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Supplier
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary truncate">
                    {activeRtv.supplierName || `Supplier #${activeRtv.supplierId}`}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Supplier Credit Note
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary tabular-nums">
                    {activeRtv.creditNoteNumber || "—"}
                  </div>
                </div>
              </div>
            </div>

            {/* Card 2: Returned item */}
            <div className="rounded-card border border-border bg-surface p-6 space-y-4">
              <h2 className="type-subsection text-ink">Returned item</h2>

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
                        Return Qty
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="hover:bg-page transition-colors">
                      <td className="py-3 pr-2 font-medium text-ink">
                        {activeRtv.itemName || `Item #${activeRtv.itemId}`}
                      </td>
                      <td className="py-3 px-2 text-ink-secondary whitespace-nowrap">
                        {activeRtv.uomName || "Units"}
                      </td>
                      <td className="py-3 pl-2 text-right font-semibold text-ink tabular-nums whitespace-nowrap">
                        {qty.toLocaleString()}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* Card 3: Logistics & rider details */}
            <div className="rounded-card border border-border bg-surface p-6 space-y-5">
              <h2 className="type-subsection text-ink">Logistics &amp; rider details</h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-4 items-end">
                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Driver / Rider Name
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary">
                    {activeRtv.driverName || "—"}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Driver Contact Number
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary tabular-nums">
                    {activeRtv.driverContact || "—"}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Vehicle Plate Number
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary tabular-nums">
                    {activeRtv.vehiclePlateNumber || "—"}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Carrier / Courier
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary">
                    {activeRtv.carrier || "—"}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Scheduled Pickup Date
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary tabular-nums">
                    {activeRtv.scheduledPickupDate ? formatDisplayDate(activeRtv.scheduledPickupDate) : "—"}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Tracking Number
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary tabular-nums">
                    {activeRtv.trackingNumber || "—"}
                  </div>
                </div>
              </div>
            </div>

            {/* Card 4: Return reason & rejection notes */}
            <div className="rounded-card border border-border bg-surface p-6 space-y-4">
              <h2 className="type-subsection text-ink">Reason for return</h2>
              <div className="w-full rounded-control border border-input bg-page px-3.5 py-2.5 type-body-secondary text-ink leading-relaxed whitespace-pre-wrap">
                {activeRtv.returnReason || (activeRtv as { reason?: string }).reason || "Defective stock"}
              </div>

              {activeRtv.rejectionReason && (
                <div className="space-y-1.5 pt-2">
                  <div className="type-label-field text-destructive">Rejection reason</div>
                  <div className="rounded-control border border-notice-danger-border bg-notice-danger-bg px-3.5 py-2.5 type-body-secondary text-notice-danger-text">
                    {activeRtv.rejectionReason}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Sticky Summary + Request Notes */}
          <div className="space-y-6 xl:sticky xl:top-5">
            <div className="rounded-card border border-border bg-surface p-6 space-y-4">
              <h2 className="type-subsection text-ink">Return summary</h2>

              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3 type-body-secondary">
                  <span className="text-ink-muted">RTV No.</span>
                  <span className="font-medium text-ink tabular-nums">{activeRtv.rtvNumber}</span>
                </div>
                <div className="flex items-center justify-between gap-3 type-body-secondary">
                  <span className="text-ink-muted">Status</span>
                  <span className="font-medium text-ink">{formatRtvStatus(activeRtv.status)}</span>
                </div>
                <div className="flex items-center justify-between gap-3 type-body-secondary">
                  <span className="text-ink-muted">Created Date</span>
                  <span className="font-medium text-ink tabular-nums">{formatDisplayDate(activeRtv.createdAt)}</span>
                </div>
                <div className="flex items-center justify-between gap-3 type-body-secondary">
                  <span className="text-ink-muted">Requested By</span>
                  <span className="font-medium text-ink">{activeRtv.createdBy || "—"}</span>
                </div>
                {activeRtv.approvedBy && (
                  <div className="flex items-center justify-between gap-3 type-body-secondary">
                    <span className="text-ink-muted">Approved By</span>
                    <span className="font-medium text-ink">{activeRtv.approvedBy}</span>
                  </div>
                )}
                {activeRtv.rejectedBy && (
                  <div className="flex items-center justify-between gap-3 type-body-secondary">
                    <span className="text-ink-muted">Rejected By</span>
                    <span className="font-medium text-ink">{activeRtv.rejectedBy}</span>
                  </div>
                )}
                {activeRtv.dispatchedDate && (
                  <div className="flex items-center justify-between gap-3 type-body-secondary">
                    <span className="text-ink-muted">Dispatched</span>
                    <span className="font-medium text-ink tabular-nums">
                      {new Date(activeRtv.dispatchedDate).toLocaleDateString()}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="rounded-card border border-border bg-surface p-6 space-y-3">
              <h2 className="type-subsection text-ink">Request notes</h2>
              <div
                className={`w-full rounded-control border border-input bg-page px-3.5 py-2.5 type-body-secondary leading-relaxed whitespace-pre-wrap ${
                  activeRtv.approvalRequestNotes?.trim() ? "text-ink" : "text-ink-muted"
                }`}
              >
                {activeRtv.approvalRequestNotes?.trim() || "No additional request notes provided."}
              </div>
            </div>
          </div>
        </div>

        {confirmModals}
      </div>
    );
  }

  return (
    <div className="space-y-5 animate-page-in">
      {/* Top Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="type-page-title text-ink">Supplier Returns</h2>
          <p className="mt-1 type-body text-ink-muted">
            Track and authorize return-to-vendor shipments for rejected goods.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={fetchRtvs}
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
        tabs={[{ key: "records", label: "Return to Vendor Records", count: rtvs.length }]}
      >
        <FilterRow>
          <SearchInput
            aria-label="Search records"
            placeholder="Search RTV No., supplier, or item..."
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
                  <th className="sticky left-0 z-20 bg-surface pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap min-w-[150px]">RTV No.</th>
                  <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">Supplier</th>
                  <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">Item</th>
                  <th className="pb-2.5 pt-1 pr-6 type-table-header text-ink-muted text-right whitespace-nowrap">Return qty</th>
                  <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">Date</th>
                  <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">Status</th>
                  <th className="w-16 pb-2.5 pt-1 pl-4 type-table-header text-ink-muted text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-divider">
                {paginatedList.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center type-body text-ink-muted">
                      No supplier returns found
                    </td>
                  </tr>
                ) : (
                  paginatedList.map((rtv) => {
                  const isPendingApproval = rtv.status === "PendingApproval" || rtv.status === "Pending Approval";
                  const isPendingDispatch =
                    rtv.status === "Approved" ||
                    rtv.status === "PendingDispatch" ||
                    rtv.status === "Pending Dispatch";

                  return (
                    <tr
                      key={rtv.rtvId}
                      onClick={() => setSelectedRtv(rtv)}
                      className="group hover:bg-page transition-colors cursor-pointer"
                    >
                      <td className="sticky left-0 z-10 bg-surface group-hover:bg-page transition-colors py-3 pr-4 type-body font-medium text-primary whitespace-nowrap tabular-nums min-w-[150px]">
                        {rtv.rtvNumber}
                      </td>
                      <td className="py-3 pr-4 type-body text-ink max-w-[200px] truncate" title={rtv.supplierName}>
                        {rtv.supplierName || `Supplier #${rtv.supplierId}`}
                      </td>
                      <td className="py-3 pr-4 type-body text-ink max-w-[180px] truncate" title={rtv.itemName}>
                        {rtv.itemName || `Item #${rtv.itemId}`}
                      </td>
                      <td className="py-3 pr-6 type-body font-medium text-ink text-right whitespace-nowrap tabular-nums">
                        {(rtv.returnedQuantity ?? rtv.quantityReturned ?? 0).toLocaleString()} {rtv.uomName || "Units"}
                      </td>
                      <td className="py-3 pr-4 type-body text-ink whitespace-nowrap tabular-nums">
                        {new Date(rtv.createdAt).toLocaleDateString()}
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap">
                        <StatusBadge status={rtv.status} />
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
                              onSelect={() => setSelectedRtv(rtv)}
                              className="cursor-pointer type-body-secondary"
                            >
                              View Details
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onSelect={() => void downloadReturnToSupplierPdf(rtv)}
                              className="cursor-pointer type-body-secondary"
                            >
                              Download Report
                            </DropdownMenuItem>
                            {isPendingApproval && (
                              <>
                                <DropdownMenuItem
                                  onSelect={() => {
                                    setApprovingRtv(rtv);
                                    setActionError(null);
                                  }}
                                  disabled={actionLoading}
                                  className="cursor-pointer type-body-secondary"
                                >
                                  Approve
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onSelect={() => {
                                    setRejectingRtv(rtv);
                                    setRejectionReason("");
                                    setRejectionError(null);
                                    setActionError(null);
                                  }}
                                  disabled={actionLoading}
                                  className="cursor-pointer type-body-secondary text-destructive focus:text-destructive"
                                >
                                  Reject
                                </DropdownMenuItem>
                              </>
                            )}
                            {isPendingDispatch && (
                              <DropdownMenuItem
                                onSelect={() => {
                                  setDispatchingRtv(rtv);
                                  setCreditNoteNumber("");
                                  setActionError(null);
                                }}
                                disabled={actionLoading}
                                className="cursor-pointer type-body-secondary"
                              >
                                Dispatch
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

      {confirmModals}
    </div>
  );
}
