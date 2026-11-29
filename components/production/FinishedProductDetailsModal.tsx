"use client";

import React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X, Pencil, Trash2 } from "lucide-react";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { parseVariantComponents } from "@/lib/production/sku";
import { FinishedProductItem } from "./types";

interface FinishedProductDetailsModalProps {
  open: boolean;
  product: FinishedProductItem | null;
  allProducts: FinishedProductItem[];
  onClose: () => void;
  onEdit: (product: FinishedProductItem) => void;
  onDelete: (product: FinishedProductItem) => void;
}

const UOM_UNIT_LABELS: Record<string, string> = {
  G: "g",
  KG: "kg",
  ML: "mL",
  L: "L",
  OZ: "oz",
};

export default function FinishedProductDetailsModal({
  open,
  product,
  onClose,
  onEdit,
  onDelete,
}: FinishedProductDetailsModalProps) {
  if (!open || !product) return null;

  const parsed = parseVariantComponents(product.variant, product.uomName);
  const packagingType = product.packagingType || parsed.packagingType || "Jar";
  const contentSize = product.contentSize || parsed.contentSize || "";
  const contentUom = (product.contentUom || parsed.uom || "").toUpperCase();
  const contentUnitLabel = UOM_UNIT_LABELS[contentUom] || contentUom;
  const contentSizeDisplay = contentSize
    ? `${contentSize}${contentUnitLabel ? ` ${contentUnitLabel}` : ""}`
    : "—";

  const totalStock = Number(product.currentStock) || 0;
  const minStock = Number(product.minStockLevel) || 10;
  const maxStock = Number(product.maxStockLevel) || 100;
  const anyActive = product.isActive !== false;

  const stockPct =
    maxStock > 0 ? Math.min(100, Math.max(0, Math.round((totalStock / maxStock) * 100))) : 0;

  const stockDotClass =
    totalStock <= 0
      ? "bg-ink-disabled"
      : totalStock <= minStock
        ? "bg-warning"
        : "bg-success";

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[100020] bg-scrim animate-in fade-in duration-150" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-1/2 z-[100021] flex max-h-[88vh] w-[calc(100%-2rem)] max-w-[560px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-modal border border-border bg-surface shadow-modal outline-none animate-in fade-in zoom-in-95 duration-150"
        >
          <Dialog.Title className="sr-only">{product.itemName}</Dialog.Title>

          {/* ── Sticky Header ── */}
          <div className="flex items-start justify-between gap-3 border-b border-topbar bg-surface px-6 pt-5 pb-4 shrink-0">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="type-modal-title text-ink truncate">{product.itemName}</h2>
                <StatusBadge status={anyActive ? "Active" : "Inactive"} />
              </div>
              <p className="mt-0.5 type-body-secondary text-ink-muted">
                {product.categoryName || "Finished Goods"} · {product.variant || "Standard"}
              </p>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control text-ink-muted hover:bg-subtle hover:text-ink transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* ── Scrollable Body ── */}
          <div className="flex-1 overflow-y-auto custom-scrollbar px-6 py-5 space-y-5 bg-surface">
            {/* 3x2 Specification Metadata Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-3.5">
              <div className="min-w-0 space-y-0.5">
                <p className="type-caption text-ink-muted">Variant</p>
                <p className="type-table-id text-ink truncate">
                  {product.variant || "Standard"}
                </p>
              </div>
              <div className="min-w-0 space-y-0.5">
                <p className="type-caption text-ink-muted">Packaging</p>
                <p className="type-table-id text-ink truncate">{packagingType}</p>
              </div>
              <div className="min-w-0 space-y-0.5">
                <p className="type-caption text-ink-muted">Content size</p>
                <p className="type-table-id text-ink tabular-nums truncate">
                  {contentSizeDisplay}
                </p>
              </div>
              <div className="min-w-0 space-y-0.5">
                <p className="type-caption text-ink-muted">SKU</p>
                <p className="type-table-id text-primary tabular-nums truncate">
                  {product.sku || "—"}
                </p>
              </div>
              <div className="min-w-0 space-y-0.5">
                <p className="type-caption text-ink-muted">Category</p>
                <p className="type-table-id text-ink truncate">
                  {product.categoryName || "Finished Goods"}
                </p>
              </div>
              <div className="min-w-0 space-y-0.5">
                <p className="type-caption text-ink-muted">Status</p>
                <p className="type-table-id text-ink">
                  {anyActive ? "Active" : "Inactive"}
                </p>
              </div>
            </div>

            {/* Unified Stock & Thresholds Band */}
            <div className="rounded-inner border border-input bg-page px-4 py-3.5 space-y-3">
              <div className="grid grid-cols-3 gap-4">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`h-[7px] w-[7px] shrink-0 rounded-pill ${stockDotClass}`}
                      aria-hidden="true"
                    />
                    <span className="type-caption text-ink-muted truncate">Current stock</span>
                  </div>
                  <div className="flex items-baseline gap-1">
                    <span className="type-modal-title text-ink tabular-nums">
                      {totalStock}
                    </span>
                    <span className="type-caption text-ink-muted">
                      {totalStock === 1 ? "unit" : "units"}
                    </span>
                  </div>
                </div>

                <div className="min-w-0 space-y-0.5">
                  <span className="block type-caption text-ink-muted truncate">Min threshold</span>
                  <div className="flex items-baseline gap-1">
                    <span className="type-modal-title text-ink tabular-nums">
                      {minStock}
                    </span>
                    <span className="type-caption text-ink-muted">units</span>
                  </div>
                </div>

                <div className="min-w-0 space-y-0.5">
                  <span className="block type-caption text-ink-muted truncate">Max capacity</span>
                  <div className="flex items-baseline gap-1">
                    <span className="type-modal-title text-ink tabular-nums">
                      {maxStock}
                    </span>
                    <span className="type-caption text-ink-muted">units</span>
                  </div>
                </div>
              </div>

              {/* Slim Stock Level Progress Track */}
              <div
                className="h-[5px] w-full overflow-hidden rounded-pill bg-input"
                role="progressbar"
                aria-label="Inventory stock level"
                aria-valuenow={totalStock}
                aria-valuemin={0}
                aria-valuemax={maxStock}
              >
                <div
                  className="h-full rounded-pill bg-primary transition-[width] duration-300"
                  style={{ width: `${stockPct}%` }}
                />
              </div>
            </div>

            {/* Description (clean typography, only when present) */}
            {product.description && (
              <div className="space-y-1">
                <p className="type-caption font-medium text-ink-muted">Description</p>
                <p className="type-body-secondary text-ink-strong leading-relaxed">
                  {product.description}
                </p>
              </div>
            )}
          </div>

          {/* ── Sticky Footer ── */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-topbar bg-page px-6 py-3.5 shrink-0">
            <p className="type-caption text-ink-muted">
              Products with inventory stock cannot be deleted.
            </p>

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={onClose}
                className="h-9 rounded-control border border-border bg-surface px-3.5 type-label-button text-ink hover:bg-subtle transition-colors cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => onDelete(product)}
                className="inline-flex h-9 items-center gap-1.5 rounded-control border border-notice-danger-border bg-notice-danger-bg px-3.5 type-label-button text-destructive hover:bg-status-red-bg transition-colors cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>
              <button
                type="button"
                onClick={() => onEdit(product)}
                className="inline-flex h-9 items-center gap-1.5 rounded-control bg-primary px-3.5 type-label-button text-on-brand hover:bg-primary-hover transition-colors cursor-pointer"
              >
                <Pencil className="h-3.5 w-3.5" />
                Edit product
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
