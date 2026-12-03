"use client";

import { StatusBadge } from "@/components/shared/StatusBadge";
import React, { useEffect, useState } from "react";
import ModalWrapper from "./ModalWrapper";
import { ModalCloseButton } from "@/components/shared/ModalCloseContext";
import { Supplier } from "./types";
import { loadSupplierDetails } from "@/lib/resources-suppliers/actions";
import { Skeleton } from "@/components/ui/skeleton";
import { Clock } from "lucide-react";

interface CatalogItem {
  itemId: number;
  itemName: string;
  supplierSku: string | null;
  unitPrice: number;
  currency: string;
  purchaseUomName: string;
  packSize: number;
  leadTimeDays: number;
  isPreferred: boolean;
}

interface RecentOrder {
  poId: number;
  poNumber: string;
  orderDate: string;
  status: string;
  totalAmount: number;
  itemCount: number;
}

interface SupplierDetailsModalProps {
  supplier: Supplier | null;
  onClose: () => void;
}

function formatDate(dateStr: string | null | undefined): string {
  if (!dateStr) return "-";
  const d = new Date(dateStr);
  return d.toLocaleDateString("en-PH", { year: "numeric", month: "short", day: "numeric" });
}

export default function SupplierDetailsModal(props: SupplierDetailsModalProps) {
  return props.supplier ? <SupplierDetailsModalContent key={props.supplier.supplierId} {...props} /> : null;
}

function SupplierDetailsModalContent({
  supplier,
  onClose,
}: SupplierDetailsModalProps) {
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [recentOrders, setRecentOrders] = useState<RecentOrder[]>([]);
  const [loading, setLoading] = useState(true);

  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    if (!supplier) return;
    loadSupplierDetails(supplier.supplierId).then(data => {
      if (!cancelled) {
        setCatalog(data.catalog);
        setRecentOrders(data.recentOrders);
      }
    }).catch(() => {
      if (!cancelled) setError("Unable to load details. Close and reopen to try again.");
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [supplier]);

  if (!supplier) return null;


  const supplierCode = supplier.supplierCode || `SUP-${supplier.supplierId}`;

  return (
    <ModalWrapper
      open={!!supplier}
      title={supplier.companyName}
      titleBadge={
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusBadge status={supplier.isActive ? "Active" : "Inactive"} />
          {supplier.supplierCode && (
            <span className="rounded-pill bg-status-gray-bg px-2.5 py-0.5 type-badge text-status-gray-fg">
              {supplier.supplierCode}
            </span>
          )}
        </div>
      }
      subtitle="Supplier Profile · Verified Partner Directory"
      onClose={onClose}
      maxWidthPx={680}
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

        {/* Contact Information */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-3.5 rounded-card border border-border bg-page px-4.5 py-4">
          <div className="min-w-0">
            <p className="type-caption text-ink-muted">Contact Person</p>
            <p className="type-body-secondary font-semibold text-ink mt-0.5 break-words">{supplier.contactPerson}</p>
          </div>
          <div className="min-w-0">
            <p className="type-caption text-ink-muted">Email Address</p>
            <p className="type-body-secondary font-semibold text-ink mt-0.5 break-all">{supplier.email}</p>
          </div>
          <div className="min-w-0">
            <p className="type-caption text-ink-muted">Phone Number</p>
            <p className="type-body-secondary font-semibold text-ink mt-0.5">{supplier.phone}</p>
          </div>
          <div className="min-w-0">
            <p className="type-caption text-ink-muted">Physical Address</p>
            <p className="type-body-secondary font-semibold text-ink mt-0.5 break-words">{supplier.address}</p>
          </div>
        </div>

        {/* Linked Supplies (no prices) */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-2">
            <h3 className="type-subsection text-ink">Linked Supplies</h3>
            <span className="rounded-pill bg-status-purple-bg px-2.5 py-0.5 type-badge text-status-purple-fg">
              {catalog.length} {catalog.length === 1 ? "item" : "items"}
            </span>
          </div>

          <div className="table-card">
            {loading ? (
              <Skeleton aria-label="Loading details" className="m-4 h-16 rounded-control" />
            ) : catalog.length === 0 ? (
              <div className="px-4 py-6 text-center type-body-secondary text-ink-muted">
                No items linked to this supplier.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="table-head-row">
                    <tr>
                      <th className="table-th">Item name</th>
                      <th className="table-th">Vendor SKU</th>
                      <th className="table-th">Pack size</th>
                      <th className="table-th">Lead time</th>
                      <th className="table-th">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {catalog.map((ci) => (
                      <tr key={ci.itemId} className="table-row hover:bg-subtle/60">
                        <td className="table-td font-semibold text-ink">{ci.itemName}</td>
                        <td className="table-td text-ink-muted">{ci.supplierSku || "-"}</td>
                        <td className="table-td text-ink-muted">
                          {ci.packSize > 1 ? `${ci.packSize} units/pack` : "Standard"}
                        </td>
                        <td className="table-td text-ink-muted">
                          <span className="inline-flex items-center gap-1 whitespace-nowrap">
                            <Clock size={12} className="shrink-0" /> {ci.leadTimeDays} days
                          </span>
                        </td>
                        <td className="table-td">
                          {ci.isPreferred ? (
                            <StatusBadge status="Preferred" />
                          ) : (
                            <span className="text-ink-disabled">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Recent Orders */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-2">
            <h3 className="type-subsection text-ink">Recent Orders</h3>
            <span className="rounded-pill bg-status-gray-bg px-2.5 py-0.5 type-badge text-status-gray-fg">
              {recentOrders.length} {recentOrders.length === 1 ? "order" : "orders"}
            </span>
          </div>

          <div className="table-card">
            {loading ? (
              <Skeleton aria-label="Loading details" className="m-4 h-16 rounded-control" />
            ) : recentOrders.length === 0 ? (
              <div className="px-4 py-6 text-center type-body-secondary text-ink-muted">
                No purchase orders found for this supplier.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="table-head-row">
                    <tr>
                      <th className="table-th">Purchase order No.</th>
                      <th className="table-th">Date</th>
                      <th className="table-th">Status</th>
                      <th className="table-th text-right">Quantity</th>
                      <th className="table-th text-right">Total amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentOrders.map((order) => (
                      <tr key={order.poId} className="table-row hover:bg-subtle/60">
                        <td className="table-td font-semibold text-primary">{order.poNumber}</td>
                        <td className="table-td text-ink-muted whitespace-nowrap">{formatDate(order.orderDate)}</td>
                        <td className="table-td">
                          <StatusBadge status={order.status} />
                        </td>
                        <td className="table-td text-right text-ink-muted tabular-nums whitespace-nowrap">
                          {order.itemCount} item{order.itemCount !== 1 ? "s" : ""}
                        </td>
                        <td className="table-td text-right font-semibold text-ink tabular-nums whitespace-nowrap">
                          ₱{Number(order.totalAmount).toLocaleString("en-PH", { minimumFractionDigits: 2 })}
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
          Supplier No: {supplierCode} · {catalog.length} linked {catalog.length === 1 ? "supply" : "supplies"}
        </p>
        <div className="flex items-center justify-end">
          <ModalCloseButton
            variant="outline"
            fallbackOnClose={onClose}
            className="h-9 rounded-control border border-border bg-surface px-4 type-label-button text-ink shadow-none transition-colors hover:bg-subtle cursor-pointer"
          >
            Close
          </ModalCloseButton>
        </div>
      </div>
    </ModalWrapper>
  );
}
