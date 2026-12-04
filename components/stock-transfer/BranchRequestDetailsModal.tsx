"use client";

import React from "react";
import { AlertCircle, CheckCircle2, RefreshCw } from "lucide-react";
import ModalWrapper from "@/components/resources-suppliers/ModalWrapper";
import { ModalCloseButton } from "@/components/shared/ModalCloseContext";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Button } from "@/components/ui/button";
import type { BranchStockRequest } from "./types";

export interface BranchRequestDetailsViewProps {
  request: BranchStockRequest | null;
  canReview: boolean;
  canTransfer: boolean;
  embedded?: boolean;
  onClose: () => void;
  onApprove: (req: BranchStockRequest) => void;
  onReject: (req: BranchStockRequest) => void;
  onTransferNow: (req: BranchStockRequest) => void;
  onRetrySync: (req: BranchStockRequest) => void;
}

export interface BranchRequestDetailsModalProps extends BranchRequestDetailsViewProps {
  open: boolean;
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

interface BranchRequestDetailsBodyProps extends BranchRequestDetailsViewProps {
  variant: "page" | "modal";
}

function BranchRequestDetailsBody({
  request,
  canReview,
  canTransfer,
  embedded = false,
  variant,
  onClose,
  onApprove,
  onReject,
  onTransferNow,
  onRetrySync,
}: BranchRequestDetailsBodyProps) {
  if (!request) return null;

  const isPending = request.subtab === "requests";
  const canCreateStr = request.subtab === "approved" && request.totalRemaining > 0 && canTransfer;
  const headerStatus = request.subtab === "completed" ? "Completed" : request.status;
  const isCancelled = request.status === "Cancelled";
  const isRejected = request.status === "Rejected";
  const isNegativeStatus = isCancelled || isRejected;
  const hasDecision = Boolean(request.decidedByName) && !isCancelled;
  const syncFailed = Boolean(request.posSyncStatus && request.posSyncStatus !== "Synced");

  const hasNotes = Boolean(
    request.notes ||
      (isCancelled && request.cancelReason) ||
      (hasDecision && request.decisionRemarks)
  );

  const hasPrimaryAction = (isPending && canReview) || canCreateStr;

  const actionButtons = (
    <div className="flex flex-wrap items-center gap-2">
      {isPending && canReview && (
        <>
          <Button
            type="button"
            variant="outline"
            onClick={() => onReject(request)}
            className="rounded-control border border-border bg-surface px-4 h-9 type-label-button text-destructive hover:bg-notice-danger-bg shadow-none cursor-pointer"
          >
            Reject
          </Button>
          <Button
            type="button"
            onClick={() => onApprove(request)}
            className="rounded-control bg-primary text-on-brand px-4 h-9 type-label-button hover:bg-primary-hover shadow-none cursor-pointer"
          >
            Approve
          </Button>
        </>
      )}

      {canCreateStr && (
        <Button
          type="button"
          onClick={() => onTransferNow(request)}
          className="rounded-control bg-primary text-on-brand px-4 h-9 type-label-button hover:bg-primary-hover shadow-none cursor-pointer"
        >
          Transfer Now
        </Button>
      )}

      {variant === "modal" ? (
        <ModalCloseButton
          type="button"
          variant={hasPrimaryAction ? "outline" : "default"}
          fallbackOnClose={onClose}
          className={
            hasPrimaryAction
              ? "rounded-control border border-border bg-surface px-4 h-9 type-label-button text-ink hover:bg-subtle shadow-none cursor-pointer"
              : "rounded-control bg-primary text-on-brand px-5 h-9 type-label-button hover:bg-primary-hover shadow-none cursor-pointer"
          }
        >
          Close
        </ModalCloseButton>
      ) : (
        <Button
          type="button"
          variant={hasPrimaryAction ? "outline" : "default"}
          onClick={onClose}
          className={
            hasPrimaryAction
              ? "rounded-control border border-border bg-surface px-4 h-9 type-label-button text-ink hover:bg-subtle shadow-none cursor-pointer"
              : "rounded-control bg-primary text-on-brand px-5 h-9 type-label-button hover:bg-primary-hover shadow-none cursor-pointer"
          }
        >
          Close
        </Button>
      )}
    </div>
  );

  const mainContent = (
    <div
      className={
        variant === "page"
          ? "grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_300px] 2xl:grid-cols-[minmax(0,1fr)_340px] gap-6 items-stretch"
          : "space-y-5"
      }
    >
      {/* Left Column: Status Banner + Request Details */}
      <div className="min-w-0 flex flex-col gap-6">
        {hasDecision && (
          <div
            className={`rounded-inner px-3.5 py-2.5 flex items-start gap-2.5 type-body-secondary ${
              isRejected
                ? "bg-notice-danger-bg border border-notice-danger-border text-notice-danger-text"
                : "bg-status-green-bg text-status-green-fg"
            }`}
          >
            {isRejected ? (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-destructive" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <div className="min-w-0 flex-1">
              <span>
                {isRejected ? "Rejected by" : "Approved by"}{" "}
                <span className="font-medium">{request.decidedByName}</span>
                {request.decidedAt ? ` on ${formatDate(request.decidedAt)}` : ""}
              </span>
              {request.decisionRemarks && (
                <span className="ml-1.5">— &ldquo;{request.decisionRemarks}&rdquo;</span>
              )}
            </div>
          </div>
        )}

        {isCancelled && (
          <div className="rounded-inner border border-notice-danger-border bg-notice-danger-bg px-3.5 py-2.5 flex items-start gap-2.5 type-body-secondary text-notice-danger-text">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-destructive" />
            <div className="min-w-0 flex-1">
              <span>
                Cancelled by{" "}
                <span className="font-medium">{request.cancelledByName || "Branch Staff"}</span>
                {request.cancelledAt ? ` on ${formatDate(request.cancelledAt)}` : ""}
              </span>
              {request.cancelReason && (
                <span className="ml-1.5">— &ldquo;{request.cancelReason}&rdquo;</span>
              )}
            </div>
          </div>
        )}

        {/* Card 1: Request details (balanced 2-column read-only boxes) */}
        <div className="rounded-card border border-border bg-surface p-6 space-y-5 flex-1">
          <h2 className="type-subsection text-ink">Request details</h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-4">
            <div>
              <label className="mb-1.5 block type-label-field text-ink-strong">Request No.</label>
              <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary select-all tabular-nums">
                {request.requestNumber}
              </div>
            </div>

            <div>
              <label className="mb-1.5 block type-label-field text-ink-strong">Branch</label>
              <div
                className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary truncate"
                title={request.branchName}
              >
                {request.branchName || "—"}
              </div>
            </div>

            <div>
              <label className="mb-1.5 block type-label-field text-ink-strong">Requested By</label>
              <div
                className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary truncate"
                title={request.requestedByName}
              >
                {request.requestedByName || "—"}
              </div>
            </div>

            <div>
              <label className="mb-1.5 block type-label-field text-ink-strong">Requested Date</label>
              <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary">
                {formatDate(request.requestDate)}
              </div>
            </div>

            {hasDecision ? (
              <>
                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong">
                    {isRejected ? "Rejected By" : "Approved By"}
                  </label>
                  <div
                    className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary truncate"
                    title={request.decidedByName || undefined}
                  >
                    {request.decidedByName || "—"}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong">Decision Date</label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary">
                    {formatDate(request.decidedAt)}
                  </div>
                </div>
              </>
            ) : isCancelled ? (
              <>
                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong">Cancelled By</label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary truncate">
                    {request.cancelledByName || "Branch Staff"}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong">Cancelled Date</label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary">
                    {formatDate(request.cancelledAt)}
                  </div>
                </div>
              </>
            ) : (
              <>
                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong">Source</label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary">
                    POS Branch Request
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong">POS Sync</label>
                  <div className="flex items-center justify-between gap-2 h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary">
                    <span className={syncFailed ? "text-destructive font-medium" : ""}>
                      {request.posSyncStatus || "Synced"}
                    </span>
                    {syncFailed && canReview && (
                      <button
                        type="button"
                        onClick={() => onRetrySync(request)}
                        className="inline-flex items-center gap-1 type-caption font-medium text-primary underline hover:opacity-80 cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" /> Retry
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Right Column: Request Summary + Notes (Page Mode) */}
      {variant === "page" && (
        <div className="flex flex-col gap-6">
          <div className="rounded-card border border-border bg-surface p-6 space-y-4 flex-1">
            <h2 className="type-subsection text-ink">Request summary</h2>

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3 type-body-secondary">
                <span className="text-ink-muted">Request No.</span>
                <span className="font-medium text-ink tabular-nums">{request.requestNumber}</span>
              </div>
              <div className="flex items-center justify-between gap-3 type-body-secondary">
                <span className="text-ink-muted">Status</span>
                <StatusBadge status={headerStatus} />
              </div>
              <div className="flex items-start justify-between gap-3 type-body-secondary">
                <span className="text-ink-muted shrink-0">Branch</span>
                <span className="font-medium text-ink text-right break-words">
                  {request.branchName || "—"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 type-body-secondary">
                <span className="text-ink-muted">Requested Date</span>
                <span className="font-medium text-ink">{formatDate(request.requestDate)}</span>
              </div>
              <div className="flex items-center justify-between gap-3 type-body-secondary">
                <span className="text-ink-muted">POS Sync</span>
                <div className="flex items-center gap-1.5">
                  <span className={`font-medium ${syncFailed ? "text-destructive" : "text-ink"}`}>
                    {request.posSyncStatus || "Synced"}
                  </span>
                  {syncFailed && canReview && (
                    <button
                      type="button"
                      onClick={() => onRetrySync(request)}
                      className="inline-flex items-center gap-1 type-caption font-medium text-primary underline hover:opacity-80 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" /> Retry
                    </button>
                  )}
                </div>
              </div>
              {hasDecision && !isRejected && (
                <div className="flex items-center justify-between gap-3 type-body-secondary">
                  <span className="text-ink-muted">Allocated</span>
                  <span className="font-medium text-ink tabular-nums">
                    {request.totalAllocated} / {request.totalApproved} pcs
                  </span>
                </div>
              )}
            </div>

            <div className="border-t border-divider pt-3.5 flex items-center justify-between gap-3">
              <span className="type-subsection text-ink">
                {request.subtab === "approved"
                  ? "Remaining"
                  : request.subtab === "completed"
                  ? "Fulfilled"
                  : "Requested"}
              </span>
              <span className="type-card-title text-primary tabular-nums">
                {request.subtab === "approved"
                  ? `${request.totalRemaining.toLocaleString()} pcs`
                  : request.subtab === "completed"
                  ? `${request.totalApproved.toLocaleString()} pcs`
                  : `${request.totalRequested.toLocaleString()} pcs`}
              </span>
            </div>
          </div>

          {hasNotes && (
            <div className="rounded-card border border-border bg-surface p-6 space-y-3">
              <h2 className="type-subsection text-ink">Notes &amp; remarks</h2>
              <div className="space-y-2 rounded-control border border-input bg-page px-3.5 py-2.5 type-body-secondary">
                {request.notes && <p className="text-ink">{request.notes}</p>}
                {hasDecision && request.decisionRemarks && (
                  <p className="text-ink-secondary">
                    <span className="font-medium text-ink">
                      {isRejected ? "Rejection Remarks: " : "Decision Remarks: "}
                    </span>
                    {request.decisionRemarks}
                  </p>
                )}
                {isCancelled && request.cancelReason && (
                  <p className="text-ink-secondary">
                    <span className="font-medium text-ink">Cancellation Reason: </span>
                    {request.cancelReason}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Full-Width Card: Requested Items */}
      <div
        className={
          variant === "page"
            ? "xl:col-span-2 rounded-card border border-border bg-surface p-6 space-y-4"
            : "rounded-card border border-border bg-surface p-5 space-y-3.5"
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <h2 className="type-subsection text-ink">
              Requested items ({request.items.length})
            </h2>
            <p className="type-caption text-ink-muted">
              Branch stock levels, commissary availability, and requested quantities.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto custom-scrollbar">
          <table className="w-full border-collapse text-left">
            <thead className="border-b border-divider">
              <tr className="whitespace-nowrap">
                <th className="pb-2.5 pr-3 type-caption font-medium text-ink-muted">Product</th>
                <th className="pb-2.5 px-2 text-right type-caption font-medium text-ink-muted">
                  Branch Stock
                </th>
                <th className="pb-2.5 px-2 text-right type-caption font-medium text-ink-muted">
                  IMS Stock
                </th>
                <th className="pb-2.5 px-2 text-right type-caption font-medium text-ink-muted">
                  Requested Quantity
                </th>
                <th className="pb-2.5 px-2 text-right type-caption font-medium text-ink-muted">
                  Approved Quantity
                </th>
                <th className="pb-2.5 pl-2 text-right type-caption font-medium text-ink-muted">
                  Remaining Quantity
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-divider">
              {request.items.map((item) => {
                const showApproved =
                  request.status !== "Submitted" && request.status !== "Cancelled";
                const showRemaining =
                  request.status !== "Submitted" && !isNegativeStatus;
                return (
                  <tr key={item.branchRequestItemId} className="align-middle">
                    <td className="py-3 pr-3">
                      <div className="type-body font-medium text-ink">{item.productName}</div>
                      <div className="type-caption text-ink-muted">
                        {[item.variationName, item.sku].filter(Boolean).join(" · ") || "—"}
                      </div>
                    </td>
                    <td className="py-3 px-2 text-right type-body-secondary tabular-nums text-status-amber-fg font-medium whitespace-nowrap">
                      {item.branchCurrentStock}
                    </td>
                    <td className="py-3 px-2 text-right type-body-secondary tabular-nums text-ink whitespace-nowrap">
                      {item.imsAvailableStock}
                    </td>
                    <td className="py-3 px-2 text-right type-body font-semibold text-ink tabular-nums whitespace-nowrap">
                      {item.requestedQuantity}
                    </td>
                    <td className="py-3 px-2 text-right type-body font-semibold text-primary tabular-nums whitespace-nowrap">
                      {showApproved ? item.approvedQuantity : "—"}
                    </td>
                    <td className="py-3 pl-2 text-right type-body-secondary text-ink tabular-nums whitespace-nowrap">
                      {showRemaining ? item.remainingQuantity : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Full-Width Card: Linked Stock Transfers */}
      {request.linkedStrs.length > 0 && (
        <div
          className={
            variant === "page"
              ? "xl:col-span-2 rounded-card border border-border bg-surface p-6 space-y-4"
              : "rounded-card border border-border bg-surface p-5 space-y-3.5"
          }
        >
          <div className="space-y-0.5">
            <h2 className="type-subsection text-ink">
              Linked stock transfers ({request.linkedStrs.length})
            </h2>
            <p className="type-caption text-ink-muted">
              Stock Transfer Requests fulfilling this branch request.
            </p>
          </div>

          <div className="overflow-x-auto custom-scrollbar">
            <table className="w-full border-collapse text-left">
              <thead className="border-b border-divider">
                <tr className="whitespace-nowrap">
                  <th className="pb-2.5 pr-3 type-caption font-medium text-ink-muted">
                    Transfer Request No.
                  </th>
                  <th className="pb-2.5 px-2 text-right type-caption font-medium text-ink-muted">
                    Allocated Quantity
                  </th>
                  <th className="pb-2.5 pl-2 text-right type-caption font-medium text-ink-muted">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-divider">
                {request.linkedStrs.map((str) => (
                  <tr key={str.requestId}>
                    <td className="py-2.5 pr-3 type-body-secondary font-medium text-primary whitespace-nowrap tabular-nums">
                      {str.requestNumber}
                    </td>
                    <td className="py-2.5 px-2 text-right type-body-secondary font-medium text-ink whitespace-nowrap tabular-nums">
                      {str.quantity} pcs
                    </td>
                    <td className="py-2.5 pl-2 text-right whitespace-nowrap">
                      <StatusBadge status={str.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal-only Notes Card */}
      {variant === "modal" && hasNotes && (
        <div className="rounded-card border border-border bg-surface p-5 space-y-2">
          <h2 className="type-subsection text-ink">Notes &amp; remarks</h2>
          {request.notes && (
            <p className="type-body-secondary text-ink-secondary">{request.notes}</p>
          )}
          {hasDecision && request.decisionRemarks && (
            <p className="type-body-secondary text-ink-muted">
              <span className="font-medium text-ink">
                {isRejected ? "Rejection Remarks: " : "Decision Remarks: "}
              </span>
              {request.decisionRemarks}
            </p>
          )}
          {isCancelled && request.cancelReason && (
            <p className="type-body-secondary text-ink-muted">
              <span className="font-medium text-ink">Cancellation Reason: </span>
              {request.cancelReason}
            </p>
          )}
        </div>
      )}
    </div>
  );

  if (variant === "page") {
    return (
      <div
        className={
          embedded
            ? "space-y-6 pb-12 animate-page-in text-ink"
            : "page-container px-4 sm:px-8 w-full space-y-6 pb-12 animate-page-in text-ink"
        }
      >
        {/* Top Header with Status Badge & Role Actions */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="type-page-title text-ink tabular-nums">{request.requestNumber}</h1>
              <StatusBadge status={headerStatus} />
            </div>
            <p className="type-body text-ink-muted">
              {request.branchName} · requested by {request.requestedByName} ·{" "}
              {formatDate(request.requestDate)}
            </p>
          </div>
          <div className="shrink-0">{actionButtons}</div>
        </div>

        {mainContent}
      </div>
    );
  }

  return (
    <div className="space-y-5 text-ink">
      {mainContent}
      <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-divider">
        {actionButtons}
      </div>
    </div>
  );
}

/**
 * Full-page Branch Stock Request Details view matching PR / PO / Delivery / Stock Transfer.
 */
export function BranchRequestDetailsView(props: BranchRequestDetailsViewProps) {
  return <BranchRequestDetailsBody {...props} variant="page" />;
}

/**
 * Backward-compatible modal wrapper for standalone modal callers or tests.
 */
export function BranchRequestDetailsModal({
  request,
  open,
  canReview,
  canTransfer,
  onClose,
  onApprove,
  onReject,
  onTransferNow,
  onRetrySync,
}: BranchRequestDetailsModalProps) {
  if (!open || !request) return null;

  const headerStatus = request.subtab === "completed" ? "Completed" : request.status;

  return (
    <ModalWrapper
      open={open}
      title={`Branch Stock Request — ${request.requestNumber}`}
      titleBadge={<StatusBadge status={headerStatus} />}
      onClose={onClose}
      maxWidthPx={760}
      confirmOnClose={false}
    >
      <BranchRequestDetailsBody
        request={request}
        canReview={canReview}
        canTransfer={canTransfer}
        variant="modal"
        onClose={onClose}
        onApprove={(req) => {
          onClose();
          onApprove(req);
        }}
        onReject={(req) => {
          onClose();
          onReject(req);
        }}
        onTransferNow={(req) => {
          onClose();
          onTransferNow(req);
        }}
        onRetrySync={onRetrySync}
      />
    </ModalWrapper>
  );
}
