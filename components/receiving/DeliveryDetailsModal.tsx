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
  const items = detail?.items ?? [];
  const totalDeclaredQty = items.reduce((sum, item) => sum + Number(item.declaredQuantity || 0), 0);

  return (
    <div className="space-y-5 animate-page-in">
      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="type-page-title text-ink">
              Delivery Details — {displayDeliveryNo}
            </h2>
            <StatusBadge status={displayStatus} />
          </div>
          <p className="mt-1 type-body text-ink-muted">
            {displayPoNo} · {displaySupplier}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            className="h-9 px-4 rounded-control border border-border bg-surface hover:bg-subtle type-label-button text-ink cursor-pointer shadow-none"
          >
            Close
          </Button>
          <Button
            type="button"
            onClick={() => onCreateGrn(delivery.deliveryId)}
            className="h-9 px-4 rounded-control bg-primary type-label-button text-on-brand hover:bg-primary-hover cursor-pointer shadow-none"
          >
            Create Goods Receipt Note for this Delivery
          </Button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-control border border-status-red/30 bg-status-red/10 p-3 type-caption text-status-red"
        >
          {error}
        </div>
      )}

      {/* 2-Column Body */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: Delivery Line Items */}
        <div className="xl:col-span-8 min-w-0">
          <div className="rounded-card border border-border bg-surface p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="type-label-field text-ink-strong">Delivery Line Items</div>
                <p className="type-caption text-ink-muted mt-0.5">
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
              <div className="overflow-x-auto custom-scrollbar">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-divider whitespace-nowrap">
                      <th className="pb-2.5 pr-4 type-table-header text-ink-muted">Item name</th>
                      <th className="pb-2.5 pr-4 type-table-header text-ink-muted text-right">
                        Declared quantity
                      </th>
                      <th className="pb-2.5 type-table-header text-ink-muted">Unit of measure</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-divider">
                    {items.length === 0 ? (
                      <tr>
                        <td
                          colSpan={3}
                          className="py-10 text-center type-body-secondary text-ink-muted"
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
                          <td className="py-3 pr-4 type-body font-medium text-ink whitespace-nowrap">
                            {item.itemName}
                          </td>
                          <td className="py-3 pr-4 type-body font-semibold text-ink text-right whitespace-nowrap tabular-nums">
                            {Number(item.declaredQuantity || 0).toLocaleString()}
                          </td>
                          <td className="py-3 type-body-secondary text-ink-muted whitespace-nowrap">
                            {item.purchaseUomName || item.uomName || "Unit"}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Right: Delivery Summary Card */}
        <div className="xl:col-span-4 min-w-0">
          <div className="rounded-card border border-border bg-surface p-5 space-y-4">
            <div className="type-label-field text-ink">Delivery summary</div>

            <dl className="space-y-2.5 text-sm">
              <div className="flex items-start justify-between gap-3">
                <dt className="type-caption text-ink-muted">Delivery No.</dt>
                <dd className="type-body-secondary font-medium text-ink text-right tabular-nums">
                  {displayDeliveryNo}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="type-caption text-ink-muted">Purchase Order</dt>
                <dd className="type-body-secondary font-medium text-ink text-right tabular-nums">
                  {displayPoNo}
                </dd>
              </div>
              {detail?.prNumber && (
                <div className="flex items-start justify-between gap-3">
                  <dt className="type-caption text-ink-muted">PR Reference</dt>
                  <dd className="type-body-secondary font-medium text-ink text-right tabular-nums">
                    {detail.prNumber}
                  </dd>
                </div>
              )}
              <div className="flex items-start justify-between gap-3">
                <dt className="type-caption text-ink-muted">Supplier</dt>
                <dd className="type-body-secondary font-medium text-ink text-right">
                  {displaySupplier}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="type-caption text-ink-muted">Status</dt>
                <dd className="text-right">
                  <StatusBadge status={displayStatus} />
                </dd>
              </div>
              {detail?.carrier && (
                <div className="flex items-start justify-between gap-3">
                  <dt className="type-caption text-ink-muted">Carrier / Truck</dt>
                  <dd className="type-body-secondary font-medium text-ink text-right">
                    {detail.carrier}
                  </dd>
                </div>
              )}
              {detail?.trackingNumber && (
                <div className="flex items-start justify-between gap-3">
                  <dt className="type-caption text-ink-muted">Tracking No.</dt>
                  <dd className="type-body-secondary font-medium text-ink text-right tabular-nums">
                    {detail.trackingNumber}
                  </dd>
                </div>
              )}
              {detail?.estimatedArrival && (
                <div className="flex items-start justify-between gap-3">
                  <dt className="type-caption text-ink-muted">Estimated arrival</dt>
                  <dd className="type-body-secondary font-medium text-ink text-right tabular-nums">
                    {formatDate(detail.estimatedArrival)}
                  </dd>
                </div>
              )}
              {(detail?.actualArrival || delivery.actualArrival) && (
                <div className="flex items-start justify-between gap-3">
                  <dt className="type-caption text-ink-muted">Actual arrival</dt>
                  <dd className="type-body-secondary font-medium text-ink text-right tabular-nums">
                    {formatDate(detail?.actualArrival || delivery.actualArrival)}
                  </dd>
                </div>
              )}
            </dl>

            <div className="pt-3 border-t border-divider flex items-baseline justify-between gap-3">
              <span className="type-label-field text-ink">Total declared</span>
              <span className="type-body-strong text-primary tabular-nums">
                {loading ? "…" : `${totalDeclaredQty.toLocaleString()} units`}
              </span>
            </div>

            <p className="type-caption text-ink-muted">
              Proceed to create a Goods Receipt Note to record physical counts and complete QA inspection.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default DeliveryDetailsView;
