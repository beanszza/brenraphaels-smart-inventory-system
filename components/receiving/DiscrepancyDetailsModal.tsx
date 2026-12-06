"use client";

import { receiving } from "@/lib/receiving/client";

import React, { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import ActionConfirmModal from "@/components/shared/ActionConfirmModal";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Discrepancy } from "./types";
import { HR_EMPLOYEES } from "@/lib/employees";

interface DiscrepancyDetailsViewProps {
  discrepancy: Discrepancy | null;
  onClose: () => void;
  onResolved: () => void;
}

const RESOLUTION_LABELS: Record<string, string> = {
  NewDelivery: "Wait for Next Delivery",
  CloseRemaining: "Close Remaining",
  LossReport: "Loss Report",
  ReturnToSupplier: "Return to Supplier",
  KeepWithCredit: "Keep (With Credit)",
  KeepOpen: "Keep Open",
};

function formatResolutionType(type?: string | null): string {
  if (!type) return "Resolved";
  return RESOLUTION_LABELS[type] || type.replace(/([a-z])([A-Z])/g, "$1 $2");
}

function formatDiscrepancyType(type?: string | null): string {
  if (type === "PartialShort" || type === "Short") return "Partial / Short Delivery";
  if (type === "OverSupply" || type === "Over") return "Over Supply";
  return "Rejected in QA";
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

export function DiscrepancyDetailsView({
  discrepancy,
  onClose,
  onResolved,
}: DiscrepancyDetailsViewProps) {
  const [activeForm, setActiveForm] = useState<"none" | "loss" | "rtv">("none");

  // Loss Report form state
  const [lossReason, setLossReason] = useState("");
  const [lossNotes, setLossNotes] = useState("");
  const [lossAuthorisedBy, setLossAuthorisedBy] = useState("Warehouse QA Manager");

  // RTV form state
  const [rtvReason, setRtvReason] = useState("");
  const [rtvCarrier, setRtvCarrier] = useState("");
  const [rtvNotes, setRtvNotes] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    kind: "direct" | "loss" | "rtv";
    resolutionType?: string;
    defaultNotes?: string;
    title: string;
    description: string;
    confirmText: string;
  } | null>(null);

  useEffect(() => {
    setActiveForm("none");
    setLossReason("");
    setLossNotes("");
    setLossAuthorisedBy("Warehouse QA Manager");
    setRtvReason("");
    setRtvCarrier("");
    setRtvNotes("");
    setError(null);
    setPendingConfirm(null);
  }, [discrepancy?.discrepancyId]);

  if (!discrepancy) return null;

  const isResolved = discrepancy.status === "Resolved" || discrepancy.status === "Closed";
  const isShort = discrepancy.discrepancyType === "PartialShort" || discrepancy.discrepancyType === "Short";
  const isOver = discrepancy.discrepancyType === "OverSupply" || discrepancy.discrepancyType === "Over";
  const isRejected = discrepancy.discrepancyType === "Rejected";

  const handleResolveDirect = async (type: string, defaultNotes: string) => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await receiving.resolveDiscrepancy(discrepancy.discrepancyId, {
        resolutionType: type,
        resolutionNotes: defaultNotes,
      });
      if (res.data?.success) {
        onResolved();
        onClose();
      } else {
        setError(res.data?.message || "Failed to resolve discrepancy.");
      }
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } }; message?: string };
      setError(e.response?.data?.message || e.message || "Failed to resolve discrepancy.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateLossReport = async () => {
    if (!lossReason.trim()) {
      setError("Please state the reason for writing off as a loss.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await receiving.resolveAsLoss(discrepancy.discrepancyId, {
        reason: lossReason.trim(),
        notes: lossNotes.trim() || undefined,
        authorisedBy: lossAuthorisedBy.trim() || undefined,
      });
      if (res.data?.success) {
        onResolved();
        onClose();
      } else {
        setError(res.data?.message || "Failed to create Loss Report.");
      }
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } }; message?: string };
      setError(e.response?.data?.message || e.message || "Failed to create Loss Report.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateRtv = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await receiving.resolveAsReturn(discrepancy.discrepancyId, {
        reason: rtvReason.trim() || `Return arising from Discrepancy ${discrepancy.discrepancyNumber}`,
        carrier: rtvCarrier.trim() || undefined,
        notes: rtvNotes.trim() || undefined,
      });
      if (res.data?.success) {
        onResolved();
        onClose();
      } else {
        setError(res.data?.message || "Failed to create Return to Supplier.");
      }
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } }; message?: string };
      setError(e.response?.data?.message || e.message || "Failed to create Return to Supplier.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 pb-12 animate-page-in">
      {/* Page Title, Status Badge & Top-Right Actions (matching GrnDetailsView) */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="type-page-title text-ink tabular-nums">{discrepancy.discrepancyNumber}</h1>
            <StatusBadge status={discrepancy.status} />
          </div>
          <p className="type-body text-ink-muted">
            {formatDiscrepancyType(discrepancy.discrepancyType)}
            {discrepancy.grnNumber ? ` · ${discrepancy.grnNumber}` : ""}
            {discrepancy.supplierName ? ` · ${discrepancy.supplierName}` : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!isResolved && activeForm === "none" && (
            <>
              {isShort && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={submitting}
                    onClick={() =>
                      setPendingConfirm({
                        kind: "direct",
                        resolutionType: "NewDelivery",
                        defaultNotes: "Supplier notified to deliver remaining shortage on next shipment.",
                        title: "Wait for Next Delivery",
                        description: `Are you sure you want to mark discrepancy ${discrepancy.discrepancyNumber} as awaiting the remaining ${discrepancy.discrepancyQuantity.toLocaleString()} units on the next supplier delivery?`,
                        confirmText: "Confirm Resolution",
                      })
                    }
                    className="rounded-control border border-border bg-surface px-4 h-9 type-label-button text-ink hover:bg-subtle shadow-none cursor-pointer"
                  >
                    Wait for Next Delivery
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={submitting}
                    onClick={() =>
                      setPendingConfirm({
                        kind: "direct",
                        resolutionType: "CloseRemaining",
                        defaultNotes: "Accepted partial delivery. Remaining shortage is closed and not expected.",
                        title: "Close Remaining Shortage",
                        description: `Are you sure you want to accept this partial delivery and close the remaining shortage of ${discrepancy.discrepancyQuantity.toLocaleString()} units for ${discrepancy.itemName}?`,
                        confirmText: "Confirm & Close",
                      })
                    }
                    className="rounded-control border border-border bg-surface px-4 h-9 type-label-button text-ink hover:bg-subtle shadow-none cursor-pointer"
                  >
                    Close Remaining
                  </Button>
                  <Button
                    type="button"
                    disabled={submitting}
                    onClick={() => setActiveForm("loss")}
                    className="rounded-control bg-primary text-on-brand px-4 h-9 type-label-button hover:bg-primary-hover shadow-none cursor-pointer"
                  >
                    Create Loss Report
                  </Button>
                </>
              )}

              {isRejected && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={submitting}
                    onClick={() =>
                      setPendingConfirm({
                        kind: "direct",
                        resolutionType: "NewDelivery",
                        defaultNotes: "Supplier notified to deliver replacement units on next shipment.",
                        title: "Wait for Replacement Delivery",
                        description: `Are you sure you want to resolve discrepancy ${discrepancy.discrepancyNumber} by awaiting ${discrepancy.discrepancyQuantity.toLocaleString()} replacement units on the next shipment?`,
                        confirmText: "Confirm Resolution",
                      })
                    }
                    className="rounded-control border border-border bg-surface px-4 h-9 type-label-button text-ink hover:bg-subtle shadow-none cursor-pointer"
                  >
                    Wait for Replacement Delivery
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={submitting}
                    onClick={() => setActiveForm("loss")}
                    className="rounded-control border border-border bg-surface px-4 h-9 type-label-button text-ink hover:bg-subtle shadow-none cursor-pointer"
                  >
                    Create Loss Report
                  </Button>
                  <Button
                    type="button"
                    disabled={submitting}
                    onClick={() => setActiveForm("rtv")}
                    className="rounded-control bg-primary text-on-brand px-4 h-9 type-label-button hover:bg-primary-hover shadow-none cursor-pointer"
                  >
                    Request Return to Supplier
                  </Button>
                </>
              )}

              {isOver && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={submitting}
                    onClick={() =>
                      setPendingConfirm({
                        kind: "direct",
                        resolutionType: "KeepWithCredit",
                        defaultNotes: "Accepted excess inventory; credit note or adjusted invoice applied.",
                        title: "Keep Oversupply (With Credit Note)",
                        description: `Are you sure you want to keep the excess ${discrepancy.discrepancyQuantity.toLocaleString()} units of ${discrepancy.itemName} with a supplier credit note or invoice adjustment?`,
                        confirmText: "Confirm Resolution",
                      })
                    }
                    className="rounded-control border border-border bg-surface px-4 h-9 type-label-button text-ink hover:bg-subtle shadow-none cursor-pointer"
                  >
                    Keep (With Credit Note)
                  </Button>
                  <Button
                    type="button"
                    disabled={submitting}
                    onClick={() => setActiveForm("rtv")}
                    className="rounded-control bg-primary text-on-brand px-4 h-9 type-label-button hover:bg-primary-hover shadow-none cursor-pointer"
                  >
                    Request Return to Supplier
                  </Button>
                </>
              )}
            </>
          )}

          <Button
            type="button"
            variant={isResolved ? "default" : "outline"}
            onClick={onClose}
            disabled={submitting}
            className={
              isResolved
                ? "rounded-control bg-primary text-on-brand px-5 h-9 type-label-button hover:bg-primary-hover shadow-none cursor-pointer"
                : "rounded-control border border-border bg-surface px-4 h-9 type-label-button text-ink hover:bg-subtle shadow-none cursor-pointer"
            }
          >
            Close
          </Button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-control border border-notice-danger-border bg-notice-danger-bg text-notice-danger-text type-body p-3"
        >
          {error}
        </div>
      )}

      {/* Main 2-Column Layout (matching GrnDetailsView) */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_300px] 2xl:grid-cols-[minmax(0,1fr)_360px] gap-6 items-start">
        {/* Left Column */}
        <div className="min-w-0 space-y-6">
          {/* Card 1: Discrepancy details */}
          <div className="rounded-card border border-border bg-surface p-6 space-y-5">
            <h2 className="type-subsection text-ink">Discrepancy details</h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-4 items-end">
              <div>
                <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                  Discrepancy No.
                </label>
                <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary select-all tabular-nums">
                  {discrepancy.discrepancyNumber}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                  Discrepancy Type
                </label>
                <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary">
                  {formatDiscrepancyType(discrepancy.discrepancyType)}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                  Goods Receipt Note No.
                </label>
                <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary tabular-nums">
                  {discrepancy.grnNumber || "—"}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                  Purchase Order No.
                </label>
                <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary tabular-nums">
                  {discrepancy.poNumber || "—"}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                  Delivery No.
                </label>
                <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary tabular-nums">
                  {discrepancy.deliveryNumber || "—"}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                  Supplier
                </label>
                <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary truncate">
                  {discrepancy.supplierName || "—"}
                </div>
              </div>
            </div>
          </div>

          {/* Card 2: Affected item & quantity variance */}
          <div className="rounded-card border border-border bg-surface p-6 space-y-4">
            <h2 className="type-subsection text-ink">Item variance</h2>

            <div className="overflow-x-auto custom-scrollbar">
              <table className="w-full border-collapse type-body-secondary">
                <thead>
                  <tr className="border-b border-divider">
                    <th className="pb-2.5 pt-1 pr-2 text-left type-table-header text-ink-muted font-medium whitespace-nowrap">
                      Item
                    </th>
                    <th className="pb-2.5 pt-1 px-2 text-right type-table-header text-ink-muted font-medium whitespace-nowrap">
                      Ordered
                    </th>
                    <th className="pb-2.5 pt-1 px-2 text-right type-table-header text-ink-muted font-medium whitespace-nowrap">
                      Received
                    </th>
                    <th className="pb-2.5 pt-1 pl-2 text-right type-table-header text-ink-muted font-medium whitespace-nowrap">
                      Variance
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="hover:bg-page transition-colors">
                    <td className="py-3 pr-2 font-medium text-ink">{discrepancy.itemName}</td>
                    <td className="py-3 px-2 text-right text-ink-secondary tabular-nums whitespace-nowrap">
                      {discrepancy.orderedQuantity.toLocaleString()}
                    </td>
                    <td className="py-3 px-2 text-right text-ink-secondary tabular-nums whitespace-nowrap">
                      {discrepancy.currentReceivedQty.toLocaleString()}
                    </td>
                    <td className="py-3 pl-2 text-right whitespace-nowrap">
                      <span
                        className={`inline-flex items-center rounded-pill px-2.5 py-0.5 type-badge tabular-nums ${
                          isOver
                            ? "bg-status-green-bg text-status-green-fg"
                            : "bg-status-red-bg text-status-red-fg"
                        }`}
                      >
                        {isOver ? "+" : "-"}
                        {discrepancy.discrepancyQuantity.toLocaleString()}
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Card 3: Action form (when creating Loss Report or RTV) */}
          {!isResolved && activeForm === "loss" && (
            <div className="rounded-card border border-border bg-surface p-6 space-y-5">
              <div>
                <h2 className="type-subsection text-ink">Create loss report</h2>
                <p className="type-body-secondary text-ink-muted mt-1">
                  Write off {discrepancy.discrepancyQuantity.toLocaleString()} units of {discrepancy.itemName} and record a loss report for acknowledgement.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-4">
                <div className="sm:col-span-2">
                  <label className="mb-1.5 block type-label-field text-ink-strong">
                    Reason for Write-Off *
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Supplier confirmed cannot supply balance / Goods destroyed"
                    value={lossReason}
                    onChange={(e) => setLossReason(e.target.value)}
                    className="w-full h-10 bg-surface border border-input rounded-control px-3.5 type-body-secondary text-ink placeholder:text-ink-muted focus:outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong">
                    Authorised By *
                  </label>
                  <select
                    value={lossAuthorisedBy}
                    onChange={(e) => setLossAuthorisedBy(e.target.value)}
                    className="w-full h-10 bg-surface border border-input rounded-control px-3.5 type-body-secondary text-ink focus:outline-none focus:border-primary"
                  >
                    {HR_EMPLOYEES.map((employee) => (
                      <option key={employee} value={employee}>
                        {employee}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong">
                    Additional Notes
                  </label>
                  <input
                    type="text"
                    placeholder="Optional notes or reference document"
                    value={lossNotes}
                    onChange={(e) => setLossNotes(e.target.value)}
                    className="w-full h-10 bg-surface border border-input rounded-control px-3.5 type-body-secondary text-ink placeholder:text-ink-muted focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-divider">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setActiveForm("none")}
                  disabled={submitting}
                  className="rounded-control border border-border bg-surface px-4 h-9 type-label-button text-ink hover:bg-subtle shadow-none cursor-pointer"
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    if (!lossReason.trim()) {
                      setError("Please state the reason for writing off as a loss.");
                      return;
                    }
                    setError(null);
                    setPendingConfirm({
                      kind: "loss",
                      title: "Confirm Loss Report",
                      description: `Are you sure you want to generate a Loss Report and permanently write off ${discrepancy.discrepancyQuantity.toLocaleString()} units of ${discrepancy.itemName}?`,
                      confirmText: "Confirm Loss Report",
                    });
                  }}
                  className="rounded-control bg-primary text-on-brand px-4 h-9 type-label-button hover:bg-primary-hover shadow-none cursor-pointer"
                >
                  {submitting ? "Writing Off..." : "Confirm Loss Report"}
                </Button>
              </div>
            </div>
          )}

          {!isResolved && activeForm === "rtv" && (
            <div className="rounded-card border border-border bg-surface p-6 space-y-5">
              <div>
                <h2 className="type-subsection text-ink">Request return to supplier</h2>
                <p className="type-body-secondary text-ink-muted mt-1">
                  Submit a return shipment request for {discrepancy.discrepancyQuantity.toLocaleString()} units of {discrepancy.itemName} for approval prior to dispatch.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-4">
                <div className="sm:col-span-2">
                  <label className="mb-1.5 block type-label-field text-ink-strong">
                    Reason for Return
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Failed incoming Quality Assurance specifications / Rejected lot"
                    value={rtvReason}
                    onChange={(e) => setRtvReason(e.target.value)}
                    className="w-full h-10 bg-surface border border-input rounded-control px-3.5 type-body-secondary text-ink placeholder:text-ink-muted focus:outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong">
                    Carrier / Courier (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. DHL / Supplier Pickup"
                    value={rtvCarrier}
                    onChange={(e) => setRtvCarrier(e.target.value)}
                    className="w-full h-10 bg-surface border border-input rounded-control px-3.5 type-body-secondary text-ink placeholder:text-ink-muted focus:outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong">
                    Approval Request Notes
                  </label>
                  <input
                    type="text"
                    placeholder="Notes for administrator approval or vendor RMA number"
                    value={rtvNotes}
                    onChange={(e) => setRtvNotes(e.target.value)}
                    className="w-full h-10 bg-surface border border-input rounded-control px-3.5 type-body-secondary text-ink placeholder:text-ink-muted focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-divider">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setActiveForm("none")}
                  disabled={submitting}
                  className="rounded-control border border-border bg-surface px-4 h-9 type-label-button text-ink hover:bg-subtle shadow-none cursor-pointer"
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  disabled={submitting}
                  onClick={() =>
                    setPendingConfirm({
                      kind: "rtv",
                      title: "Submit Return Request",
                      description: `Are you sure you want to submit a Return to Supplier (RTV) request for ${discrepancy.discrepancyQuantity.toLocaleString()} units of ${discrepancy.itemName} for administrator approval?`,
                      confirmText: "Confirm & Submit",
                    })
                  }
                  className="rounded-control bg-primary text-on-brand px-4 h-9 type-label-button hover:bg-primary-hover shadow-none cursor-pointer"
                >
                  {submitting ? "Submitting..." : "Submit Return Request"}
                </Button>
              </div>
            </div>
          )}

          {/* Card 3 (Resolved): Resolution record */}
          {isResolved && (
            <div className="rounded-card border border-border bg-surface p-6 space-y-5">
              <h2 className="type-subsection text-ink">Resolution details</h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-4">
                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Resolution Action
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary">
                    {formatResolutionType(discrepancy.resolutionType)}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Resolved By
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary">
                    {discrepancy.resolvedBy || "System"}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Resolved At
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary tabular-nums">
                    {discrepancy.resolvedAt ? new Date(discrepancy.resolvedAt).toLocaleString() : "—"}
                  </div>
                </div>

                {discrepancy.lossReportNumber && (
                  <div>
                    <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                      Generated Loss Report
                    </label>
                    <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary font-medium text-primary tabular-nums">
                      {discrepancy.lossReportNumber}
                    </div>
                  </div>
                )}

                {discrepancy.rtvNumber && (
                  <div>
                    <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                      Generated Return to Supplier
                    </label>
                    <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary font-medium text-primary tabular-nums">
                      {discrepancy.rtvNumber}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Summary + Notes (matching GrnDetailsView sticky rail) */}
        <div className="space-y-6 xl:sticky xl:top-5">
          <div className="rounded-card border border-border bg-surface p-6 space-y-4">
            <h2 className="type-subsection text-ink">Discrepancy summary</h2>

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3 type-body-secondary">
                <span className="text-ink-muted">Discrepancy No.</span>
                <span className="font-medium text-ink tabular-nums">{discrepancy.discrepancyNumber}</span>
              </div>
              <div className="flex items-center justify-between gap-3 type-body-secondary">
                <span className="text-ink-muted">Status</span>
                <span className="font-medium text-ink">{discrepancy.status}</span>
              </div>
              <div className="flex items-center justify-between gap-3 type-body-secondary">
                <span className="text-ink-muted">Logged Date</span>
                <span className="font-medium text-ink tabular-nums">{formatDisplayDate(discrepancy.createdAt)}</span>
              </div>
              <div className="flex items-center justify-between gap-3 type-body-secondary">
                <span className="text-ink-muted">GRN No.</span>
                <span className="font-medium text-ink tabular-nums">{discrepancy.grnNumber || "—"}</span>
              </div>
              <div className="flex items-center justify-between gap-3 type-body-secondary">
                <span className="text-ink-muted">Purchase Order</span>
                <span className="font-medium text-ink tabular-nums">{discrepancy.poNumber || "—"}</span>
              </div>
              {discrepancy.prNumber && discrepancy.prNumber !== "—" && (
                <div className="flex items-center justify-between gap-3 type-body-secondary">
                  <span className="text-ink-muted">Requisition</span>
                  <span className="font-medium text-ink tabular-nums">{discrepancy.prNumber}</span>
                </div>
              )}
              <div className="flex items-start justify-between gap-3 type-body-secondary">
                <span className="text-ink-muted shrink-0">Supplier</span>
                <span className="font-medium text-ink text-right break-words">
                  {discrepancy.supplierName || "—"}
                </span>
              </div>
            </div>
          </div>

          <div className="rounded-card border border-border bg-surface p-6 space-y-3">
            <h2 className="type-subsection text-ink">Notes</h2>
            <div
              className={`w-full rounded-control border border-input bg-page px-3.5 py-2.5 type-body-secondary leading-relaxed whitespace-pre-wrap ${
                discrepancy.resolutionNotes?.trim() ? "text-ink" : "text-ink-muted"
              }`}
            >
              {discrepancy.resolutionNotes?.trim() || "No notes recorded for this discrepancy."}
            </div>
          </div>
        </div>
      </div>

      {/* Confirmation Modal (for action confirmation only) */}
      <ActionConfirmModal
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title || "Confirm Action"}
        subtitle={`Discrepancy No: ${discrepancy.discrepancyNumber} · GRN No: ${discrepancy.grnNumber}`}
        description={pendingConfirm?.description || ""}
        confirmText={pendingConfirm?.confirmText || "Confirm"}
        loading={submitting}
        loadingText="Processing..."
        onConfirm={async () => {
          if (!pendingConfirm) return;
          if (pendingConfirm.kind === "direct" && pendingConfirm.resolutionType) {
            await handleResolveDirect(pendingConfirm.resolutionType, pendingConfirm.defaultNotes || "");
          } else if (pendingConfirm.kind === "loss") {
            await handleCreateLossReport();
          } else if (pendingConfirm.kind === "rtv") {
            await handleCreateRtv();
          }
          setPendingConfirm(null);
        }}
        onClose={() => setPendingConfirm(null)}
      />
    </div>
  );
}

export default DiscrepancyDetailsView;
