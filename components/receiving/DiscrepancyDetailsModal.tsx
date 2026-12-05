"use client";

import { receiving } from "@/lib/receiving/client";

import React, { useEffect, useState } from "react";
import ModalWrapper from "@/components/resources-suppliers/ModalWrapper";
import { ModalNativeCloseButton } from "@/components/shared/ModalCloseContext";
import ActionConfirmModal from "@/components/shared/ActionConfirmModal";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Discrepancy } from "./types";
import { HR_EMPLOYEES } from "@/lib/employees";

interface DiscrepancyDetailsModalProps {
  discrepancy: Discrepancy | null;
  open: boolean;
  onClose: () => void;
  onResolved: () => void;
}

export default function DiscrepancyDetailsModal({
  discrepancy,
  open,
  onClose,
  onResolved,
}: DiscrepancyDetailsModalProps) {
  const [activeForm, setActiveForm] = useState<"none" | "loss" | "rtv" | "resolve">("none");
  const [resolutionNotes, setResolutionNotes] = useState("");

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
    setResolutionNotes("");
    setLossReason("");
    setLossNotes("");
    setLossAuthorisedBy("Warehouse QA Manager");
    setRtvReason("");
    setRtvCarrier("");
    setRtvNotes("");
    setError(null);
    setPendingConfirm(null);
  }, [open, discrepancy?.discrepancyId]);

  if (!discrepancy) return null;

  const isResolved = discrepancy.status === "Resolved" || discrepancy.status === "Closed";

  const handleResolveDirect = async (type: string, defaultNotes: string) => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await receiving.resolveDiscrepancy(discrepancy.discrepancyId, {
        resolutionType: type,
        resolutionNotes: resolutionNotes || defaultNotes,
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
    <ModalWrapper
      open={open}
      title={discrepancy.discrepancyNumber}
      titleBadge={<StatusBadge status={discrepancy.status} />}
      subtitle={
        discrepancy.discrepancyType === "PartialShort"
          ? "Partial / Short Delivery"
          : discrepancy.discrepancyType === "OverSupply"
          ? "Over Supply"
          : "Rejected in QA"
      }
      onClose={onClose}
      size="max-w-[640px]"
      confirmOnClose={!isResolved && activeForm !== "none"}
    >
      <div className="space-y-5 text-ink">
        {error && (
          <div role="alert" className="rounded-control border border-badge-danger-border bg-badge-danger-bg px-3.5 py-2.5 type-caption text-badge-danger-text">
            {error}
          </div>
        )}

        {/* Traceability */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-3.5 pb-4 border-b border-divider">
          <div>
            <div className="type-caption text-ink-muted">Goods Receipt Note</div>
            <div className="type-body font-medium text-ink mt-0.5 tabular-nums">{discrepancy.grnNumber}</div>
          </div>
          <div>
            <div className="type-caption text-ink-muted">Purchase Order</div>
            <div className="type-body font-medium text-ink mt-0.5 tabular-nums">{discrepancy.poNumber}</div>
          </div>
          {discrepancy.deliveryNumber && (
            <div>
              <div className="type-caption text-ink-muted">Delivery</div>
              <div className="type-body font-medium text-ink mt-0.5 tabular-nums">{discrepancy.deliveryNumber}</div>
            </div>
          )}
          {discrepancy.prNumber && discrepancy.prNumber !== "—" && (
            <div>
              <div className="type-caption text-ink-muted">Requisition</div>
              <div className="type-body font-medium text-ink mt-0.5 tabular-nums">{discrepancy.prNumber}</div>
            </div>
          )}
          <div>
            <div className="type-caption text-ink-muted">Logged Date</div>
            <div className="type-body font-medium text-ink mt-0.5 tabular-nums">
              {discrepancy.createdAt ? new Date(discrepancy.createdAt).toLocaleDateString() : "—"}
            </div>
          </div>
          {discrepancy.supplierName && discrepancy.supplierName !== "—" && (
            <div className="col-span-2 sm:col-span-3">
              <div className="type-caption text-ink-muted">Supplier</div>
              <div className="type-body font-medium text-ink mt-0.5">{discrepancy.supplierName}</div>
            </div>
          )}
        </div>

        {/* Item & Quantities */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-3.5 pb-4 border-b border-divider">
          <div>
            <div className="type-caption text-ink-muted">Item</div>
            <div className="type-body font-medium text-ink mt-0.5">{discrepancy.itemName}</div>
          </div>
          <div>
            <div className="type-caption text-ink-muted">Ordered</div>
            <div className="type-body font-medium text-ink mt-0.5 tabular-nums">{discrepancy.orderedQuantity.toLocaleString()}</div>
          </div>
          <div>
            <div className="type-caption text-ink-muted">Received</div>
            <div className="type-body font-medium text-ink mt-0.5 tabular-nums">{discrepancy.currentReceivedQty.toLocaleString()}</div>
          </div>
          <div>
            <div className="type-caption text-ink-muted">Variance</div>
            <div className="type-body font-medium text-ink mt-0.5 tabular-nums">
              {discrepancy.discrepancyType === "OverSupply" ? "+" : "-"}
              {discrepancy.discrepancyQuantity.toLocaleString()}
            </div>
          </div>
        </div>

        {/* Resolution History */}
        {isResolved ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-3">
              <div>
                <div className="type-caption text-ink-muted">Resolution</div>
                <div className="type-body font-medium text-ink mt-0.5">
                  {discrepancy.resolutionType
                    ? ({
                        NewDelivery: "Wait for Next Delivery",
                        CloseRemaining: "Close Remaining",
                        LossReport: "Loss Report",
                        ReturnToSupplier: "Return to Supplier",
                        KeepWithCredit: "Keep (With Credit)",
                        KeepOpen: "Keep Open",
                      }[discrepancy.resolutionType] ||
                      discrepancy.resolutionType.replace(/([a-z])([A-Z])/g, "$1 $2"))
                    : "Resolved"}
                </div>
              </div>
              <div>
                <div className="type-caption text-ink-muted">Resolved By</div>
                <div className="type-body font-medium text-ink mt-0.5">{discrepancy.resolvedBy || "System"}</div>
              </div>
              <div>
                <div className="type-caption text-ink-muted">Resolved At</div>
                <div className="type-body font-medium text-ink mt-0.5 tabular-nums">
                  {discrepancy.resolvedAt ? new Date(discrepancy.resolvedAt).toLocaleString() : "—"}
                </div>
              </div>
              {discrepancy.lossReportNumber && (
                <div>
                  <div className="type-caption text-ink-muted">Loss Report</div>
                  <div className="type-body font-medium text-primary mt-0.5 tabular-nums">{discrepancy.lossReportNumber}</div>
                </div>
              )}
              {discrepancy.rtvNumber && (
                <div>
                  <div className="type-caption text-ink-muted">Return to Supplier</div>
                  <div className="type-body font-medium text-primary mt-0.5 tabular-nums">{discrepancy.rtvNumber}</div>
                </div>
              )}
            </div>
            {discrepancy.resolutionNotes && (
              <div>
                <div className="type-caption text-ink-muted mb-1">Notes</div>
                <div className="rounded-control bg-subtle px-3.5 py-2.5 type-body text-ink">
                  {discrepancy.resolutionNotes}
                </div>
              </div>
            )}
          </div>
        ) : activeForm !== "none" ? (
          /* Action Form for Open Discrepancy */
          <div className="space-y-4">
            {activeForm === "loss" && (
              <div className="space-y-3.5">
                <div>
                  <div className="type-section-title text-ink">Create Loss Report</div>
                  <p className="type-caption text-ink-muted mt-0.5">
                    Write off {discrepancy.discrepancyQuantity.toLocaleString()} units of {discrepancy.itemName} and log a loss report for acknowledgement.
                  </p>
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="type-caption font-medium text-ink block mb-1">Reason for Write-Off *</label>
                    <input
                      type="text"
                      placeholder="e.g. Supplier confirmed cannot supply balance / Goods destroyed"
                      value={lossReason}
                      onChange={(e) => setLossReason(e.target.value)}
                      className="w-full h-9 bg-surface border border-border rounded-control px-3 type-body text-ink placeholder:text-ink-muted focus:outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="type-caption font-medium text-ink block mb-1">Authorised By *</label>
                    <select
                      value={lossAuthorisedBy}
                      onChange={(e) => setLossAuthorisedBy(e.target.value)}
                      className="w-full h-9 bg-surface border border-border rounded-control px-3 type-body text-ink focus:outline-none focus:border-primary"
                    >
                      {HR_EMPLOYEES.map((employee) => (
                        <option key={employee} value={employee}>{employee}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="type-caption font-medium text-ink block mb-1">Additional Notes</label>
                    <input
                      type="text"
                      placeholder="Optional notes or reference document"
                      value={lossNotes}
                      onChange={(e) => setLossNotes(e.target.value)}
                      className="w-full h-9 bg-surface border border-border rounded-control px-3 type-body text-ink placeholder:text-ink-muted focus:outline-none focus:border-primary"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setActiveForm("none")}
                    disabled={submitting}
                    className="h-9 rounded-control border border-border bg-surface text-ink px-4 type-label-button hover:bg-subtle disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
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
                    disabled={submitting}
                    className="h-9 rounded-control bg-primary text-on-brand px-4 type-label-button hover:bg-primary-hover disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    {submitting ? "Writing Off..." : "Confirm Loss Report"}
                  </button>
                </div>
              </div>
            )}

            {activeForm === "rtv" && (
              <div className="space-y-3.5">
                <div>
                  <div className="type-section-title text-ink">Request Return to Supplier</div>
                  <p className="type-caption text-ink-muted mt-0.5">
                    Submit a return shipment request for {discrepancy.discrepancyQuantity.toLocaleString()} units of {discrepancy.itemName} for approval prior to dispatch.
                  </p>
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="type-caption font-medium text-ink block mb-1">Reason for Return</label>
                    <input
                      type="text"
                      placeholder="e.g. Failed incoming Quality Assurance specifications / Rejected lot"
                      value={rtvReason}
                      onChange={(e) => setRtvReason(e.target.value)}
                      className="w-full h-9 bg-surface border border-border rounded-control px-3 type-body text-ink placeholder:text-ink-muted focus:outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="type-caption font-medium text-ink block mb-1">Carrier / Courier (Optional)</label>
                    <input
                      type="text"
                      placeholder="e.g. DHL / Supplier Pickup"
                      value={rtvCarrier}
                      onChange={(e) => setRtvCarrier(e.target.value)}
                      className="w-full h-9 bg-surface border border-border rounded-control px-3 type-body text-ink placeholder:text-ink-muted focus:outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="type-caption font-medium text-ink block mb-1">Approval Request Notes</label>
                    <input
                      type="text"
                      placeholder="Notes for administrator approval or vendor RMA number"
                      value={rtvNotes}
                      onChange={(e) => setRtvNotes(e.target.value)}
                      className="w-full h-9 bg-surface border border-border rounded-control px-3 type-body text-ink placeholder:text-ink-muted focus:outline-none focus:border-primary"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setActiveForm("none")}
                    disabled={submitting}
                    className="h-9 rounded-control border border-border bg-surface text-ink px-4 type-label-button hover:bg-subtle disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setPendingConfirm({
                        kind: "rtv",
                        title: "Submit Return Request",
                        description: `Are you sure you want to submit a Return to Supplier (RTV) request for ${discrepancy.discrepancyQuantity.toLocaleString()} units of ${discrepancy.itemName} for administrator approval?`,
                        confirmText: "Confirm & Submit",
                      })
                    }
                    disabled={submitting}
                    className="h-9 rounded-control bg-primary text-on-brand px-4 type-label-button hover:bg-primary-hover disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    {submitting ? "Submitting..." : "Submit Return Request"}
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : null}

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2 pt-4 border-t border-divider">
          <ModalNativeCloseButton
            fallbackOnClose={onClose}
            disabled={submitting}
            className="h-9 rounded-control border border-border bg-surface text-ink px-4 type-label-button hover:bg-subtle transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            Close
          </ModalNativeCloseButton>

          {!isResolved && activeForm === "none" && (
            <>
              {discrepancy.discrepancyType === "PartialShort" && (
                <>
                  <button
                    type="button"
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
                    className="h-9 rounded-control border border-border bg-surface text-ink px-4 type-label-button hover:bg-subtle disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    Wait for Next Delivery
                  </button>

                  <button
                    type="button"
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
                    className="h-9 rounded-control border border-border bg-surface text-ink px-4 type-label-button hover:bg-subtle disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    Close Remaining
                  </button>

                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setActiveForm("loss")}
                    className="h-9 rounded-control bg-primary text-on-brand px-4 type-label-button hover:bg-primary-hover disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    Create Loss Report
                  </button>
                </>
              )}

              {discrepancy.discrepancyType === "Rejected" && (
                <>
                  <button
                    type="button"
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
                    className="h-9 rounded-control border border-border bg-surface text-ink px-4 type-label-button hover:bg-subtle disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    Wait for Replacement Delivery
                  </button>

                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setActiveForm("loss")}
                    className="h-9 rounded-control border border-border bg-surface text-ink px-4 type-label-button hover:bg-subtle disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    Create Loss Report
                  </button>

                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setActiveForm("rtv")}
                    className="h-9 rounded-control bg-primary text-on-brand px-4 type-label-button hover:bg-primary-hover disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    Request Return to Supplier
                  </button>
                </>
              )}

              {discrepancy.discrepancyType === "OverSupply" && (
                <>
                  <button
                    type="button"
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
                    className="h-9 rounded-control border border-border bg-surface text-ink px-4 type-label-button hover:bg-subtle disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    Keep (With Credit Note)
                  </button>

                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setActiveForm("rtv")}
                    className="h-9 rounded-control bg-primary text-on-brand px-4 type-label-button hover:bg-primary-hover disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    Request Return to Supplier
                  </button>
                </>
              )}
            </>
          )}
        </div>
      </div>

      {/* Confirmation Modal */}
      <ActionConfirmModal
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title || "Confirm Action"}
        subtitle={`Discrepancy No: ${discrepancy.discrepancyNumber} • GRN No: ${discrepancy.grnNumber}`}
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
    </ModalWrapper>
  );
}
