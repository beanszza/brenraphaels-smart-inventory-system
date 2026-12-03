"use client";

import React, { useState } from "react";
import {
  AlertCircle,
  Printer,
  PackageCheck,
} from "lucide-react";
import { PurchaseOrderPO } from "../types";
import { Button } from "@/components/ui/button";
import ModalWrapper from "@/components/resources-suppliers/ModalWrapper";
import { ModalCloseButton } from "@/components/shared/ModalCloseContext";
import { ActionConfirmModal } from "@/components/shared/ActionConfirmModal";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { downloadPurchaseOrderPdf } from "./downloadPurchaseOrderPdf";

export interface PODetailsProps {
  po: PurchaseOrderPO | null;
  isAdmin?: boolean;
  onClose: () => void;
  onEdit?: (po: PurchaseOrderPO) => void;
  onApproveWithForm?: (po: PurchaseOrderPO) => void;
  onConfirmEmailSent?: (po: PurchaseOrderPO) => Promise<void> | void;
  onPrint?: (po: PurchaseOrderPO) => void;
  onCancel?: (po: PurchaseOrderPO) => void;
  onCreateDelivery?: (po: PurchaseOrderPO) => void;
}

interface PODetailsBodyProps extends PODetailsProps {
  variant: "page" | "modal";
  embedded?: boolean;
}

function PODetailsBody({
  po,
  isAdmin = false,
  onClose,
  onApproveWithForm,
  onConfirmEmailSent,
  onPrint,
  onCancel,
  onCreateDelivery,
  variant,
  embedded = false,
}: PODetailsBodyProps) {
  const [confirmEmailModalOpen, setConfirmEmailModalOpen] = useState(false);
  const [confirmingEmail, setConfirmingEmail] = useState(false);

  if (!po) return null;

  const isPending = po.status === "Pending Approval";
  const isEmailPending = isPending && po.emailConfirmed === false;
  const isApproved = po.status === "Approved";
  const isCancellable = po.status === "Pending Approval";
  const canScheduleDelivery =
    !isAdmin &&
    !!onCreateDelivery &&
    ["Approved", "Ordered", "Partially Delivered"].includes(po.status) &&
    (po.hasRemainingToSchedule ?? po.status === "Approved");

  const buildGmailUrl = () => {
    const orderDetailsLines = (po.items || [])
      .map((r, i) => `${i + 1}. ${r.itemName} - ${r.poItemQuantity} ${r.purchaseUomName || "Unit"}`)
      .join("\n");
    const contactName = po.supplierContactPerson
      ? `Mr./Ms. ${po.supplierContactPerson}`
      : po.supplierName || "Valued Supplier Partner";
    const supplierCompany = po.supplierName || "your company";
    const supplierEmail = po.supplierEmail?.trim() || "";
    const emailSubject = `Purchase Order ${po.poNumber} - Bren Raphael's Ube Jam & Halaya`;
    const emailBody =
      `Dear ${contactName},\n\n` +
      `Good day!\n\n` +
      `On behalf of Bren Raphael's Ube Jam & Halaya, we would like to formally place Purchase Order No. ${po.poNumber} (Ref. ${po.prNumber || "N/A"}) with ${supplierCompany}. Please find the official Purchase Order document (${po.poNumber}.pdf) attached to this email for your reference.\n\n` +
      `Requested Order Particulars:\n` +
      `${orderDetailsLines}\n\n` +
      `To confirm this order, kindly reply to this email with the following details:\n` +
      `1. The exact quantity you can accommodate for each requested item.\n` +
      `2. The total price for each item and the overall total order amount.\n` +
      `3. Your committed delivery date.\n` +
      `4. The full name, position, and contact number of the authorized representative confirming this order.\n\n` +
      `Should you have any questions, please feel free to reach out to us.\n\n` +
      `Thank you very much, and we look forward to your confirmation.\n\n` +
      `Respectfully,\n\n` +
      `${po.requestedBy || "Vince Neil Madeja"}\n` +
      `Inventory Management & Procurement\n` +
      `Bren Raphael's Ube Jam & Halaya`;
    return `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(supplierEmail)}&su=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(emailBody)}`;
  };

  const fmt = (d?: string) =>
    d
      ? new Date(d).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
      : "—";

  const fmtCurrency = (n: number) =>
    new Intl.NumberFormat("en-PH", {
      style: "currency",
      currency: "PHP",
      minimumFractionDigits: 2,
    }).format(n);

  const contactSummary =
    [po.supplierContactPerson, po.supplierPhone || po.supplierEmail].filter(Boolean).join(" · ") ||
    "—";

  const containerClasses =
    variant === "page"
      ? embedded
        ? "space-y-5 pb-10 animate-page-in"
        : "page-container px-4 sm:px-8 w-full space-y-5 pb-10 animate-page-in"
      : "space-y-5";

  return (
    <div className={containerClasses}>
      {/* Page Title, Status Badge & Top-Right Action Bar (Matching PRDetailsView) */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-3">
            {variant === "page" && (
              <h1 className="type-page-title text-ink tabular-nums">{po.poNumber}</h1>
            )}
            <StatusBadge status={po.status} />
          </div>
          <p className="type-body text-ink-muted">
            {po.supplierName || "—"} &middot; ordered {fmt(po.orderDate)} &middot; expected{" "}
            {fmt(po.expectedArrivalDate)}
          </p>
        </div>

        {/* Top-Right Header Action Buttons (Page Mode — matching PRDetailsView) */}
        {variant === "page" && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              className="rounded-control border border-border bg-surface px-4 h-9 type-label-button text-ink hover:bg-subtle shadow-none cursor-pointer"
            >
              Close
            </Button>

            {!isAdmin && isCancellable && onCancel && (
              <Button
                type="button"
                variant="outline"
                onClick={() => onCancel(po)}
                className="rounded-control border border-border bg-surface px-4 h-9 type-label-button text-destructive hover:bg-notice-danger-bg shadow-none cursor-pointer"
              >
                Cancel Purchase Order
              </Button>
            )}

            {onPrint && (
              <Button
                type="button"
                variant="outline"
                onClick={() => onPrint(po)}
                className="rounded-control border border-border bg-surface px-4 h-9 type-label-button text-ink hover:bg-subtle shadow-none cursor-pointer inline-flex items-center gap-1.5"
              >
                <Printer className="w-4 h-4" />
                Print
              </Button>
            )}

            {!isAdmin && isPending && onApproveWithForm && (
              <Button
                type="button"
                onClick={() => onApproveWithForm(po)}
                className="rounded-control bg-primary text-on-brand px-4 h-9 type-label-button hover:bg-primary-hover shadow-none cursor-pointer"
              >
                Confirm Order
              </Button>
            )}

            {canScheduleDelivery && (
              <Button
                type="button"
                onClick={() => onCreateDelivery?.(po)}
                className="rounded-control bg-primary text-on-brand px-4 h-9 type-label-button hover:bg-primary-hover shadow-none cursor-pointer inline-flex items-center gap-1.5"
              >
                <PackageCheck className="w-4 h-4" />
                Schedule Delivery
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Conditional Status Banners (Cancellation / Admin Notes only — Supplier approval is shown inside Summary) */}
      {po.adminNotes && !po.supplierApprovedBy && (
        <div
          className={`p-3.5 rounded-inner border space-y-1 ${po.status === "Cancelled"
            ? "border-notice-danger-border bg-notice-danger-bg text-notice-danger-text"
            : "border-border bg-page text-ink"
            }`}
        >
          <div className="flex items-center gap-2 type-label-field">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>
              {po.status === "Cancelled" ? "Cancellation Reason:" : "Notes / Remarks:"}
            </span>
          </div>
          <p className="type-body-secondary pl-6 whitespace-pre-wrap leading-relaxed">
            {po.adminNotes}
          </p>
        </div>
      )}

      {/* Main Two-Column Body (Matching PRDetailsView: Left = Order details + Ordered items, Right = Summary + Activity) */}
      <div
        className={
          variant === "page"
            ? "grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] gap-5 items-start"
            : "space-y-5"
        }
      >
        {/* Left Column */}
        <div className="min-w-0 space-y-5">
          {/* Card 1: Order details (Structured boxed read-only fields matching PRDetailsView) */}
          <div className="rounded-card border border-border bg-surface p-5 space-y-4">
            <h2 className="type-subsection text-ink">Order details</h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 items-end">
              <div>
                <label className="mb-1.5 block type-label-field text-ink whitespace-nowrap">
                  Purchase Order No.
                </label>
                <div className="flex items-center h-9 px-3 rounded-control border border-border bg-page type-body-secondary text-ink-secondary select-all tabular-nums">
                  {po.poNumber}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block type-label-field text-ink whitespace-nowrap">
                  Purchase Requisition
                </label>
                <div className="flex items-center h-9 px-3 rounded-control border border-border bg-page type-body-secondary font-medium text-primary tabular-nums">
                  {po.prNumber || "—"}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block type-label-field text-ink whitespace-nowrap">
                  Order Date
                </label>
                <div className="flex items-center h-9 px-3 rounded-control border border-border bg-page type-body-secondary text-ink-secondary">
                  {fmt(po.orderDate)}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block type-label-field text-ink whitespace-nowrap">
                  Supplier
                </label>
                <div className="flex items-center h-9 px-3 rounded-control border border-border bg-page type-body-secondary text-ink-secondary truncate">
                  {po.supplierName || "—"}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block type-label-field text-ink whitespace-nowrap">
                  Created By
                </label>
                <div className="flex items-center h-9 px-3 rounded-control border border-border bg-page type-body-secondary text-ink-secondary truncate">
                  {po.requestedBy || "—"}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block type-label-field text-ink whitespace-nowrap">
                  Expected Arrival Date
                </label>
                <div className="flex items-center h-9 px-3 rounded-control border border-border bg-page type-body-secondary text-ink-secondary">
                  {fmt(po.expectedArrivalDate)}
                </div>
              </div>

              <div className="sm:col-span-2 lg:col-span-3">
                <label className="mb-1.5 block type-label-field text-ink whitespace-nowrap">
                  Supplier Contact
                </label>
                <div className="flex items-center min-h-9 px-3 py-1.5 rounded-control border border-border bg-page type-body-secondary text-ink-secondary break-words">
                  {contactSummary}
                </div>
              </div>
            </div>
          </div>

          {/* Card 2: Ordered items */}
          <div className="rounded-card border border-border bg-surface p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="type-subsection text-ink">Ordered items</h2>
                <p className="mt-0.5 type-caption text-ink-muted">
                  Raw materials, ingredients, or supplies included in this purchase order.
                </p>
              </div>
              <span className="type-caption font-medium text-ink-muted tabular-nums">
                {po.items?.length || 0} item(s) listed
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full type-table-cell border-collapse">
                <thead>
                  <tr className="border-b border-divider">
                    <th className="pb-2.5 pt-1 pr-3 text-left type-table-header text-ink-muted font-medium">
                      Supply name
                    </th>
                    <th className="pb-2.5 pt-1 px-3 text-left type-table-header text-ink-muted font-medium whitespace-nowrap">
                      Unit
                    </th>
                    <th className="pb-2.5 pt-1 px-3 text-right type-table-header text-ink-muted font-medium whitespace-nowrap">
                      Ordered
                    </th>
                    {!isPending && (
                      <>
                        <th className="pb-2.5 pt-1 px-3 text-right type-table-header text-ink-muted font-medium whitespace-nowrap">
                          Received
                        </th>
                        <th className="pb-2.5 pt-1 px-3 text-right type-table-header text-ink-muted font-medium whitespace-nowrap">
                          Remaining
                        </th>
                        <th className="pb-2.5 pt-1 px-3 text-right type-table-header text-ink-muted font-medium whitespace-nowrap">
                          Unit price
                        </th>
                        <th className="pb-2.5 pt-1 pl-3 text-right type-table-header text-ink-muted font-medium whitespace-nowrap">
                          Total
                        </th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-divider">
                  {po.items && po.items.length > 0 ? (
                    po.items.map((item, idx) => {
                      const ordered = Number(item.poItemQuantity || 0);
                      const received = Number(item.receivedQuantity || 0);
                      const remaining = Math.max(0, ordered - received);
                      const unitPrice =
                        item.unitPrice || (ordered > 0 ? item.totalPrice / ordered : 0);
                      return (
                        <tr key={idx} className="hover:bg-page transition-colors">
                          <td className="py-3 pr-3 font-medium text-ink">{item.itemName}</td>
                          <td className="py-3 px-3 text-ink-secondary whitespace-nowrap">
                            {item.purchaseUomName || "Unit"}
                          </td>
                          <td className="py-3 px-3 text-right font-semibold text-ink tabular-nums whitespace-nowrap">
                            {ordered.toLocaleString()}
                          </td>
                          {!isPending && (
                            <>
                              <td
                                className={`py-3 px-3 text-right tabular-nums whitespace-nowrap ${received > 0 ? "text-ink" : "text-ink-disabled"
                                  }`}
                              >
                                {received.toLocaleString()}
                              </td>
                              <td className="py-3 px-3 text-right font-medium text-ink tabular-nums whitespace-nowrap">
                                {remaining.toLocaleString()}
                              </td>
                              <td className="py-3 px-3 text-right text-ink-secondary tabular-nums whitespace-nowrap">
                                {unitPrice > 0 ? fmtCurrency(unitPrice) : "Pending Confirmation"}
                              </td>
                              <td className="py-3 pl-3 text-right font-semibold text-ink tabular-nums whitespace-nowrap">
                                {item.totalPrice > 0 ? fmtCurrency(Number(item.totalPrice)) : "—"}
                              </td>
                            </>
                          )}
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td
                        colSpan={isPending ? 3 : 7}
                        className="py-8 text-center type-body-secondary text-ink-muted"
                      >
                        No items in this purchase order.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Right Column: Summary + Activity */}
        <div className="space-y-5">
          {/* Card 1: Summary (always visible; includes Supplier Approved info for approved/later statuses) */}
          <div className="rounded-card border border-border bg-surface p-5 space-y-3.5">
            <h2 className="type-subsection text-ink">Summary</h2>

            {isPending ? (
              <>
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-3 type-body-secondary">
                    <span className="text-ink-muted">Items</span>
                    <span className="font-medium text-ink tabular-nums">
                      {po.items?.length || 0}{" "}
                      {(po.items?.length || 0) === 1 ? "item" : "items"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3 type-body-secondary">
                    <span className="text-ink-muted">Total quantity</span>
                    <span className="font-medium text-ink tabular-nums">
                      {(po.items || [])
                        .reduce((sum, i) => sum + Number(i.poItemQuantity || 0), 0)
                        .toLocaleString()}
                    </span>
                  </div>
                </div>

                <div className="border-t border-divider pt-3 flex items-center justify-between gap-3">
                  <span className="type-subsection text-ink">Total</span>
                  <span className="type-body-secondary font-medium text-ink-muted">
                    Pending Confirmation
                  </span>
                </div>
              </>
            ) : (
              <>
                <div className="space-y-2.5">
                  {po.supplierApprovedBy && (
                    <div className="flex items-start justify-between gap-3 type-body-secondary">
                      <span className="text-ink-muted shrink-0">Supplier Approved by</span>
                      <span className="font-medium text-ink text-right break-words">
                        {po.supplierApprovedBy}
                      </span>
                    </div>
                  )}
                  {po.supplierApprovedDate && (
                    <div className="flex items-center justify-between gap-3 type-body-secondary">
                      <span className="text-ink-muted">Approval Date</span>
                      <span className="font-medium text-ink">
                        {fmt(po.supplierApprovedDate)}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-3 type-body-secondary">
                    <span className="text-ink-muted">
                      Subtotal &middot; {po.items?.length || 0}{" "}
                      {(po.items?.length || 0) === 1 ? "item" : "items"}
                    </span>
                    <span className="font-medium text-ink tabular-nums">
                      {po.totalAmount > 0 ? fmtCurrency(po.totalAmount) : "₱0.00"}
                    </span>
                  </div>
                </div>

                <div className="border-t border-divider pt-3 flex items-center justify-between gap-3">
                  <span className="type-subsection text-ink">TOTAL AMOUNT DUE</span>
                  <span className="type-modal-title text-ink tabular-nums">
                    {po.totalAmount > 0
                      ? fmtCurrency(po.totalAmount)
                      : isApproved
                        ? "₱0.00"
                        : "Pending Confirmation"}
                  </span>
                </div>
              </>
            )}
          </div>

          {/* Card 2: Activity Timeline (Matches Figma right-rail Activity card) */}
          <div className="rounded-card border border-border bg-surface p-5 space-y-3.5">
            <h2 className="type-subsection text-ink">Activity</h2>

            <div className="space-y-3.5">
              {po.supplierApprovedBy && (
                <div className="flex items-start gap-2.5">
                  <span className="mt-1.5 h-2 w-2 rounded-pill bg-success shrink-0" />
                  <div className="min-w-0">
                    <div className="type-body-secondary font-medium text-ink">
                      Supplier confirmed order
                    </div>
                    <div className="type-caption text-ink-muted">
                      {fmt(po.supplierApprovedDate)} &middot; {po.supplierApprovedBy}
                    </div>
                  </div>
                </div>
              )}

              {po.status === "Cancelled" && (
                <div className="flex items-start gap-2.5">
                  <span className="mt-1.5 h-2 w-2 rounded-pill bg-destructive shrink-0" />
                  <div className="min-w-0">
                    <div className="type-body-secondary font-medium text-ink">
                      Purchase order cancelled
                    </div>
                    <div className="type-caption text-ink-muted">
                      {po.adminNotes || "Order was cancelled"}
                    </div>
                  </div>
                </div>
              )}

              <div className="flex items-start gap-2.5">
                <span className="mt-1.5 h-2 w-2 rounded-pill bg-info shrink-0" />
                <div className="min-w-0">
                  <div className="type-body-secondary font-medium text-ink">
                    Order emailed to supplier
                  </div>
                  <div className="type-caption text-ink-muted break-all">
                    {fmt(po.orderDate)} &middot; {po.supplierEmail || po.supplierName}
                  </div>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <span className="mt-1.5 h-2 w-2 rounded-pill bg-primary shrink-0" />
                <div className="min-w-0">
                  <div className="type-body-secondary font-medium text-ink">Order created</div>
                  <div className="type-caption text-ink-muted">
                    {fmt(po.orderDate)} &middot; by {po.requestedBy || "—"}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Modal Footer Actions (Modal Mode Only — preserves backward compatibility) */}
      {variant === "modal" && (
        <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-divider flex-wrap">
          {!isAdmin && isCancellable && onCancel && (
            <Button
              type="button"
              variant="outline"
              onClick={() => onCancel(po)}
              className="rounded-control border border-border bg-surface px-4 h-9 type-label-button text-destructive hover:bg-notice-danger-bg shadow-none cursor-pointer"
            >
              Cancel Purchase Order
            </Button>
          )}

          <ModalCloseButton
            type="button"
            variant="outline"
            fallbackOnClose={onClose}
            className="rounded-control border border-border bg-surface px-4 h-9 type-label-button text-ink hover:bg-subtle shadow-none cursor-pointer"
          >
            Close
          </ModalCloseButton>

          {!isAdmin && isPending && onApproveWithForm && (
            <Button
              type="button"
              onClick={() => onApproveWithForm(po)}
              className="rounded-control bg-primary text-on-brand px-4 h-9 type-label-button hover:bg-primary-hover shadow-none cursor-pointer"
            >
              Confirm Order
            </Button>
          )}

          {canScheduleDelivery && (
            <Button
              type="button"
              onClick={() => onCreateDelivery?.(po)}
              className="rounded-control bg-primary text-on-brand px-4 h-9 type-label-button hover:bg-primary-hover shadow-none cursor-pointer"
            >
              Schedule Delivery
            </Button>
          )}
        </div>
      )}

      <ActionConfirmModal
        open={confirmEmailModalOpen}
        title="Confirm Purchase Order Sent"
        subtitle={`Purchase Order Number: ${po.poNumber}`}
        description={`Have you sent the email with ${po.poNumber}.pdf attached to ${po.supplierEmail || po.supplierName} in Gmail? Confirming will unlock Approve Order so you can confirm the order when the supplier replies.`}
        confirmLabel="Confirm Sent"
        submitting={confirmingEmail}
        onCancel={() => setConfirmEmailModalOpen(false)}
        onConfirm={async () => {
          if (!onConfirmEmailSent) return;
          setConfirmEmailModalOpen(false);
          setConfirmingEmail(true);
          try {
            await onConfirmEmailSent(po);
          } finally {
            setConfirmingEmail(false);
          }
        }}
      />
    </div>
  );
}

/**
 * Full-page Purchase Order details view matching Figma "Purchase order · PO-2026-0151".
 */
export function PODetailsView(props: PODetailsProps & { embedded?: boolean }) {
  return <PODetailsBody {...props} variant="page" />;
}

/**
 * Backward-compatible modal wrapper for tests or modal triggers.
 */
export function PODetailsModal(props: PODetailsProps) {
  if (!props.po) return null;
  return (
    <ModalWrapper
      open={!!props.po}
      title={`Purchase Order Details — ${props.po.poNumber}`}
      onClose={props.onClose}
      size="max-w-[760px]"
    >
      <PODetailsBody {...props} variant="modal" />
    </ModalWrapper>
  );
}
