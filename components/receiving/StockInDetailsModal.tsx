"use client";

import React from "react";
import { QRCodeCanvas } from "qrcode.react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import ModalWrapper from "@/components/resources-suppliers/ModalWrapper";
import { ModalNativeCloseButton } from "@/components/shared/ModalCloseContext";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { StockIn, StockInLine } from "./types";
import { downloadStockInLabelPdf } from "./downloadStockInLabelPdf";

export interface StockInDetailsProps {
  stockIn: StockIn | null;
  onClose: () => void;
  onSuccess?: () => void;
  /** When true, omits outer page-container padding (e.g. embedded inside ReceivingFullPageProvider). */
  embedded?: boolean;
}

export interface StockInDetailsModalProps extends StockInDetailsProps {
  open: boolean;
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

interface StockInDetailsBodyProps extends StockInDetailsProps {
  variant: "page" | "modal";
}

function StockInDetailsBody({
  stockIn,
  onClose,
  variant,
  embedded = false,
}: StockInDetailsBodyProps) {
  if (!stockIn) return null;

  const lines = stockIn.lines ?? [];
  const hasAnyExpiry = lines.some((l) => Boolean(l.expiryDate));
  const totalUnitsPutIn = lines.reduce(
    (sum, l) => sum + (Number(l.quantityToStock) || 0),
    0
  );
  const formattedCommittedDate = formatDisplayDate(
    stockIn.committedAt || stockIn.createdAt
  );

  // Download individual label PDF
  const handleDownloadLabel = async (line: StockInLine) => {
    await downloadStockInLabelPdf({
      canvasId: `stockin-qr-canvas-${line.stockInLineId}`,
      headerTitle: "COMMISSARY INVENTORY LABEL",
      headerSubtitle: "Receiving Lot Traceability Tag",
      headerCode: stockIn.stockInNumber,
      grnNumber: stockIn.grnNumber,
      itemName: line.itemName,
      quantityToStock: line.quantityToStock,
      purchaseUomName: line.purchaseUomName,
      supplierName: stockIn.supplierName || "—",
      lotCode: line.lotCode,
      expiryDate: line.expiryDate,
      fallbackFileId: line.stockInLineId,
    });
  };

  // Download each item's QR label as an individual PDF file
  const handleDownloadAllLabels = async () => {
    for (let idx = 0; idx < lines.length; idx++) {
      await handleDownloadLabel(lines[idx]);
      if (idx < lines.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
    }
  };

  const containerClasses =
    variant === "page"
      ? embedded
        ? "space-y-6 pb-12 animate-page-in"
        : "page-container px-4 sm:px-8 w-full space-y-6 pb-12 animate-page-in"
      : "space-y-5";

  return (
    <>
      {/* Hidden QR Code Canvases for download extraction */}
      <div className="hidden" aria-hidden="true">
        {lines.map((line, idx) => {
          const qrPayload = JSON.stringify({
            stockIn: stockIn.stockInNumber,
            grn: stockIn.grnNumber,
            supply: line.itemName,
            supplier: stockIn.supplierName,
            lot: line.lotCode,
            ...(line.expiryDate ? { expiry: line.expiryDate.split("T")[0] } : {}),
            qty: line.quantityToStock,
            uom: line.purchaseUomName,
          });
          return (
            <div key={`qr-${line.stockInLineId ?? line.itemId}-${idx}`}>
              <QRCodeCanvas
                id={`stockin-qr-canvas-${line.stockInLineId}`}
                value={qrPayload}
                size={240}
                level="M"
              />
            </div>
          );
        })}
      </div>

      <div className={containerClasses}>
        {/* Page Header with Status Badge & Top-Right Actions (Matching GrnDetailsView & PRDetailsView) */}
        {variant === "page" && (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="type-page-title text-ink tabular-nums">
                  {stockIn.stockInNumber}
                </h1>
                <StatusBadge status={stockIn.status} />
              </div>
              <p className="type-body text-ink-muted">
                Stock-in details
                {stockIn.grnNumber ? ` · ${stockIn.grnNumber}` : ""}
                {stockIn.supplierName ? ` · ${stockIn.supplierName}` : ""}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {lines.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleDownloadAllLabels}
                  className="rounded-control border border-border bg-surface px-4 h-9 type-label-button-sm text-ink hover:bg-subtle shadow-none cursor-pointer inline-flex items-center gap-1.5"
                >
                  <Download className="w-4 h-4 text-primary" />
                  <span>Download All QR Labels</span>
                </Button>
              )}

              <Button
                type="button"
                onClick={onClose}
                className="rounded-control bg-primary text-on-brand px-5 h-9 type-label-button hover:bg-primary-hover shadow-none cursor-pointer"
              >
                Close
              </Button>
            </div>
          </div>
        )}

        {/* Modal-only compact status bar */}
        {variant === "modal" && (
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-divider">
            <div className="flex items-center gap-3">
              <StatusBadge status={stockIn.status} />
              <span className="type-caption text-ink-muted tabular-nums">
                {stockIn.grnNumber || "—"}
                {stockIn.supplierName ? ` · ${stockIn.supplierName}` : ""}
              </span>
            </div>
          </div>
        )}

        {/* Main 2-Column Layout (Matching GrnDetailsView) */}
        <div
          className={
            variant === "page"
              ? "grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_300px] 2xl:grid-cols-[minmax(0,1fr)_360px] gap-6 items-start"
              : "space-y-5"
          }
        >
          {/* Left Column */}
          <div className="min-w-0 space-y-6">
            {/* Card 1: Stock-In details */}
            <div className="rounded-card border border-border bg-surface p-6 space-y-5">
              <h2 className="type-subsection text-ink">Stock-In details</h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-4 items-end">
                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Stock-In No.
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary select-all tabular-nums">
                    {stockIn.stockInNumber}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Goods Receipt Note No.
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary tabular-nums">
                    {stockIn.grnNumber || "—"}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Supplier
                  </label>
                  <div
                    className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary truncate"
                    title={stockIn.supplierName || "—"}
                  >
                    {stockIn.supplierName || "—"}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Purchase Order No.
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary tabular-nums">
                    {stockIn.poNumber || "—"}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Committed By
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary truncate">
                    {stockIn.committedBy || stockIn.createdBy || "—"}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Committed Date
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary">
                    {formattedCommittedDate}
                  </div>
                </div>
              </div>
            </div>

            {/* Card 2: Committed items & QR labels */}
            <div className="rounded-card border border-border bg-surface p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="type-subsection text-ink">Committed items</h2>
                <span className="type-caption font-medium text-ink-muted tabular-nums">
                  {lines.length} {lines.length === 1 ? "item" : "items"}
                </span>
              </div>

              <div className="overflow-x-auto custom-scrollbar">
                <table className="w-full type-table-cell text-left border-collapse">
                  <thead>
                    <tr className="border-b border-divider whitespace-nowrap">
                      <th className="pb-2.5 pt-1 pr-3 type-table-header text-ink-muted font-medium">
                        Item
                      </th>
                      <th className="pb-2.5 pt-1 px-2 type-table-header text-ink-muted font-medium">
                        Unit
                      </th>
                      <th className="pb-2.5 pt-1 px-2 type-table-header text-ink-muted font-medium text-right">
                        Stock put in
                      </th>
                      <th className="pb-2.5 pt-1 px-2 type-table-header text-ink-muted font-medium text-right">
                        Previous stock
                      </th>
                      <th className="pb-2.5 pt-1 px-2 type-table-header text-ink-muted font-medium">
                        Lot No.
                      </th>
                      {hasAnyExpiry && (
                        <th className="pb-2.5 pt-1 px-2 type-table-header text-ink-muted font-medium">
                          Expiry date
                        </th>
                      )}
                      <th className="pb-2.5 pt-1 pl-2 type-table-header text-ink-muted font-medium text-right">
                        QR label
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-divider">
                    {lines.length > 0 ? (
                      lines.map((line, idx) => (
                        <tr
                          key={`${line.stockInLineId ?? line.itemId}-${idx}`}
                          className="hover:bg-page transition-colors"
                        >
                          <td className="py-3 pr-3 font-medium text-ink whitespace-nowrap">
                            {line.itemName}
                          </td>
                          <td className="py-3 px-2 text-ink-secondary whitespace-nowrap">
                            {line.purchaseUomName}
                          </td>
                          <td className="py-3 px-2 text-right font-semibold text-ink whitespace-nowrap tabular-nums">
                            {Number(line.quantityToStock ?? 0).toLocaleString()}
                          </td>
                          <td className="py-3 px-2 text-right text-ink-secondary whitespace-nowrap tabular-nums">
                            {Number(line.currentStockBeforeCommit ?? 0).toLocaleString()}
                          </td>
                          <td className="py-3 px-2 whitespace-nowrap">
                            <span className="inline-flex items-center rounded-sm border border-divider bg-page px-2 py-0.5 font-mono type-caption text-ink-strong tabular-nums">
                              {line.lotCode}
                            </span>
                          </td>
                          {hasAnyExpiry && (
                            <td className="py-3 px-2 type-caption text-ink-secondary whitespace-nowrap tabular-nums">
                              {line.expiryDate
                                ? formatDisplayDate(line.expiryDate)
                                : "No Expiry"}
                            </td>
                          )}
                          <td className="py-3 pl-2 text-right whitespace-nowrap">
                            <button
                              type="button"
                              title="Download printable QR label"
                              onClick={() => handleDownloadLabel(line)}
                              className="inline-flex items-center gap-1.5 h-7 rounded-control border border-border bg-surface px-2.5 type-caption font-medium text-ink hover:bg-subtle transition-colors cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5 text-ink-muted shrink-0" />
                              <span>Download</span>
                            </button>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td
                          colSpan={hasAnyExpiry ? 7 : 6}
                          className="py-8 text-center type-body-secondary text-ink-muted"
                        >
                          No items recorded on this Stock-In.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Modal-only Notes Card */}
            {variant === "modal" && stockIn.notes?.trim() && (
              <div className="rounded-card border border-border bg-surface p-5 space-y-2.5">
                <h2 className="type-subsection text-ink">Storage notes</h2>
                <div className="w-full rounded-control border border-input bg-page px-3.5 py-2.5 type-body-secondary text-ink leading-relaxed whitespace-pre-wrap">
                  {stockIn.notes}
                </div>
              </div>
            )}
          </div>

          {/* Right Column: Summary + Notes (Page Mode) */}
          {variant === "page" && (
            <div className="space-y-6 xl:sticky xl:top-5">
              <div className="rounded-card border border-border bg-surface p-6 space-y-4">
                <h2 className="type-subsection text-ink">Stock-In summary</h2>

                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-3 type-body-secondary">
                    <span className="text-ink-muted">Stock-In No.</span>
                    <span className="font-medium text-ink tabular-nums">
                      {stockIn.stockInNumber}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3 type-body-secondary">
                    <span className="text-ink-muted">GRN No.</span>
                    <span className="font-medium text-ink tabular-nums">
                      {stockIn.grnNumber || "—"}
                    </span>
                  </div>
                  {stockIn.poNumber && (
                    <div className="flex items-center justify-between gap-3 type-body-secondary">
                      <span className="text-ink-muted">Purchase Order</span>
                      <span className="font-medium text-ink tabular-nums">
                        {stockIn.poNumber}
                      </span>
                    </div>
                  )}
                  <div className="flex items-start justify-between gap-3 type-body-secondary">
                    <span className="text-ink-muted shrink-0">Supplier</span>
                    <span className="font-medium text-ink text-right break-words">
                      {stockIn.supplierName || "—"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3 type-body-secondary">
                    <span className="text-ink-muted">Committed Date</span>
                    <span className="font-medium text-ink">{formattedCommittedDate}</span>
                  </div>
                  <div className="flex items-center justify-between gap-3 type-body-secondary">
                    <span className="text-ink-muted">Committed By</span>
                    <span className="font-medium text-ink truncate max-w-[170px]">
                      {stockIn.committedBy || stockIn.createdBy || "—"}
                    </span>
                  </div>
                </div>

                <div className="border-t border-divider pt-3.5 flex items-center justify-between gap-3">
                  <span className="type-subsection text-ink">Total put in</span>
                  <span className="type-card-title text-primary tabular-nums">
                    {totalUnitsPutIn.toLocaleString()}{" "}
                    {totalUnitsPutIn === 1 ? "unit" : "units"}
                  </span>
                </div>
              </div>

              <div className="rounded-card border border-border bg-surface p-6 space-y-3">
                <h2 className="type-subsection text-ink">Storage notes</h2>
                <div
                  className={`w-full rounded-control border border-input bg-page px-3.5 py-2.5 type-body-secondary leading-relaxed whitespace-pre-wrap ${
                    stockIn.notes?.trim() ? "text-ink" : "text-ink-muted"
                  }`}
                >
                  {stockIn.notes?.trim() || "No storage notes recorded."}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Bottom Action Bar (Modal Mode Only) */}
        {variant === "modal" && (
          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-4 border-t border-divider">
            {lines.length > 0 && (
              <Button
                type="button"
                variant="outline"
                onClick={handleDownloadAllLabels}
                className="rounded-control border border-border bg-surface px-4 h-9 type-label-button-sm text-ink hover:bg-subtle shadow-none cursor-pointer inline-flex items-center gap-1.5"
              >
                <Download className="w-4 h-4 text-primary" />
                <span>Download All QR Labels</span>
              </Button>
            )}
            <ModalNativeCloseButton
              fallbackOnClose={onClose}
              className="rounded-control bg-primary text-on-brand px-5 h-9 type-label-button hover:bg-primary-hover transition-colors cursor-pointer"
            >
              Close
            </ModalNativeCloseButton>
          </div>
        )}
      </div>
    </>
  );
}

/**
 * Full-page Stock-In details view matching GrnDetailsView & PRDetailsView.
 */
export function StockInDetailsView(props: StockInDetailsProps) {
  return <StockInDetailsBody {...props} variant="page" />;
}

/**
 * Backward-compatible modal wrapper for tests or standalone modal callers.
 */
export default function StockInDetailsModal({
  stockIn,
  open,
  onClose,
  onSuccess,
}: StockInDetailsModalProps) {
  if (!stockIn) return null;

  return (
    <ModalWrapper
      open={open}
      title={`Stock-In Details — ${stockIn.stockInNumber}`}
      onClose={onClose}
      maxWidthPx={820}
    >
      <div className="px-6 py-5">
        <StockInDetailsBody
          stockIn={stockIn}
          onClose={onClose}
          onSuccess={onSuccess}
          variant="modal"
        />
      </div>
    </ModalWrapper>
  );
}
