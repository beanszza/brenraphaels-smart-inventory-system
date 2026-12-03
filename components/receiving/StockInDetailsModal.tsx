"use client";

import React from "react";
import { QRCodeCanvas } from "qrcode.react";
import { Download } from "lucide-react";
import ModalWrapper from "@/components/resources-suppliers/ModalWrapper";
import { ModalNativeCloseButton } from "@/components/shared/ModalCloseContext";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { StockIn, StockInLine } from "./types";
import { downloadStockInLabelPdf } from "./downloadStockInLabelPdf";

interface Props {
  stockIn: StockIn | null;
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export default function StockInDetailsModal({ stockIn, open, onClose }: Props) {
  if (!stockIn) return null;

  const lines = stockIn.lines ?? [];
  const hasAnyExpiry = lines.some((l) => Boolean(l.expiryDate));
  const totalUnitsPutIn = lines.reduce(
    (sum, l) => sum + (Number(l.quantityToStock) || 0),
    0
  );

  const formattedCommittedDate = (() => {
    const raw = stockIn.committedAt || stockIn.createdAt;
    if (!raw) return "—";
    const d = new Date(raw);
    return isNaN(d.getTime())
      ? raw
      : d.toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
          year: "numeric",
        });
  })();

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

  return (
    <ModalWrapper
      open={open}
      title={`Stock-In Details — ${stockIn.stockInNumber}`}
      titleBadge={<StatusBadge status={stockIn.status} />}
      subtitle="Review committed traceability lots, stock snapshots, and download printable QR labels."
      onClose={onClose}
      maxWidthPx={820}
      bodyClassName="flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden"
    >
      {/* Hidden QR Code SVGs for download extraction */}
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

      {/* Scrollable Modal Body */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-6 py-5 space-y-5 custom-scrollbar text-ink">
        {/* Summary Strip */}
        <div className="rounded-inner border border-topbar bg-page px-4 py-3.5 grid grid-cols-2 sm:grid-cols-4 gap-x-5 gap-y-3">
          <div className="min-w-0 space-y-1">
            <span className="block type-caption text-ink-muted">GRN Reference</span>
            <span className="block type-body-strong text-ink tabular-nums truncate">
              {stockIn.grnNumber || "—"}
            </span>
          </div>

          <div className="min-w-0 space-y-1">
            <span className="block type-caption text-ink-muted">Supplier</span>
            <span
              className="block type-body-strong text-ink truncate"
              title={stockIn.supplierName || "—"}
            >
              {stockIn.supplierName || "—"}
            </span>
          </div>

          <div className="min-w-0 space-y-1">
            <span className="block type-caption text-ink-muted">Committed By</span>
            <span
              className="block type-body-strong text-ink truncate"
              title={stockIn.committedBy || stockIn.createdBy || "—"}
            >
              {stockIn.committedBy || stockIn.createdBy || "—"}
            </span>
          </div>

          <div className="min-w-0 space-y-1 sm:text-right">
            <span className="block type-caption text-ink-muted">Committed On</span>
            <span className="block type-body-strong text-ink tabular-nums">
              {formattedCommittedDate}
            </span>
          </div>
        </div>

        {/* Items & Traceability Lots Section */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <span className="type-label-field text-ink-strong">
                  Committed items
                </span>
                <span className="inline-flex items-center rounded-pill bg-status-purple-bg px-2 py-0.5 type-badge-compact text-primary tabular-nums">
                  {lines.length} {lines.length === 1 ? "item" : "items"}
                </span>
              </div>
              <p className="type-caption text-ink-muted">
                Traceability lots recorded in inventory with printable QR labels.
              </p>
            </div>

            {lines.length > 0 && (
              <button
                type="button"
                onClick={handleDownloadAllLabels}
                className="inline-flex items-center gap-1.5 h-8 rounded-control border border-border bg-surface px-3 type-caption font-medium text-ink hover:bg-subtle transition-colors cursor-pointer shrink-0"
              >
                <Download className="w-3.5 h-3.5 text-primary shrink-0" />
                <span>Download All QR Labels</span>
              </button>
            )}
          </div>

          <div className="rounded-inner border border-input bg-surface overflow-hidden">
            <div className="overflow-x-auto custom-scrollbar">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="bg-surface border-b border-topbar whitespace-nowrap">
                    <th className="px-3 py-2.5 type-table-header text-ink-muted">
                      Supply name
                    </th>
                    <th className="px-3 py-2.5 type-table-header text-ink-muted">
                      UOM
                    </th>
                    <th className="px-3 py-2.5 type-table-header font-medium text-ink-muted text-right">
                      Stock put in
                    </th>
                    <th className="px-3 py-2.5 type-table-header text-ink-muted text-right">
                      Previous stock
                    </th>
                    <th className="px-3 py-2.5 type-table-header text-ink-muted">
                      Lot No.
                    </th>
                    {hasAnyExpiry && (
                      <th className="px-3 py-2.5 type-table-header text-ink-muted">
                        Expiry date
                      </th>
                    )}
                    <th className="px-3 py-2.5 type-table-header text-ink-muted text-right">
                      QR label
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-divider">
                  {lines.map((line, idx) => (
                    <tr
                      key={`${line.stockInLineId ?? line.itemId}-${idx}`}
                      className="bg-surface hover:bg-page transition-colors"
                    >
                      <td className="px-3 py-2.5 type-table-cell font-medium text-ink whitespace-nowrap">
                        {line.itemName}
                      </td>
                      <td className="px-3 py-2.5 type-table-cell text-ink-muted whitespace-nowrap">
                        {line.purchaseUomName}
                      </td>
                      <td className="px-3 py-2.5 type-table-cell text-right font-semibold text-ink whitespace-nowrap tabular-nums">
                        {Number(line.quantityToStock ?? 0).toLocaleString()}
                      </td>
                      <td className="px-3 py-2.5 type-table-cell text-right text-ink-muted whitespace-nowrap tabular-nums">
                        {Number(line.currentStockBeforeCommit ?? 0).toLocaleString()}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span className="inline-flex items-center rounded-sm border border-divider bg-page px-2 py-0.5 font-mono type-caption text-ink-strong tabular-nums">
                          {line.lotCode}
                        </span>
                      </td>
                      {hasAnyExpiry && (
                        <td className="px-3 py-2.5 type-caption text-ink-muted whitespace-nowrap tabular-nums">
                          {line.expiryDate
                            ? new Date(line.expiryDate).toLocaleDateString("en-US", {
                                year: "numeric",
                                month: "2-digit",
                                day: "2-digit",
                              })
                            : "No Expiry"}
                        </td>
                      )}
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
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
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Notes (if recorded) */}
        {stockIn.notes?.trim() && (
          <div className="space-y-1.5">
            <span className="block type-label-field text-ink-strong">
              Stock-In Notes / Storage Instructions
            </span>
            <div className="rounded-control border border-topbar bg-page px-3.5 py-2.5 type-body-secondary text-ink whitespace-pre-wrap">
              {stockIn.notes}
            </div>
          </div>
        )}
      </div>

      {/* Pinned Modal Footer */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 border-t border-topbar bg-page px-6 py-3.5">
        <p className="type-caption text-ink-muted tabular-nums">
          {lines.length} {lines.length === 1 ? "item" : "items"} ·{" "}
          {totalUnitsPutIn.toLocaleString()} total{" "}
          {totalUnitsPutIn === 1 ? "unit" : "units"} committed
        </p>
        <div className="flex items-center gap-2 ml-auto">
          <ModalNativeCloseButton
            fallbackOnClose={onClose}
            className="h-9 px-4 rounded-control border border-border bg-surface type-label-button-sm text-ink hover:bg-subtle transition-colors cursor-pointer"
          >
            Close
          </ModalNativeCloseButton>
        </div>
      </div>
    </ModalWrapper>
  );
}
