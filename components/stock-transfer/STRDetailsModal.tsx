"use client";

import React, { useState } from "react";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { StockTransferRequest } from "./types";
import ModalWrapper from "@/components/resources-suppliers/ModalWrapper";
import { Button } from "@/components/ui/button";
import { resolveStaffName } from "@/lib/orders/dto";
import { TransferProofThumbnail } from "./TransferProofThumbnail";

export interface STRDetailsViewProps {
  request: StockTransferRequest | null;
  isAdmin?: boolean;
  isImsManager?: boolean;
  embedded?: boolean;
  onClose: () => void;
  onApprove?: (req: StockTransferRequest) => void;
  onReject?: (req: StockTransferRequest) => void;
  onSchedule?: (req: StockTransferRequest) => void;
  onCancel?: (req: StockTransferRequest) => void;
  onDispatch?: (req: StockTransferRequest, transferId?: number) => void;
}

export interface STRDetailsModalProps extends STRDetailsViewProps {
  open: boolean;
}

function formatDateDisplay(raw?: string | null): string {
  if (!raw) return "—";
  const d = new Date(raw);
  if (isNaN(d.getTime())) return raw;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

interface STRDetailsBodyProps extends STRDetailsViewProps {
  variant: "page" | "modal";
}

function STRDetailsBody({
  request,
  isAdmin = false,
  isImsManager = false,
  embedded = false,
  variant,
  onClose,
  onApprove,
  onReject,
  onSchedule,
  onCancel,
  onDispatch,
}: STRDetailsBodyProps) {
  const [previewImage, setPreviewImage] = useState<{ title: string; src: string } | null>(null);

  if (!request) return null;

  const hasScheduledTransfer = request.transfers?.some((t) => t.status === "Scheduled") ?? false;
  const isFullyScheduledOrDispatched =
    request.status === "Scheduled" || request.status === "Dispatched" || hasScheduledTransfer;
  const displayStatus = hasScheduledTransfer && request.status === "Approved" ? "Scheduled" : request.status;
  const requesterName = resolveStaffName(request.requestedBy) || request.requestedBy;
  const totalRequestedQty = (request.items || []).reduce((sum, i) => sum + Number(i.requestedQuantity || 0), 0);

  const showLogistics = Boolean(
    (request.status === "Scheduled" ||
      request.status === "Dispatched" ||
      request.status === "Completed" ||
      hasScheduledTransfer) &&
      request.transfers &&
      request.transfers.length > 0
  );

  let scheduledTransfer = null;
  let schedMeta: Record<string, string | number | null | undefined> = {};
  let dispatchMeta: Record<string, string | number | null | undefined> = {};
  if (showLogistics) {
    scheduledTransfer =
      request.transfers?.find(
        (t) => t.status === "Completed" || t.status === "Dispatched" || t.status === "Scheduled"
      ) || request.transfers?.[0];
    if (scheduledTransfer?.notes) {
      const notesParts = scheduledTransfer.notes.split(" | ");
      for (const part of notesParts) {
        try {
          const p = JSON.parse(part);
          if (p.transportProvider || p.plateNumber || p.driverName || p.attachmentData || p.attachmentName) {
            schedMeta = { ...schedMeta, ...p };
          }
          if (p.actualDispatchDate || p.proofDataUrl || p.proofFileName || p.releasedBy) {
            dispatchMeta = { ...dispatchMeta, ...p };
          }
        } catch {
          // ignore non-json note parts
        }
      }
    }
  }

  const bookingProofSrc = String(scheduledTransfer?.proofOfReceipt || schedMeta.attachmentData || "");
  const dispatchProofSrc = String(dispatchMeta.proofDataUrl || "");
  const isNegativeStatus = request.status === "Cancelled" || request.status === "Rejected";

  const actionButtons = (
    <div className="flex flex-wrap items-center gap-2">
      {isAdmin ? (
        <>
          {request.status === "Pending Approval" && onReject && (
            <Button
              type="button"
              variant="outline"
              onClick={() => onReject(request)}
              className="rounded-control border border-border bg-surface px-4 h-9 type-label-button text-destructive hover:bg-notice-danger-bg shadow-none transition-colors cursor-pointer"
            >
              Reject request
            </Button>
          )}
          {request.status === "Pending Approval" && onApprove && (
            <Button
              type="button"
              onClick={() => onApprove(request)}
              className="rounded-control bg-primary text-on-brand px-4 h-9 type-label-button hover:bg-primary-hover shadow-none transition-colors cursor-pointer"
            >
              Approve request
            </Button>
          )}
        </>
      ) : (
        <>
          {!isFullyScheduledOrDispatched &&
            (request.status === "Pending Approval" || request.status === "Approved") &&
            (isImsManager || !isAdmin) &&
            onCancel && (
              <Button
                type="button"
                variant="outline"
                onClick={() => onCancel(request)}
                className="rounded-control border border-border bg-surface px-4 h-9 type-label-button text-destructive hover:bg-notice-danger-bg shadow-none transition-colors cursor-pointer"
              >
                Cancel request
              </Button>
            )}

          {hasScheduledTransfer && onDispatch && (
            <Button
              type="button"
              onClick={() => onDispatch(request)}
              className="rounded-control bg-primary text-on-brand px-4 h-9 type-label-button hover:bg-primary-hover shadow-none transition-colors cursor-pointer"
            >
              Dispatch transfer
            </Button>
          )}

          {!isFullyScheduledOrDispatched && request.status === "Approved" && onSchedule && (
            <Button
              type="button"
              onClick={() => onSchedule(request)}
              className="rounded-control bg-primary text-on-brand px-4 h-9 type-label-button hover:bg-primary-hover shadow-none transition-colors cursor-pointer"
            >
              Schedule transfer
            </Button>
          )}
        </>
      )}

      <Button
        type="button"
        variant={
          (isAdmin && request.status === "Pending Approval") ||
          hasScheduledTransfer ||
          (!isAdmin && !isFullyScheduledOrDispatched && request.status === "Approved")
            ? "outline"
            : "default"
        }
        onClick={onClose}
        className={
          (isAdmin && request.status === "Pending Approval") ||
          hasScheduledTransfer ||
          (!isAdmin && !isFullyScheduledOrDispatched && request.status === "Approved")
            ? "rounded-control border border-border bg-surface px-4 h-9 type-label-button text-ink hover:bg-subtle shadow-none transition-colors cursor-pointer"
            : "rounded-control bg-primary text-on-brand px-5 h-9 type-label-button hover:bg-primary-hover shadow-none transition-colors cursor-pointer"
        }
      >
        Close
      </Button>
    </div>
  );

  const mainContent = (
    <div
      className={
        variant === "page"
          ? `grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_300px] 2xl:grid-cols-[minmax(0,1fr)_340px] gap-6 ${
              showLogistics ? "items-start" : "items-stretch"
            }`
          : "space-y-4"
      }
    >
      {/* Left Column */}
      <div className={showLogistics ? "min-w-0 space-y-6" : "min-w-0 flex flex-col gap-6"}>
        {/* Review / Approval / Rejection Status Banner */}
        {request.reviewedBy ? (
          <div
            className={`rounded-inner px-3.5 py-2.5 flex items-start gap-2.5 type-body-secondary ${
              isNegativeStatus
                ? "bg-notice-danger-bg border border-notice-danger-border text-notice-danger-text"
                : "bg-status-green-bg text-status-green-fg"
            }`}
          >
            {isNegativeStatus ? (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-destructive" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <div className="min-w-0 flex-1">
              <span>
                {request.status === "Rejected"
                  ? "Rejected by"
                  : request.status === "Approved" ||
                    request.status === "Scheduled" ||
                    request.status === "Dispatched" ||
                    request.status === "Completed"
                  ? "Approved by"
                  : "Reviewed by"}{" "}
                <span className="font-medium">
                  {resolveStaffName(request.reviewedBy) || request.reviewedBy}
                </span>
                {request.reviewedAt ? ` on ${formatDateDisplay(request.reviewedAt)}` : ""}
              </span>
              {request.adminNotes && (
                <span className="ml-1.5">— &ldquo;{request.adminNotes}&rdquo;</span>
              )}
            </div>
          </div>
        ) : isNegativeStatus ? (
          <div className="rounded-inner border border-notice-danger-border bg-notice-danger-bg px-3.5 py-2.5 flex items-start gap-2.5 type-body-secondary text-notice-danger-text">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-destructive" />
            <div className="min-w-0 flex-1">
              <span className="font-medium">
                {request.status === "Cancelled" ? "Cancellation reason:" : "Rejection reason:"}
              </span>{" "}
              <span>{request.adminNotes || "No rejection or cancellation reason recorded."}</span>
            </div>
          </div>
        ) : null}

        {/* Section 1: Request details */}
        <div className={`rounded-card border border-border bg-surface p-6 space-y-5 ${showLogistics ? "" : "flex-1"}`}>
          <h2 className="type-subsection text-ink">Request details</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-4">
            <div>
              <label className="mb-1.5 block type-label-field text-ink-strong">Destination branch</label>
              <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary truncate">
                {request.toLocationName || "—"}
              </div>
            </div>
            <div>
              <label className="mb-1.5 block type-label-field text-ink-strong">Requested by</label>
              <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary truncate">
                {requesterName || "—"}
              </div>
            </div>
            <div>
              <label className="mb-1.5 block type-label-field text-ink-strong">Request date</label>
              <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary">
                {formatDateDisplay(request.requestDate)}
              </div>
            </div>
            <div>
              <label className="mb-1.5 block type-label-field text-ink-strong">Required date</label>
              <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary">
                {formatDateDisplay(request.requiredDate)}
              </div>
            </div>
            <div>
              <label className="mb-1.5 block type-label-field text-ink-strong">Priority</label>
              <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary truncate">
                {request.priority || "Medium"}
              </div>
            </div>
            <div>
              <label className="mb-1.5 block type-label-field text-ink-strong">Reason</label>
              <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary truncate">
                {request.reason || "Branch Replenishment"}
              </div>
            </div>
          </div>
        </div>

        {/* Section 2: Transportation & driver details + proofs */}
        {showLogistics && scheduledTransfer && (
          <div className="rounded-card border border-border bg-surface p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <h2 className="type-subsection text-ink">Transportation &amp; driver details</h2>
                <p className="type-caption text-ink-muted">
                  Scheduled courier, driver, and uploaded proof attachments.
                </p>
              </div>
              <StatusBadge status={scheduledTransfer.status || "Scheduled"} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-4">
              <div>
                <label className="mb-1.5 block type-label-field text-ink-strong">Transport provider</label>
                <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary truncate">
                  {String(schedMeta.transportProvider || scheduledTransfer.courierName || "—")}
                </div>
              </div>
              <div>
                <label className="mb-1.5 block type-label-field text-ink-strong">Vehicle type &amp; plate</label>
                <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary truncate">
                  {schedMeta.vehicleType ? `${schedMeta.vehicleType} · ` : ""}
                  {String(schedMeta.plateNumber || scheduledTransfer.vehiclePlate || "—")}
                </div>
              </div>
              <div>
                <label className="mb-1.5 block type-label-field text-ink-strong">Driver &amp; contact</label>
                <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary truncate">
                  {String(schedMeta.driverName || scheduledTransfer.driverName || "—")}
                  {schedMeta.driverContact ? ` · ${schedMeta.driverContact}` : ""}
                </div>
              </div>
              <div>
                <label className="mb-1.5 block type-label-field text-ink-strong">Booking ref &amp; fee</label>
                <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary truncate">
                  {schedMeta.bookingReference && schedMeta.transferFee
                    ? `${schedMeta.bookingReference} · ₱${Number(schedMeta.transferFee).toLocaleString()}`
                    : schedMeta.bookingReference
                    ? String(schedMeta.bookingReference)
                    : schedMeta.transferFee
                    ? `₱${Number(schedMeta.transferFee).toLocaleString()}`
                    : "—"}
                </div>
              </div>
            </div>

            {schedMeta.remarks && (
              <p className="type-body-secondary text-ink-secondary pt-2 border-t border-divider">
                <span className="font-medium text-ink">Logistics instructions:</span> {String(schedMeta.remarks)}
              </p>
            )}

            {(bookingProofSrc || dispatchProofSrc) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                {bookingProofSrc && (
                  <TransferProofThumbnail
                    rawSrc={bookingProofSrc}
                    title="Booking receipt"
                    subtitle={String(schedMeta.attachmentName || "Uploaded when scheduling transfer")}
                    onPreview={setPreviewImage}
                    size="small"
                  />
                )}
                {dispatchProofSrc && (
                  <TransferProofThumbnail
                    rawSrc={dispatchProofSrc}
                    title="Dispatch proof"
                    subtitle={String(dispatchMeta.proofFileName || "Uploaded upon transfer departure")}
                    onPreview={setPreviewImage}
                    size="small"
                  />
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right Column: Sticky Transfer Summary (Page Mode) */}
      {variant === "page" && (
        <div className="space-y-6 xl:sticky xl:top-5">
          <div className="rounded-card border border-border bg-surface p-6 space-y-4">
            <h2 className="type-subsection text-ink">Transfer summary</h2>

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3 type-body-secondary">
                <span className="text-ink-muted">Request No.</span>
                <span className="font-medium text-ink tabular-nums">{request.requestNumber}</span>
              </div>
              <div className="flex items-center justify-between gap-3 type-body-secondary">
                <span className="text-ink-muted">Status</span>
                <StatusBadge status={displayStatus} />
              </div>
              <div className="flex items-start justify-between gap-3 type-body-secondary">
                <span className="text-ink-muted shrink-0">Destination</span>
                <span className="font-medium text-ink text-right break-words">
                  {request.toLocationName || "—"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 type-body-secondary">
                <span className="text-ink-muted">Requested By</span>
                <span className="font-medium text-ink truncate max-w-[160px]">{requesterName}</span>
              </div>
              <div className="flex items-center justify-between gap-3 type-body-secondary">
                <span className="text-ink-muted">Request Date</span>
                <span className="font-medium text-ink">{formatDateDisplay(request.requestDate)}</span>
              </div>
              <div className="flex items-center justify-between gap-3 type-body-secondary">
                <span className="text-ink-muted">Required Date</span>
                <span className="font-medium text-ink">{formatDateDisplay(request.requiredDate)}</span>
              </div>
              <div className="flex items-center justify-between gap-3 type-body-secondary">
                <span className="text-ink-muted">Priority</span>
                <span className="font-medium text-ink">{request.priority || "Medium"}</span>
              </div>
              <div className="flex items-start justify-between gap-3 type-body-secondary">
                <span className="text-ink-muted shrink-0">Reason</span>
                <span className="font-medium text-ink text-right break-words">
                  {request.reason || "Branch Replenishment"}
                </span>
              </div>
            </div>

            <div className="border-t border-divider pt-3.5 flex items-center justify-between gap-3">
              <span className="type-subsection text-ink">Total requested</span>
              <span className="type-card-title text-primary tabular-nums">
                {totalRequestedQty.toLocaleString()} {totalRequestedQty === 1 ? "unit" : "units"}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Section 3: Requested finished products (Full-width across both columns in page mode) */}
      <div className={variant === "page" ? "xl:col-span-2 rounded-card border border-border bg-surface p-6 space-y-4" : "rounded-card border border-border bg-surface p-6 space-y-4"}>
          <div className="space-y-0.5">
            <h2 className="type-subsection text-ink">
              Requested finished products ({request.items?.length || 0})
            </h2>
            <p className="type-caption text-ink-muted">
              Assigned FEFO lots and commissary stock status.
            </p>
          </div>

          <div className="overflow-x-auto custom-scrollbar">
            <table className="w-full text-left border-collapse">
              <thead className="border-b border-divider">
                <tr className="whitespace-nowrap">
                  <th className="pb-2.5 pr-3 type-caption font-medium text-ink-muted">Product</th>
                  <th className="pb-2.5 px-2 text-right type-caption font-medium text-ink-muted">Requested Quantity</th>
                  <th className="pb-2.5 px-2 text-right type-caption font-medium text-ink-muted">Commissary</th>
                  <th className="pb-2.5 px-2 type-caption font-medium text-ink-muted">Lot</th>
                  <th className="pb-2.5 px-2 type-caption font-medium text-ink-muted">Expiry date</th>
                  <th className="pb-2.5 pl-2 text-right type-caption font-medium text-ink-muted">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-divider">
                {request.items?.map((item, idx) => (
                  <tr key={idx} className="align-middle">
                    <td className="py-2.5 pr-3">
                      <div className="type-body font-medium text-ink">{item.productName}</div>
                      <div className="type-caption text-ink-muted">
                        {[item.variant || "Standard", item.sku].filter(Boolean).join(" · ")}
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-right type-body font-medium text-ink tabular-nums whitespace-nowrap">
                      {item.requestedQuantity}
                    </td>
                    <td className="py-2.5 px-2 text-right type-body text-ink tabular-nums whitespace-nowrap">
                      {item.availableQuantity}
                    </td>
                    <td className="py-2.5 px-2 whitespace-nowrap">
                      {item.suggestedLots && item.suggestedLots.length > 0 ? (
                        <div className="space-y-1">
                          {item.suggestedLots.map((sl, slIdx) => (
                            <div key={slIdx} className="type-body-secondary text-ink-secondary">
                              {sl.lotCode ? sl.lotCode.replace(/^FG-/i, "") : "—"}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <span className="type-body-secondary text-ink-muted">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-2 whitespace-nowrap">
                      {item.suggestedLots && item.suggestedLots.length > 0 ? (
                        <div className="space-y-1">
                          {item.suggestedLots.map((sl, slIdx) => (
                            <div key={slIdx} className="type-body-secondary text-ink">
                              {sl.expiryDate ? formatDateDisplay(sl.expiryDate) : "No expiry"}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <span className="type-body-secondary text-ink-muted">—</span>
                      )}
                    </td>
                    <td className="py-2.5 pl-2 text-right whitespace-nowrap">
                      {item.isInsufficient ? (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-pill bg-status-red-bg text-status-red-fg type-caption font-medium">
                          Shortage
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-pill bg-status-green-bg text-status-green-fg type-caption font-medium">
                          In stock
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
      </div>
    </div>
  );

  const lightbox = previewImage && (
    <div
      onClick={() => setPreviewImage(null)}
      className="font-sans fixed inset-0 z-[300] bg-scrim flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-surface text-ink rounded-modal max-w-2xl w-full border border-border p-4 space-y-3 shadow-modal animate-in fade-in zoom-in-95"
      >
        <div className="flex items-center justify-between border-b border-topbar pb-2.5">
          <h5 className="type-subsection text-ink truncate pr-4">{previewImage.title}</h5>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setPreviewImage(null)}
            className="h-8 px-3 rounded-control border-border bg-surface type-label-button-sm text-ink hover:bg-subtle shadow-none cursor-pointer"
          >
            Close
          </Button>
        </div>
        <div className="flex items-center justify-center bg-page rounded-control p-2 max-h-[70vh] overflow-auto">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={previewImage.src}
            alt={previewImage.title}
            className="max-h-[65vh] max-w-full object-contain rounded-control"
          />
        </div>
      </div>
    </div>
  );

  if (variant === "page") {
    return (
      <>
        <div
          className={
            embedded
              ? "space-y-6 pb-12 animate-page-in text-ink"
              : "page-container px-4 sm:px-8 w-full space-y-6 pb-12 animate-page-in text-ink"
          }
        >
          {/* Page Header with Top-Right Role/Status Actions */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="type-page-title text-ink tabular-nums">{request.requestNumber}</h1>
                <StatusBadge status={displayStatus} />
                {request.branchRequestNumber && (
                  <span className="px-2.5 py-0.5 rounded-pill bg-status-purple-bg text-primary type-caption font-medium">
                    POS: {request.branchRequestNumber}
                  </span>
                )}
              </div>
              <p className="type-body text-ink-muted">
                To {request.toLocationName} · requested by {requesterName} ·{" "}
                {formatDateDisplay(request.requestDate)}
              </p>
            </div>

            <div className="shrink-0">{actionButtons}</div>
          </div>

          {mainContent}
        </div>
        {lightbox}
      </>
    );
  }

  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden text-ink">
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5 space-y-4">
          {mainContent}
        </div>

        {/* Pinned #fafafa Footer Bar (Modal Mode) */}
        <div className="shrink-0 bg-page border-t border-topbar px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <p className="type-caption text-ink-muted">
            Read-only transfer details · actions reflect your role and request status.
          </p>
          {actionButtons}
        </div>
      </div>
      {lightbox}
    </>
  );
}

/**
 * Full-page Stock Transfer Request Details view matching PR / GRN / Stock-In.
 */
export function STRDetailsView(props: STRDetailsViewProps) {
  return <STRDetailsBody {...props} variant="page" />;
}

/**
 * Backward-compatible modal wrapper for standalone modal callers or tests.
 */
export function STRDetailsModal({
  request,
  open,
  isAdmin = false,
  isImsManager = false,
  onClose,
  onApprove,
  onReject,
  onSchedule,
  onCancel,
  onDispatch,
}: STRDetailsModalProps) {
  if (!open || !request) return null;

  const hasScheduledTransfer = request.transfers?.some((t) => t.status === "Scheduled") ?? false;
  const displayStatus = hasScheduledTransfer && request.status === "Approved" ? "Scheduled" : request.status;
  const requesterName = resolveStaffName(request.requestedBy) || request.requestedBy;

  return (
    <ModalWrapper
      open={open}
      title={request.requestNumber}
      titleBadge={
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={displayStatus} />
          {request.branchRequestNumber && (
            <span className="px-2.5 py-0.5 rounded-pill bg-status-purple-bg text-primary type-caption font-medium">
              POS: {request.branchRequestNumber}
            </span>
          )}
        </div>
      }
      subtitle={`To ${request.toLocationName} · requested by ${requesterName} · ${formatDateDisplay(request.requestDate)}`}
      onClose={onClose}
      confirmOnClose={false}
      maxWidthPx={960}
      bodyClassName="flex min-h-0 flex-1 flex-col overflow-hidden"
    >
      <STRDetailsBody
        request={request}
        isAdmin={isAdmin}
        isImsManager={isImsManager}
        variant="modal"
        onClose={onClose}
        onApprove={onApprove ? (req) => { onClose(); onApprove(req); } : undefined}
        onReject={onReject ? (req) => { onClose(); onReject(req); } : undefined}
        onSchedule={onSchedule ? (req) => { onClose(); onSchedule(req); } : undefined}
        onCancel={onCancel ? (req) => { onClose(); onCancel(req); } : undefined}
        onDispatch={onDispatch ? (req, tid) => { onClose(); onDispatch(req, tid); } : undefined}
      />
    </ModalWrapper>
  );
}
