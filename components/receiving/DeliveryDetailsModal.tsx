"use client";
import { ReceivingSkeleton } from "./ReceivingSkeleton";
import { getDeliveryForReceiving } from "@/app/actions/receiving/procurement-reads";
import { actionResponse } from "@/lib/resources/action-response";

import React, { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { ArrivedDelivery } from "./types";

export interface DeliveryDetailsViewProps {
  delivery: ArrivedDelivery | null;
  open?: boolean;
  onClose: () => void;
  onCreateGrn: (deliveryId: number) => void;
}

interface DeliveryDetail {
  deliveryId: number;
  deliveryNumber: string;
  poNumber: string;
  prNumber?: string;
  supplierName: string;
  carrier?: string;
  trackingNumber?: string;
  status: string;
  estimatedArrival?: string;
  actualArrival?: string;
  items: {
    deliveryItemId: number;
    itemId: number;
    itemName: string;
    poItemId: number;
    declaredQuantity: number;
    purchaseUomName?: string;
    uomName?: string;
  }[];
}

function formatDate(raw?: string | null) {
  if (!raw) return "—";
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function DeliveryDetailsView({
  delivery,
  open = true,
  onClose,
  onCreateGrn,
}: DeliveryDetailsViewProps) {
  const [detail, setDetail] = useState<DeliveryDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !delivery) return;
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Reset fetch state when delivery changes
    setLoading(true);
    setError(null);
    setDetail(null);
    actionResponse(getDeliveryForReceiving(delivery.deliveryId))
      .then(({ data }) => {
        if (!active) return;
        setDetail(data?.data || null);
      })
      .catch(() => {
        if (!active) return;
        setError("Unable to load delivery details.");
      })
      .finally(() => {
        if (!active) return;
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, delivery]);

  if (!open || !delivery) return null;

  const displayDeliveryNo = detail?.deliveryNumber || delivery.deliveryNumber;
  const displayPoNo = detail?.poNumber || delivery.poNumber || "—";
  const displaySupplier = detail?.supplierName || delivery.supplierName || "—";
  const displayStatus = detail?.status || delivery.status;
  const arrivalDate = detail?.actualArrival || delivery.actualArrival || detail?.estimatedArrival;
  const items = detail?.items ?? [];
  const totalDeclaredQty = items.reduce((sum, item) => sum + Number(item.declaredQuantity || 0), 0);

  return (
    <div className="space-y-6 pb-12 animate-page-in">
      {/* Page Title, Status Badge & Top-Right Actions (Matching CreateGrnForm & GrnDetailsView) */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="type-page-title text-ink tabular-nums">{displayDeliveryNo}</h1>
            <StatusBadge status={displayStatus} />
          </div>
          <p className="type-body text-ink-muted">
            Pending delivery details · {displayPoNo} · {displaySupplier}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            className="rounded-control border border-border bg-surface px-4 h-9 type-label-button-sm text-ink hover:bg-subtle shadow-none cursor-pointer"
          >
            Close
          </Button>
          <Button
            type="button"
            onClick={() => onCreateGrn(delivery.deliveryId)}
            className="rounded-control bg-primary text-on-brand px-4 h-9 type-label-button-sm hover:bg-primary-hover shadow-none cursor-pointer"
          >
            Create Goods Receipt Note for this Delivery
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

      {/* Main 2-Column Layout (Matching CreateGrnForm & GrnDetailsView) */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_300px] 2xl:grid-cols-[minmax(0,1fr)_360px] gap-6 items-start">
        {/* Left Column: Delivery Details Card + Line Items Card */}
        <div className="min-w-0 space-y-6">
          {/* Card 1: Delivery details (2-column read-only text boxes matching Create GRN) */}
          <div className="rounded-card border border-border bg-surface p-6 space-y-5">
            <h2 className="type-subsection text-ink">Delivery details</h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-4 items-end">
              <div>
                <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                  Delivery No.
                </label>
                <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary select-all tabular-nums">
                  {displayDeliveryNo}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                  Purchase Order No.
                </label>
                <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary tabular-nums">
                  {displayPoNo}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                  Supplier
                </label>
                <div
                  className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary truncate"
                  title={displaySupplier}
                >
                  {displaySupplier}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                  Arrival Date
                </label>
                <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary tabular-nums">
                  {formatDate(arrivalDate)}
                </div>
              </div>

              {detail?.prNumber && (
                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Purchase Requisition Ref.
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary tabular-nums">
                    {detail.prNumber}
                  </div>
                </div>
              )}

              {detail?.carrier && (
                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Carrier / Truck
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary truncate">
                    {detail.carrier}
                  </div>
                </div>
              )}

              {detail?.trackingNumber && (
                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Tracking No.
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary tabular-nums">
                    {detail.trackingNumber}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Card 2: Delivery Line Items */}
          <div className="rounded-card border border-border bg-surface p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="space-y-0.5">
                <h2 className="type-subsection text-ink">Delivery line items</h2>
                <p className="type-caption text-ink-muted">
                  Declared supplier quantities awaiting Goods Receipt Note verification.
                </p>
              </div>
              {!loading && detail && (
                <span className="inline-flex items-center rounded-pill bg-status-purple-bg px-2.5 py-0.5 type-badge-compact text-primary tabular-nums">
                  {items.length} {items.length === 1 ? "item" : "items"}
                </span>
              )}
            </div>

            {loading ? (
              <ReceivingSkeleton />
            ) : (
              <div className="rounded-inner border border-input bg-surface overflow-hidden">
                <div className="overflow-x-auto custom-scrollbar">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="bg-page border-b border-divider whitespace-nowrap">
                        <th className="px-4 py-3 type-table-header text-ink-muted">Item name</th>
                        <th className="px-4 py-3 type-table-header text-ink-muted text-right">
                          Declared quantity
                        </th>
                        <th className="px-4 py-3 type-table-header text-ink-muted">
                          Unit of measure
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-divider">
                      {items.length === 0 ? (
                        <tr>
                          <td
                            colSpan={3}
                            className="px-4 py-10 text-center type-body-secondary text-ink-muted"
                          >
                            No line items found for this delivery.
                          </td>
                        </tr>
                      ) : (
                        items.map((item) => (
                          <tr
                            key={item.deliveryItemId}
                            className="hover:bg-page/70 transition-colors"
                          >
                            <td className="px-4 py-3.5 type-body font-medium text-ink whitespace-nowrap">
                              {item.itemName}
                            </td>
                            <td className="px-4 py-3.5 type-body font-semibold text-ink text-right whitespace-nowrap tabular-nums">
                              {Number(item.declaredQuantity || 0).toLocaleString()}
                            </td>
                            <td className="px-4 py-3.5 type-body-secondary text-ink-muted whitespace-nowrap">
                              {item.purchaseUomName || item.uomName || "Unit"}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Summary Card (Matching CreateGrnForm & GrnDetailsView) */}
        <div className="rounded-card border border-border bg-surface p-6 space-y-4">
          <h2 className="type-subsection text-ink">Delivery summary</h2>

          <dl className="space-y-3">
            <div className="flex items-start justify-between gap-3">
              <dt className="type-body-secondary text-ink-muted">Delivery No.</dt>
              <dd className="type-body-secondary font-medium text-ink text-right tabular-nums">
                {displayDeliveryNo}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-3">
              <dt className="type-body-secondary text-ink-muted">Purchase Order</dt>
              <dd className="type-body-secondary font-medium text-ink text-right tabular-nums">
                {displayPoNo}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-3">
              <dt className="type-body-secondary text-ink-muted">Supplier</dt>
              <dd className="type-body-secondary font-medium text-ink text-right">
                {displaySupplier}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-3">
              <dt className="type-body-secondary text-ink-muted">Arrival Date</dt>
              <dd className="type-body-secondary font-medium text-ink text-right tabular-nums">
                {formatDate(arrivalDate)}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-3">
              <dt className="type-body-secondary text-ink-muted">Status</dt>
              <dd className="text-right">
                <StatusBadge status={displayStatus} />
              </dd>
            </div>
            <div className="flex items-start justify-between gap-3">
              <dt className="type-body-secondary text-ink-muted">Line items</dt>
              <dd className="type-body-secondary font-medium text-ink text-right tabular-nums">
                {loading ? "…" : items.length}
              </dd>
            </div>
          </dl>

          <div className="pt-4 border-t border-divider flex items-baseline justify-between gap-3">
            <span className="type-label-field text-ink">Total declared</span>
            <span className="type-subsection text-primary tabular-nums">
              {loading ? "…" : `${totalDeclaredQty.toLocaleString()} units`}
            </span>
          </div>

          <p className="type-caption text-ink-muted leading-relaxed">
            Proceed to create a Goods Receipt Note to record physical counts and complete Quality
            Assurance inspection.
          </p>
        </div>
      </div>
    </div>
  );
}

export default DeliveryDetailsView;
