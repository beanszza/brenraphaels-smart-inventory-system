"use client";

import { receiving } from "@/lib/receiving/client";

import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import ActionConfirmModal from "@/components/shared/ActionConfirmModal";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { useStaff } from "@/context/StaffContext";
import { Discrepancy } from "./types";
import { HR_EMPLOYEES } from "@/lib/employees";
import { downloadDiscrepancyReportPdf } from "./downloadInboundPdf";

interface DiscrepancyDetailsViewProps {
  discrepancy: Discrepancy | null;
  onClose: () => void;
  onResolved: () => void;
}

const PH_CONTACT_PATTERN = /^09\d{9}$/;

const LOSS_CATEGORIES = [
  "Missing in Transit",
  "Damaged / Spoiled",
  "Supplier Cannot Fulfill",
  "Quality Rejection",
  "Other",
] as const;

const RESOLUTION_LABELS: Record<string, string> = {
  NewDelivery: "Wait for Next Delivery",
  Redelivered: "Redelivered",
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

function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function DiscrepancyDetailsView({
  discrepancy,
  onClose,
  onResolved,
}: DiscrepancyDetailsViewProps) {
  const staff = useStaff();
  const [activeForm, setActiveForm] = useState<"none" | "loss" | "rtv">("none");

  // Loss Report form state
  const [lossCategory, setLossCategory] = useState<string>("Missing in Transit");
  const [lossQty, setLossQty] = useState<string>("");
  const [lossIncidentDate, setLossIncidentDate] = useState<string>(todayIsoDate());
  const [lossUnitCost, setLossUnitCost] = useState<string>("");
  const [lossDiscoveredBy, setLossDiscoveredBy] = useState<string>("");
  const [lossAuthorisedBy, setLossAuthorisedBy] = useState<string>("Warehouse QA Manager");
  const [lossReason, setLossReason] = useState<string>("");
  const [lossNotes, setLossNotes] = useState<string>("");
  const [lossErrors, setLossErrors] = useState<Record<string, string>>({});

  // RTV form state (rider / logistics matching Stock Transfer schedule)
  const [rtvReason, setRtvReason] = useState<string>("");
  const [driverFirstName, setDriverFirstName] = useState<string>("");
  const [driverMiddleName, setDriverMiddleName] = useState<string>("");
  const [driverLastName, setDriverLastName] = useState<string>("");
  const [driverContact, setDriverContact] = useState<string>("");
  const [vehiclePlateNumber, setVehiclePlateNumber] = useState<string>("");
  const [rtvCarrier, setRtvCarrier] = useState<string>("");
  const [scheduledPickupDate, setScheduledPickupDate] = useState<string>(todayIsoDate());
  const [trackingNumber, setTrackingNumber] = useState<string>("");
  const [rtvNotes, setRtvNotes] = useState<string>("");
  const [rtvErrors, setRtvErrors] = useState<Record<string, string>>({});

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
    if (!discrepancy) return;
    const isShortLocal = discrepancy.discrepancyType === "PartialShort" || discrepancy.discrepancyType === "Short";
    setActiveForm("none");
    setLossCategory(isShortLocal ? "Missing in Transit" : "Damaged / Spoiled");
    setLossQty(String(discrepancy.discrepancyQuantity ?? ""));
    setLossIncidentDate(todayIsoDate());
    setLossUnitCost("");
    setLossDiscoveredBy(staff?.name || "Warehouse Staff");
    setLossAuthorisedBy(staff?.name || "Warehouse QA Manager");
    setLossReason("");
    setLossNotes("");
    setLossErrors({});

    setRtvReason("");
    setDriverFirstName("");
    setDriverMiddleName("");
    setDriverLastName("");
    setDriverContact("");
    setVehiclePlateNumber("");
    setRtvCarrier("");
    setScheduledPickupDate(todayIsoDate());
    setTrackingNumber("");
    setRtvNotes("");
    setRtvErrors({});

    setError(null);
    setPendingConfirm(null);
  }, [discrepancy, staff?.name]);

  if (!discrepancy) return null;

  const isResolved = discrepancy.status === "Resolved" || discrepancy.status === "Closed";
  const isShort = discrepancy.discrepancyType === "PartialShort" || discrepancy.discrepancyType === "Short";
  const isOver = discrepancy.discrepancyType === "OverSupply" || discrepancy.discrepancyType === "Over";
  const isRejected = discrepancy.discrepancyType === "Rejected";
  const uom = discrepancy.uomName || "Unit";

  const parsedLossQty = Number(lossQty);
  const parsedLossUnitCost = Number(lossUnitCost);
  const computedTotalLoss =
    Number.isFinite(parsedLossQty) && parsedLossQty > 0 && Number.isFinite(parsedLossUnitCost) && parsedLossUnitCost > 0
      ? parsedLossQty * parsedLossUnitCost
      : 0;

  const handleDownloadPdf = async () => {
    await downloadDiscrepancyReportPdf(discrepancy);
  };

  const handleEmailSupplier = async () => {
    const contactName = discrepancy.supplierContactPerson
      ? `Mr./Ms. ${discrepancy.supplierContactPerson}`
      : discrepancy.supplierName || "Valued Supplier Partner";
    const supplierEmail = discrepancy.supplierEmail?.trim() || "";
    const issueLabel = isShort ? "Shortage / Missing Items" : "Damaged / Rejected Items";
    const emailSubject = `Discrepancy Notice ${discrepancy.discrepancyNumber} (${discrepancy.poNumber}) - Bren Raphael's Ube Jam & Halaya`;
    const emailBody =
      `Dear ${contactName},\n\n` +
      `Good day!\n\n` +
      `During our receiving and quality inspection for Purchase Order ${discrepancy.poNumber} (GRN ${discrepancy.grnNumber}${discrepancy.deliveryNumber ? `, Delivery ${discrepancy.deliveryNumber}` : ""}), we recorded the following ${issueLabel.toLowerCase()}:\n\n` +
      `- Discrepancy No.: ${discrepancy.discrepancyNumber}\n` +
      `- Item: ${discrepancy.itemName}\n` +
      `- Ordered Quantity: ${discrepancy.orderedQuantity.toLocaleString()} ${uom}\n` +
      `- Accepted / Received Quantity: ${discrepancy.currentReceivedQty.toLocaleString()} ${uom}\n` +
      `- Discrepancy Quantity: ${discrepancy.discrepancyQuantity.toLocaleString()} ${uom} (${formatDiscrepancyType(discrepancy.discrepancyType)})\n` +
      (discrepancy.resolutionNotes ? `- Remarks: ${discrepancy.resolutionNotes}\n` : "") +
      `\nPlease find the official Discrepancy Report (${discrepancy.discrepancyNumber}.pdf) attached to this email for your reference.\n\n` +
      `Kindly reply to confirm whether you can schedule a follow-up delivery for the remaining ${discrepancy.discrepancyQuantity.toLocaleString()} ${uom} or advise if the balance cannot be fulfilled.\n\n` +
      `Thank you very much.\n\n` +
      `Respectfully,\n\n` +
      `${staff?.name || "Inventory Manager"}\n` +
      `Inventory Management & Procurement\n` +
      `Bren Raphael's Ube Jam & Halaya`;

    const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(supplierEmail)}&su=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(emailBody)}`;

    await downloadDiscrepancyReportPdf(discrepancy);
    if (typeof window !== "undefined") {
      window.open(gmailUrl, "_blank", "noopener,noreferrer");
    }
    toast.success(`Discrepancy PDF downloaded. Attach Discrepancy-Report-${discrepancy.discrepancyNumber}.pdf in Gmail and click Send.`);
  };

  const validateLossForm = (): boolean => {
    const errs: Record<string, string> = {};
    if (!lossCategory.trim()) {
      errs.lossCategory = "Please select a loss category.";
    }
    const q = Number(lossQty);
    if (!lossQty.trim() || !Number.isFinite(q) || q <= 0) {
      errs.lossQty = "Enter a valid lost quantity greater than 0.";
    } else if (q > discrepancy.discrepancyQuantity) {
      errs.lossQty = `Cannot exceed discrepancy quantity (${discrepancy.discrepancyQuantity.toLocaleString()}).`;
    }
    if (!lossIncidentDate) {
      errs.incidentDate = "Incident date is required.";
    } else if (lossIncidentDate > todayIsoDate()) {
      errs.incidentDate = "Incident date cannot be in the future.";
    }
    if (lossUnitCost.trim() !== "") {
      const uc = Number(lossUnitCost);
      if (!Number.isFinite(uc) || uc < 0) {
        errs.unitCost = "Estimated unit cost must be 0 or greater.";
      }
    }
    if (!lossDiscoveredBy.trim()) {
      errs.discoveredBy = "Please enter who discovered the loss.";
    }
    if (!lossAuthorisedBy.trim()) {
      errs.authorisedBy = "Please select who authorised this write-off.";
    }
    if (!lossReason.trim() || lossReason.trim().length < 5) {
      errs.reason = "Please provide a clear reason (at least 5 characters).";
    }
    setLossErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const validateRtvForm = (): boolean => {
    const errs: Record<string, string> = {};
    if (!rtvReason.trim() || rtvReason.trim().length < 5) {
      errs.reason = "Please provide a reason for return (at least 5 characters).";
    }
    if (!driverFirstName.trim()) {
      errs.driverFirstName = "Driver first name is required.";
    }
    if (!driverLastName.trim()) {
      errs.driverLastName = "Driver last name is required.";
    }
    const cleanContact = driverContact.trim();
    if (!cleanContact) {
      errs.driverContact = "Driver contact number is required.";
    } else if (!PH_CONTACT_PATTERN.test(cleanContact)) {
      errs.driverContact = "Must be an 11-digit PH mobile number starting with 09 (e.g. 09171234567).";
    }
    if (!vehiclePlateNumber.trim()) {
      errs.vehiclePlateNumber = "Vehicle plate number is required.";
    }
    if (!rtvCarrier.trim()) {
      errs.carrier = "Carrier / courier is required.";
    }
    if (!scheduledPickupDate) {
      errs.scheduledPickupDate = "Scheduled pickup date is required.";
    }
    setRtvErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleResolveDirect = async (type: string, defaultNotes: string) => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await receiving.resolveDiscrepancy(discrepancy.discrepancyId, {
        resolutionType: type,
        resolutionNotes: defaultNotes,
      });
      if (res.data?.success) {
        toast.success("Discrepancy resolved successfully.");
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
    if (!validateLossForm()) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await receiving.resolveAsLoss(discrepancy.discrepancyId, {
        lossCategory: lossCategory.trim(),
        lostQuantity: Number(lossQty),
        incidentDate: lossIncidentDate,
        unitCost: lossUnitCost.trim() ? Number(lossUnitCost) : undefined,
        discoveredBy: lossDiscoveredBy.trim(),
        authorisedBy: lossAuthorisedBy.trim(),
        reason: lossReason.trim(),
        notes: lossNotes.trim() || undefined,
      });
      if (res.data?.success) {
        toast.success(res.data?.message || "Loss report recorded and finalized.");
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
    if (!validateRtvForm()) return;
    setSubmitting(true);
    setError(null);
    const fullDriverName = [driverFirstName.trim(), driverMiddleName.trim(), driverLastName.trim()]
      .filter(Boolean)
      .join(" ");
    try {
      const res = await receiving.resolveAsReturn(discrepancy.discrepancyId, {
        reason: rtvReason.trim(),
        driverName: fullDriverName,
        driverContact: driverContact.trim(),
        vehiclePlateNumber: vehiclePlateNumber.trim().toUpperCase(),
        carrier: rtvCarrier.trim(),
        scheduledPickupDate,
        trackingNumber: trackingNumber.trim() || undefined,
        notes: rtvNotes.trim() || undefined,
      });
      if (res.data?.success) {
        toast.success(res.data?.message || "Return to Supplier submitted.");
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
          <Button
            type="button"
            variant="outline"
            disabled={submitting}
            onClick={handleDownloadPdf}
            className="rounded-control border border-border bg-surface px-4 h-9 type-label-button text-ink hover:bg-subtle shadow-none cursor-pointer"
          >
            Download Report
          </Button>

          {!isResolved && activeForm === "none" && (
            <>
              {(isShort || isRejected) && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={submitting}
                  onClick={handleEmailSupplier}
                  className="rounded-control border border-border bg-surface px-4 h-9 type-label-button text-ink hover:bg-subtle shadow-none cursor-pointer"
                >
                  Email Supplier
                </Button>
              )}

              {isShort && (
                <Button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setError(null);
                    setLossErrors({});
                    setActiveForm("loss");
                  }}
                  className="rounded-control bg-primary text-on-brand px-4 h-9 type-label-button hover:bg-primary-hover shadow-none cursor-pointer"
                >
                  Create Loss Report
                </Button>
              )}

              {isRejected && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={submitting}
                    onClick={() => {
                      setError(null);
                      setLossErrors({});
                      setActiveForm("loss");
                    }}
                    className="rounded-control border border-border bg-surface px-4 h-9 type-label-button text-ink hover:bg-subtle shadow-none cursor-pointer"
                  >
                    Create Loss Report
                  </Button>
                  <Button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setError(null);
                      setRtvErrors({});
                      setActiveForm("rtv");
                    }}
                    className="rounded-control bg-primary text-on-brand px-4 h-9 type-label-button hover:bg-primary-hover shadow-none cursor-pointer"
                  >
                    Return to Supplier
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
                        description: `Are you sure you want to keep the excess ${discrepancy.discrepancyQuantity.toLocaleString()} ${uom} of ${discrepancy.itemName} with a supplier credit note or invoice adjustment?`,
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
                    onClick={() => {
                      setError(null);
                      setRtvErrors({});
                      setActiveForm("rtv");
                    }}
                    className="rounded-control bg-primary text-on-brand px-4 h-9 type-label-button hover:bg-primary-hover shadow-none cursor-pointer"
                  >
                    Return to Supplier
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

          {/* Card 2: Item variance */}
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
                      {discrepancy.orderedQuantity.toLocaleString()} {uom}
                    </td>
                    <td className="py-3 px-2 text-right text-ink-secondary tabular-nums whitespace-nowrap">
                      {discrepancy.currentReceivedQty.toLocaleString()} {uom}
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
                        {discrepancy.discrepancyQuantity.toLocaleString()} {uom}
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Card 3: Inline Create Loss Report form (matching CreateGrnForm style) */}
          {!isResolved && activeForm === "loss" && (
            <div className="rounded-card border border-border bg-surface p-6 space-y-5">
              <div>
                <h2 className="type-subsection text-ink">Create loss report</h2>
                <p className="type-body-secondary text-ink-muted mt-1">
                  Submitting this loss report finalizes the write-off immediately and closes this remaining balance on {discrepancy.poNumber}.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-4">
                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong">
                    Loss Category <span className="text-destructive">*</span>
                  </label>
                  <select
                    value={lossCategory}
                    onChange={(e) => {
                      setLossCategory(e.target.value);
                      if (lossErrors.lossCategory) setLossErrors((p) => ({ ...p, lossCategory: "" }));
                    }}
                    className={`w-full h-10 bg-surface border ${
                      lossErrors.lossCategory ? "border-destructive" : "border-input"
                    } rounded-control px-3.5 type-body-secondary text-ink focus:outline-none focus:border-primary`}
                  >
                    {LOSS_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                  {lossErrors.lossCategory && (
                    <p className="mt-1 type-caption text-destructive">{lossErrors.lossCategory}</p>
                  )}
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong">
                    Lost Quantity ({uom}) <span className="text-destructive">*</span>
                  </label>
                  <input
                    type="number"
                    min="0.001"
                    max={discrepancy.discrepancyQuantity}
                    step="any"
                    value={lossQty}
                    onChange={(e) => {
                      setLossQty(e.target.value);
                      if (lossErrors.lossQty) setLossErrors((p) => ({ ...p, lossQty: "" }));
                    }}
                    className={`w-full h-10 bg-surface border ${
                      lossErrors.lossQty ? "border-destructive" : "border-input"
                    } rounded-control px-3.5 type-body-secondary text-ink tabular-nums focus:outline-none focus:border-primary`}
                  />
                  {lossErrors.lossQty && (
                    <p className="mt-1 type-caption text-destructive">{lossErrors.lossQty}</p>
                  )}
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong">
                    Incident / Discovery Date <span className="text-destructive">*</span>
                  </label>
                  <input
                    type="date"
                    max={todayIsoDate()}
                    value={lossIncidentDate}
                    onChange={(e) => {
                      setLossIncidentDate(e.target.value);
                      if (lossErrors.incidentDate) setLossErrors((p) => ({ ...p, incidentDate: "" }));
                    }}
                    className={`w-full h-10 bg-surface border ${
                      lossErrors.incidentDate ? "border-destructive" : "border-input"
                    } rounded-control px-3.5 type-body-secondary text-ink tabular-nums focus:outline-none focus:border-primary`}
                  />
                  {lossErrors.incidentDate && (
                    <p className="mt-1 type-caption text-destructive">{lossErrors.incidentDate}</p>
                  )}
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong">
                    Estimated Unit Cost (PHP)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0.00 (Optional)"
                    value={lossUnitCost}
                    onChange={(e) => {
                      setLossUnitCost(e.target.value);
                      if (lossErrors.unitCost) setLossErrors((p) => ({ ...p, unitCost: "" }));
                    }}
                    className={`w-full h-10 bg-surface border ${
                      lossErrors.unitCost ? "border-destructive" : "border-input"
                    } rounded-control px-3.5 type-body-secondary text-ink tabular-nums focus:outline-none focus:border-primary`}
                  />
                  {lossErrors.unitCost ? (
                    <p className="mt-1 type-caption text-destructive">{lossErrors.unitCost}</p>
                  ) : computedTotalLoss > 0 ? (
                    <p className="mt-1 type-caption text-ink-muted tabular-nums">
                      Est. Total Loss: PHP {computedTotalLoss.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </p>
                  ) : null}
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong">
                    Discovered By <span className="text-destructive">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="Name of staff who discovered the loss"
                    value={lossDiscoveredBy}
                    onChange={(e) => {
                      setLossDiscoveredBy(e.target.value);
                      if (lossErrors.discoveredBy) setLossErrors((p) => ({ ...p, discoveredBy: "" }));
                    }}
                    className={`w-full h-10 bg-surface border ${
                      lossErrors.discoveredBy ? "border-destructive" : "border-input"
                    } rounded-control px-3.5 type-body-secondary text-ink placeholder:text-ink-muted focus:outline-none focus:border-primary`}
                  />
                  {lossErrors.discoveredBy && (
                    <p className="mt-1 type-caption text-destructive">{lossErrors.discoveredBy}</p>
                  )}
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong">
                    Authorised By <span className="text-destructive">*</span>
                  </label>
                  <select
                    value={lossAuthorisedBy}
                    onChange={(e) => {
                      setLossAuthorisedBy(e.target.value);
                      if (lossErrors.authorisedBy) setLossErrors((p) => ({ ...p, authorisedBy: "" }));
                    }}
                    className={`w-full h-10 bg-surface border ${
                      lossErrors.authorisedBy ? "border-destructive" : "border-input"
                    } rounded-control px-3.5 type-body-secondary text-ink focus:outline-none focus:border-primary`}
                  >
                    {staff?.name && !(HR_EMPLOYEES as readonly string[]).includes(staff.name) && (
                      <option value={staff.name}>{staff.name}</option>
                    )}
                    {HR_EMPLOYEES.map((employee) => (
                      <option key={employee} value={employee}>
                        {employee}
                      </option>
                    ))}
                  </select>
                  {lossErrors.authorisedBy && (
                    <p className="mt-1 type-caption text-destructive">{lossErrors.authorisedBy}</p>
                  )}
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1.5 block type-label-field text-ink-strong">
                    Reason for Write-Off <span className="text-destructive">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Supplier confirmed via email they cannot supply remaining balance"
                    value={lossReason}
                    onChange={(e) => {
                      setLossReason(e.target.value);
                      if (lossErrors.reason) setLossErrors((p) => ({ ...p, reason: "" }));
                    }}
                    className={`w-full h-10 bg-surface border ${
                      lossErrors.reason ? "border-destructive" : "border-input"
                    } rounded-control px-3.5 type-body-secondary text-ink placeholder:text-ink-muted focus:outline-none focus:border-primary`}
                  />
                  {lossErrors.reason && (
                    <p className="mt-1 type-caption text-destructive">{lossErrors.reason}</p>
                  )}
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1.5 block type-label-field text-ink-strong">
                    Additional Notes
                  </label>
                  <textarea
                    rows={2}
                    placeholder="Optional notes or reference details"
                    value={lossNotes}
                    onChange={(e) => setLossNotes(e.target.value)}
                    className="w-full bg-surface border border-input rounded-control px-3.5 py-2.5 type-body-secondary text-ink placeholder:text-ink-muted focus:outline-none focus:border-primary resize-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-divider">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setActiveForm("none");
                    setLossErrors({});
                  }}
                  disabled={submitting}
                  className="rounded-control border border-border bg-surface px-4 h-9 type-label-button text-ink hover:bg-subtle shadow-none cursor-pointer"
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    if (!validateLossForm()) return;
                    setError(null);
                    setPendingConfirm({
                      kind: "loss",
                      title: "Confirm Loss Report",
                      description: `Record and finalize a Loss Report for ${Number(lossQty).toLocaleString()} ${uom} of ${discrepancy.itemName}? This will immediately close the remaining balance for this discrepancy.`,
                      confirmText: "Confirm Loss Report",
                    });
                  }}
                  className="rounded-control bg-primary text-on-brand px-4 h-9 type-label-button hover:bg-primary-hover shadow-none cursor-pointer"
                >
                  {submitting ? "Recording..." : "Confirm Loss Report"}
                </Button>
              </div>
            </div>
          )}

          {/* Card 3: Inline Return to Supplier form (rider & logistics matching Stock Transfer schedule) */}
          {!isResolved && activeForm === "rtv" && (
            <div className="rounded-card border border-border bg-surface p-6 space-y-5">
              <div>
                <h2 className="type-subsection text-ink">Return to supplier — logistics details</h2>
                <p className="type-body-secondary text-ink-muted mt-1">
                  Enter the return reason and rider / logistics details for {discrepancy.discrepancyQuantity.toLocaleString()} {uom} of {discrepancy.itemName}.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-4">
                <div className="sm:col-span-2">
                  <label className="mb-1.5 block type-label-field text-ink-strong">
                    Reason for Return <span className="text-destructive">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Failed incoming QA inspection / Torn packaging"
                    value={rtvReason}
                    onChange={(e) => {
                      setRtvReason(e.target.value);
                      if (rtvErrors.reason) setRtvErrors((p) => ({ ...p, reason: "" }));
                    }}
                    className={`w-full h-10 bg-surface border ${
                      rtvErrors.reason ? "border-destructive" : "border-input"
                    } rounded-control px-3.5 type-body-secondary text-ink placeholder:text-ink-muted focus:outline-none focus:border-primary`}
                  />
                  {rtvErrors.reason && (
                    <p className="mt-1 type-caption text-destructive">{rtvErrors.reason}</p>
                  )}
                </div>

                {/* Driver Name (First, Middle, Last — matching Stock Transfer schedule) */}
                <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-x-4 gap-y-4">
                  <div>
                    <label className="mb-1.5 block type-label-field text-ink-strong">
                      Driver First Name <span className="text-destructive">*</span>
                    </label>
                    <input
                      type="text"
                      placeholder="First name"
                      value={driverFirstName}
                      onChange={(e) => {
                        setDriverFirstName(e.target.value);
                        if (rtvErrors.driverFirstName) setRtvErrors((p) => ({ ...p, driverFirstName: "" }));
                      }}
                      className={`w-full h-10 bg-surface border ${
                        rtvErrors.driverFirstName ? "border-destructive" : "border-input"
                      } rounded-control px-3.5 type-body-secondary text-ink placeholder:text-ink-muted focus:outline-none focus:border-primary`}
                    />
                    {rtvErrors.driverFirstName && (
                      <p className="mt-1 type-caption text-destructive">{rtvErrors.driverFirstName}</p>
                    )}
                  </div>
                  <div>
                    <label className="mb-1.5 block type-label-field text-ink-strong">
                      Middle Name
                    </label>
                    <input
                      type="text"
                      placeholder="Optional"
                      value={driverMiddleName}
                      onChange={(e) => setDriverMiddleName(e.target.value)}
                      className="w-full h-10 bg-surface border border-input rounded-control px-3.5 type-body-secondary text-ink placeholder:text-ink-muted focus:outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block type-label-field text-ink-strong">
                      Driver Last Name <span className="text-destructive">*</span>
                    </label>
                    <input
                      type="text"
                      placeholder="Last name"
                      value={driverLastName}
                      onChange={(e) => {
                        setDriverLastName(e.target.value);
                        if (rtvErrors.driverLastName) setRtvErrors((p) => ({ ...p, driverLastName: "" }));
                      }}
                      className={`w-full h-10 bg-surface border ${
                        rtvErrors.driverLastName ? "border-destructive" : "border-input"
                      } rounded-control px-3.5 type-body-secondary text-ink placeholder:text-ink-muted focus:outline-none focus:border-primary`}
                    />
                    {rtvErrors.driverLastName && (
                      <p className="mt-1 type-caption text-destructive">{rtvErrors.driverLastName}</p>
                    )}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong">
                    Driver Contact Number <span className="text-destructive">*</span>
                  </label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={11}
                    placeholder="09171234567"
                    value={driverContact}
                    onChange={(e) => {
                      const digits = e.target.value.replace(/\D/g, "").slice(0, 11);
                      setDriverContact(digits);
                      if (rtvErrors.driverContact) setRtvErrors((p) => ({ ...p, driverContact: "" }));
                    }}
                    className={`w-full h-10 bg-surface border ${
                      rtvErrors.driverContact ? "border-destructive" : "border-input"
                    } rounded-control px-3.5 type-body-secondary text-ink tabular-nums placeholder:text-ink-muted focus:outline-none focus:border-primary`}
                  />
                  {rtvErrors.driverContact && (
                    <p className="mt-1 type-caption text-destructive">{rtvErrors.driverContact}</p>
                  )}
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong">
                    Vehicle Plate Number <span className="text-destructive">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. ABC-1234"
                    value={vehiclePlateNumber}
                    onChange={(e) => {
                      setVehiclePlateNumber(e.target.value.toUpperCase());
                      if (rtvErrors.vehiclePlateNumber) setRtvErrors((p) => ({ ...p, vehiclePlateNumber: "" }));
                    }}
                    className={`w-full h-10 bg-surface border ${
                      rtvErrors.vehiclePlateNumber ? "border-destructive" : "border-input"
                    } rounded-control px-3.5 type-body-secondary text-ink uppercase tabular-nums placeholder:text-ink-muted focus:outline-none focus:border-primary`}
                  />
                  {rtvErrors.vehiclePlateNumber && (
                    <p className="mt-1 type-caption text-destructive">{rtvErrors.vehiclePlateNumber}</p>
                  )}
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong">
                    Carrier / Courier <span className="text-destructive">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Supplier Pickup / Lalamove"
                    value={rtvCarrier}
                    onChange={(e) => {
                      setRtvCarrier(e.target.value);
                      if (rtvErrors.carrier) setRtvErrors((p) => ({ ...p, carrier: "" }));
                    }}
                    className={`w-full h-10 bg-surface border ${
                      rtvErrors.carrier ? "border-destructive" : "border-input"
                    } rounded-control px-3.5 type-body-secondary text-ink placeholder:text-ink-muted focus:outline-none focus:border-primary`}
                  />
                  {rtvErrors.carrier && (
                    <p className="mt-1 type-caption text-destructive">{rtvErrors.carrier}</p>
                  )}
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong">
                    Scheduled Pickup Date <span className="text-destructive">*</span>
                  </label>
                  <input
                    type="date"
                    value={scheduledPickupDate}
                    onChange={(e) => {
                      setScheduledPickupDate(e.target.value);
                      if (rtvErrors.scheduledPickupDate) setRtvErrors((p) => ({ ...p, scheduledPickupDate: "" }));
                    }}
                    className={`w-full h-10 bg-surface border ${
                      rtvErrors.scheduledPickupDate ? "border-destructive" : "border-input"
                    } rounded-control px-3.5 type-body-secondary text-ink tabular-nums focus:outline-none focus:border-primary`}
                  />
                  {rtvErrors.scheduledPickupDate && (
                    <p className="mt-1 type-caption text-destructive">{rtvErrors.scheduledPickupDate}</p>
                  )}
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong">
                    Tracking Number (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="Optional tracking or waybill ref"
                    value={trackingNumber}
                    onChange={(e) => setTrackingNumber(e.target.value)}
                    className="w-full h-10 bg-surface border border-input rounded-control px-3.5 type-body-secondary text-ink placeholder:text-ink-muted focus:outline-none focus:border-primary"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong">
                    Additional Notes (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="Vendor RMA or handling remarks"
                    value={rtvNotes}
                    onChange={(e) => setRtvNotes(e.target.value)}
                    className="w-full h-10 bg-surface border border-input rounded-control px-3.5 type-body-secondary text-ink placeholder:text-ink-muted focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-divider">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setActiveForm("none");
                    setRtvErrors({});
                  }}
                  disabled={submitting}
                  className="rounded-control border border-border bg-surface px-4 h-9 type-label-button text-ink hover:bg-subtle shadow-none cursor-pointer"
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    if (!validateRtvForm()) return;
                    setError(null);
                    setPendingConfirm({
                      kind: "rtv",
                      title: "Submit Return to Supplier",
                      description: `Submit a Return to Supplier request for ${discrepancy.discrepancyQuantity.toLocaleString()} ${uom} of ${discrepancy.itemName} via ${rtvCarrier.trim()} (Driver: ${driverFirstName.trim()} ${driverLastName.trim()})?`,
                      confirmText: "Confirm & Submit",
                    });
                  }}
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

        {/* Right Column: Sticky Summary + Notes (matching GrnDetailsView) */}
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
              {(isShort || isRejected) && (
                <div className="flex items-center justify-between gap-3 type-body-secondary">
                  <span className="text-ink-muted">Redelivery</span>
                  <span className="font-medium text-ink">
                    {!isResolved ? "Open on PO" : discrepancy.resolutionType === "Redelivered" ? "Fulfilled" : "Closed"}
                  </span>
                </div>
              )}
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
