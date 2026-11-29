"use client";

import React, { useEffect, useState } from "react";
import ModalWrapper from "./ModalWrapper";
import { ModalNativeCloseButton } from "@/components/shared/ModalCloseContext";
import { SupplyItem } from "./types";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { loadSupplyDetails } from "@/lib/resources-suppliers/actions";
import { Skeleton } from "@/components/ui/skeleton";

interface SupplyDetailsModalProps {
  item: SupplyItem | null;
  onClose: () => void;
  onEdit?: (item: SupplyItem) => void;
}

interface LinkedSupplier {
  supplierId: number;
  supplierName: string;
  supplierCode?: string;
  leadTimeDays?: number;
}

interface RecentOrder {
  poId: number;
  poNumber: string;
  orderDate: string;
  status: string;
  quantity: number;
  uomName: string;
}

export default function SupplyDetailsModal(props: SupplyDetailsModalProps) {
  return props.item ? <SupplyDetailsModalContent key={props.item.itemId} {...props} /> : null;
}

function SupplyDetailsModalContent({
  item,
  onClose,
  onEdit,
}: SupplyDetailsModalProps) {
  const [linkedSuppliers, setLinkedSuppliers] = useState<LinkedSupplier[]>([]);
  const [recentOrders, setRecentOrders] = useState<RecentOrder[]>([]);
  const [loading, setLoading] = useState(true);

  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    if (!item) return;
    loadSupplyDetails(item.itemId).then(data => {
      if (!cancelled) {
        setLinkedSuppliers(data.linkedSuppliers);
        setRecentOrders(data.recentOrders);
      }
    }).catch(() => {
      if (!cancelled) setError("Unable to load details. Close and reopen to try again.");
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [item]);

  if (!item) return null;

  const currentStock = item.currentStock ?? 0;
  const isLowStock = currentStock <= item.minStockLevel;
  const isOverStock = item.maxStockLevel > 0 && currentStock > item.maxStockLevel;

  const stockLabel = isLowStock ? "Low Stock" : isOverStock ? "Overstock" : "Normal";
  const stockSubLabel = isLowStock
    ? "Below reorder point"
    : isOverStock
    ? "Above max capacity"
    : "Within target range";
  const stockSubColor = isLowStock
    ? "text-status-amber-fg"
    : isOverStock
    ? "text-status-blue-fg"
    : "text-status-green-fg";
  const supplyCode = item.itemCode || `ITEM-${item.itemId}`;
  const categoryLabel = item.categoryName || "Raw Materials";

  return (
    <ModalWrapper
      open={!!item}
      title={item.itemName}
      titleBadge={
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusBadge status={item.isActive !== false ? "Active" : "Inactive"} />
          <StatusBadge status={stockLabel} />
        </div>
      }
      subtitle={`${supplyCode} · ${categoryLabel} · ${item.uomName}`}
      onClose={onClose}
      maxWidthPx={660}
      confirmOnClose={false}
      bodyClassName="min-h-0 flex-1 flex flex-col overflow-hidden"
    >
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-6 py-6 space-y-5 custom-scrollbar">
        {error && (
          <div
            role="alert"
            className="rounded-control border border-notice-danger-border bg-notice-danger-bg px-3.5 py-2.5 type-body-secondary text-notice-danger-text"
          >
            {error}
          </div>
        )}

        {/* Stock Status Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div className="rounded-card border border-border bg-surface p-4 shadow-card space-y-1">
            <span className="block type-caption font-medium text-ink-muted">Current Stock</span>
            <div className="flex items-baseline gap-1.5">
              <span className="type-stat-value text-ink tabular-nums">{currentStock}</span>
              <span className="type-body-secondary font-medium text-ink-muted">{item.uomName}</span>
            </div>
            <p className={`type-caption pt-0.5 ${stockSubColor}`}>{stockSubLabel}</p>
          </div>

          <div className="rounded-card border border-border bg-surface p-4 shadow-card space-y-1">
            <span className="block type-caption font-medium text-ink-muted">Min Stock Threshold</span>
            <div className="flex items-baseline gap-1.5">
              <span className="type-stat-value text-ink tabular-nums">{item.minStockLevel}</span>
              <span className="type-body-secondary font-medium text-ink-muted">{item.uomName}</span>
            </div>
            <p className="type-caption text-ink-muted pt-0.5">Reorder trigger point</p>
          </div>

          <div className="rounded-card border border-border bg-surface p-4 shadow-card space-y-1">
            <span className="block type-caption font-medium text-ink-muted">Max Stock Capacity</span>
            <div className="flex items-baseline gap-1.5">
              <span className="type-stat-value text-ink tabular-nums">{item.maxStockLevel}</span>
              <span className="type-body-secondary font-medium text-ink-muted">{item.uomName}</span>
            </div>
            <p className="type-caption text-ink-muted pt-0.5">Maximum stock holding</p>
          </div>
        </div>

        {/* Item Specifications */}
        <div className="rounded-inner border border-border bg-page px-4.5 py-4 grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-3.5">
          <div>
            <p className="type-caption text-ink-muted">Supply No.</p>
            <p className="type-body-secondary font-semibold text-ink mt-0.5">{item.itemCode || "-"}</p>
          </div>
          <div>
            <p className="type-caption text-ink-muted">Category</p>
            <p className="type-body-secondary font-semibold text-ink mt-0.5">{categoryLabel}</p>
          </div>
          <div>
            <p className="type-caption text-ink-muted">Unit of Measure (UOM)</p>
            <p className="type-body-secondary font-semibold text-ink mt-0.5">{item.uomName}</p>
          </div>
          <div>
            <p className="type-caption text-ink-muted">Status</p>
            <p className="type-body-secondary font-semibold text-ink mt-0.5">
              {item.isActive !== false ? "Active (In Circulation)" : "Inactive (Archived)"}
            </p>
          </div>
        </div>

        {/* Linked Suppliers */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-2">
            <h4 className="type-subsection text-ink">Linked Suppliers</h4>
            <span className="rounded-pill bg-status-purple-bg px-2.5 py-0.5 type-badge text-status-purple-fg">
              {linkedSuppliers.length} supplier{linkedSuppliers.length === 1 ? "" : "s"}
            </span>
          </div>

          <div className="rounded-card border border-border bg-surface overflow-hidden">
            {loading ? (
              <Skeleton aria-label="Loading details" className="m-4 h-16" />
            ) : linkedSuppliers.length === 0 ? (
              <div className="px-4 py-6 text-center space-y-1">
                <p className="type-body-secondary font-semibold text-ink">No suppliers linked yet</p>
                <p className="type-caption text-ink-muted">
                  Suppliers mapped to this item will automatically appear here.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-divider">
                {linkedSuppliers.map((s) => (
                  <div key={s.supplierId} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0 space-y-0.5">
                      <p className="type-body-secondary font-semibold text-ink truncate">{s.supplierName}</p>
                      {s.supplierCode && (
                        <p className="type-caption text-ink-muted">{s.supplierCode}</p>
                      )}
                    </div>
                    <div className="shrink-0 text-right">
                      {s.leadTimeDays != null && (
                        <p className="type-caption font-medium text-ink-secondary">
                          {s.leadTimeDays} days lead time
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Recent Orders */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-2">
            <h4 className="type-subsection text-ink">Recent Orders</h4>
            <span className="rounded-pill bg-status-gray-bg px-2.5 py-0.5 type-badge text-status-gray-fg">
              {recentOrders.length} order{recentOrders.length === 1 ? "" : "s"}
            </span>
          </div>

          <div className="table-card">
            {loading ? (
              <Skeleton aria-label="Loading details" className="m-4 h-16" />
            ) : recentOrders.length === 0 ? (
              <div className="px-4 py-6 text-center space-y-1">
                <p className="type-body-secondary font-semibold text-ink">No orders found</p>
                <p className="type-caption text-ink-muted">
                  Purchase orders for this item will appear here.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="table-head-row">
                    <tr>
                      <th className="table-th">Purchase Order No.</th>
                      <th className="table-th">Date</th>
                      <th className="table-th">Status</th>
                      <th className="table-th text-right">Qty</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentOrders.map((order, i) => (
                      <tr key={`${order.poId}-${i}`} className="table-row hover:bg-subtle/60">
                        <td className="table-td font-semibold text-primary">{order.poNumber}</td>
                        <td className="table-td text-ink-muted">
                          {new Date(order.orderDate).toLocaleDateString("en-PH", {
                            year: "numeric", month: "short", day: "numeric",
                          })}
                        </td>
                        <td className="table-td">
                          <StatusBadge status={order.status} />
                        </td>
                        <td className="table-td text-right font-semibold text-ink tabular-nums">
                          {order.quantity} {order.uomName}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Sticky Footer */}
      <div className="flex shrink-0 flex-col-reverse gap-3 border-t border-topbar bg-page px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="type-caption text-ink-muted">
          Supply No: {supplyCode} · {categoryLabel}
        </p>
        <div className="flex items-center justify-end gap-2.5">
          <ModalNativeCloseButton
            fallbackOnClose={onClose}
            className="h-9 rounded-control border border-border bg-surface px-4 type-label-button text-ink transition-colors hover:bg-subtle cursor-pointer"
          >
            Close
          </ModalNativeCloseButton>
          {onEdit && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onEdit(item);
              }}
              className="h-9 rounded-control bg-primary px-4 type-label-button text-on-brand transition-colors hover:bg-primary-hover cursor-pointer"
            >
              Edit Item
            </button>
          )}
        </div>
      </div>
    </ModalWrapper>
  );
}
