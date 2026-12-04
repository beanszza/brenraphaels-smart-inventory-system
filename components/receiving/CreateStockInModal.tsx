"use client";

import { ReceivingSkeleton } from "./ReceivingSkeleton";
import { receiving } from "@/lib/receiving/client";

import React, { useState, useEffect, useMemo } from "react";
import { AlertCircle, AlertTriangle, ChevronDown, Download } from "lucide-react";
import { QRCodeCanvas } from "qrcode.react";
import { Button } from "@/components/ui/button";
import ModalWrapper from "@/components/resources-suppliers/ModalWrapper";
import { ActionConfirmModal } from "@/components/shared/ActionConfirmModal";
import { StatusBadge } from "@/components/shared/StatusBadge";
import NestedDialog from "./NestedDialog";
import { GRN, StockIn } from "./types";
import { downloadStockInLabelPdf } from "./downloadStockInLabelPdf";
import { formatLotCode } from "@/lib/inventory/lot-code";

export interface CreateStockInFormProps {
  initialEligibleGrns?: GRN[];
  onClose: () => void;
  onSuccess: (stockIn: StockIn) => void;
  /** When true, omits outer page-container padding (e.g. embedded inside ReceivingFullPageProvider). */
  embedded?: boolean;
}

export interface CreateStockInModalProps extends CreateStockInFormProps {
  open: boolean;
}

interface StockInLineDraft {
  grnItemId?: number;
  itemId: number;
  itemName: string;
  categoryName?: string;
  purchaseUomId?: number;
  purchaseUomName: string;
  quantityToStock: number;
  currentStock: number;
  lotCode: string;
  expiryDate: string;
  notes: string;
}

function formatDisplayDate(raw?: string | Date | null): string {
  if (!raw) return "—";
  const d = raw instanceof Date ? raw : new Date(raw);
  if (isNaN(d.getTime())) return String(raw);
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function buildDraftedLines(
  grn: GRN,
  stockByItemId?: Map<number, { currentStock: number; categoryName?: string }>
): StockInLineDraft[] {
  const now = new Date();
  let seq = 1;

  return (grn.items || [])
    .filter((item) => Number(item.deliveredQuantity) > 0)
    .map((item) => {
      const invMatch = stockByItemId?.get(item.itemId);
      const currentStock = Number(item.currentStock ?? invMatch?.currentStock ?? 0);
      const categoryName = item.categoryName || invMatch?.categoryName || "Raw Material";
      const generatedLot = formatLotCode(categoryName, item.itemName, now, seq);
      seq++;

      return {
        grnItemId: item.grnItemId,
        itemId: item.itemId,
        itemName: item.itemName || `Item #${item.itemId}`,
        categoryName,
        purchaseUomId: item.purchaseUomId,
        purchaseUomName: item.purchaseUomName || "Unit",
        quantityToStock: Number(item.deliveredQuantity) || 0,
        currentStock,
        lotCode: generatedLot,
        expiryDate: item.expiryDate ? item.expiryDate.split("T")[0] : "",
        notes: item.notes || "",
      };
    });
}

interface CreateStockInBodyProps extends CreateStockInFormProps {
  active: boolean;
  variant: "page" | "modal";
}

function CreateStockInBody({
  active,
  variant,
  embedded = false,
  initialEligibleGrns,
  onClose,
  onSuccess,
}: CreateStockInBodyProps) {
  const [fetchedGrns, setFetchedGrns] = useState<GRN[]>([]);
  const grns = initialEligibleGrns !== undefined ? initialEligibleGrns : fetchedGrns;
  const [selectedGrnId, setSelectedGrnId] = useState<number | "">("");
  const [selectedGrn, setSelectedGrn] = useState<GRN | null>(null);
  const [lines, setLines] = useState<StockInLineDraft[]>([]);
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(initialEligibleGrns === undefined);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);

  useEffect(() => {
    if (!active || initialEligibleGrns !== undefined) return;
    let cancelled = false;
    receiving
      .listEligibleReceiptsForStockIn()
      .then(({ data }) => {
        if (cancelled) return;
        const list: GRN[] = Array.isArray(data?.data) ? data.data : [];
        setFetchedGrns(list);
      })
      .catch(() => {
        if (!cancelled) setError("Unable to load Goods Receipt Notes.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [active, initialEligibleGrns]);

  const handleSelectGrn = async (grnId: number) => {
    setSelectedGrnId(grnId);
    const grn = grns.find((g) => g.grnId === grnId);
    if (!grn) return;
    setSelectedGrn(grn);
    setError(null);

    // Fast path: preloaded eligible GRNs already carry items, categoryName, and currentStock
    const hasPreloadedItems =
      Array.isArray(grn.items) &&
      grn.items.length > 0 &&
      grn.items.every((item) => typeof item.currentStock === "number");

    if (hasPreloadedItems) {
      setLines(buildDraftedLines(grn));
      return;
    }

    // Fallback for callers that didn't preload stock balances
    setLoading(true);
    try {
      const [grnDetailRes, invRes] = await Promise.all([
        receiving.getReceipt(grnId),
        receiving.listStockBalances().catch(() => ({ data: { data: [] } })),
      ]);

      const fullGrn: GRN = grnDetailRes.data?.data || grn;
      const invList = Array.isArray(invRes.data?.data?.items)
        ? invRes.data.data.items
        : Array.isArray(invRes.data?.data)
        ? invRes.data.data
        : [];

      const stockMap = new Map<number, { currentStock: number; categoryName?: string }>();
      for (const i of invList as Array<{
        itemId: number;
        currentStock?: number;
        quantityOnHand?: number;
        categoryName?: string;
      }>) {
        stockMap.set(i.itemId, {
          currentStock: Number(i.currentStock ?? i.quantityOnHand ?? 0),
          categoryName: i.categoryName,
        });
      }

      setLines(buildDraftedLines(fullGrn, stockMap));
    } catch {
      setError("Failed to load Goods Receipt Note items and stock data.");
    } finally {
      setLoading(false);
    }
  };

  const handleDownloadLabel = async (line: StockInLineDraft, index: number) => {
    await downloadStockInLabelPdf({
      canvasId: `create-stockin-qr-canvas-${index}`,
      headerTitle: "BREN RAPHAEL'S",
      headerSubtitle: "INVENTORY IDENTIFICATION LABEL",
      headerCode: line.lotCode,
      grnNumber: selectedGrn?.grnNumber || "GRN",
      itemName: line.itemName,
      quantityToStock: line.quantityToStock,
      purchaseUomName: line.purchaseUomName,
      supplierName: selectedGrn?.supplierName || "—",
      lotCode: line.lotCode,
      expiryDate: line.expiryDate,
      fallbackFileId: `item-${line.itemId}`,
    });
  };

  const handleDownloadAllLabels = async () => {
    for (let idx = 0; idx < lines.length; idx++) {
      await handleDownloadLabel(lines[idx], idx);
      if (idx < lines.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
    }
  };

  const handleTryCommit = () => {
    if (!selectedGrnId || lines.length === 0) {
      setError("Please select a valid Goods Receipt Note with item lines.");
      return;
    }

    const invalidQty = lines.some((l) => Number(l.quantityToStock) <= 0);
    if (invalidQty) {
      setError("Every line item must have a quantity to stock greater than zero.");
      return;
    }

    const invalidLot = lines.some((l) => !l.lotCode.trim());
    if (invalidLot) {
      setError("Every line item must have a valid lot number.");
      return;
    }

    setConfirmOpen(true);
  };

  const executeCommit = async () => {
    setSubmitting(true);
    setError(null);

    try {
      const payload = {
        grnId: Number(selectedGrnId),
        notes: notes.trim() || undefined,
        submitForApproval: false,
        lines: lines.map((l) => ({
          grnItemId: l.grnItemId,
          itemId: l.itemId,
          purchaseUomId: l.purchaseUomId,
          quantityToStock: Number(l.quantityToStock),
          currentStockBeforeCommit: Number(l.currentStock),
          lotCode: l.lotCode.trim(),
          expiryDate: l.expiryDate ? `${l.expiryDate.split("T")[0]}T12:00:00Z` : undefined,
          notes: l.notes.trim() || undefined,
        })),
      };

      const { data } = await receiving.createStockIn(payload);
      if (!data?.success) {
        throw new Error(data?.message || "Failed to create and commit Stock-In record.");
      }

      setConfirmOpen(false);
      onSuccess(data.data);
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } }; message?: string };
      setError(
        e.response?.data?.message ||
          e.message ||
          "An unexpected error occurred while committing Stock-In."
      );
      setConfirmOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  const hasAnyExpiry = lines.some((l) => Boolean(l.expiryDate));
  const totalUnitsToStock = useMemo(
    () => lines.reduce((sum, l) => sum + (Number(l.quantityToStock) || 0), 0),
    [lines]
  );
  const formattedReceivedDate = formatDisplayDate(selectedGrn?.receivedDate);

  const containerClasses =
    variant === "page"
      ? embedded
        ? "space-y-6 pb-12 animate-page-in"
        : "page-container px-4 sm:px-8 w-full space-y-6 pb-12 animate-page-in"
      : "space-y-5";

  return (
    <>
      {/* Hidden QR Code Canvases for printable label generation */}
      <div className="hidden" aria-hidden="true">
        {lines.map((line, idx) => {
          const qrPayload = JSON.stringify({
            lot: line.lotCode,
            supply: line.itemName,
            grn: selectedGrn?.grnNumber || "GRN",
            supplier: selectedGrn?.supplierName || "—",
            qty: line.quantityToStock,
            uom: line.purchaseUomName,
            ...(line.expiryDate ? { expiry: line.expiryDate } : {}),
          });
          return (
            <div key={`qr-${line.itemId}-${idx}`}>
              <QRCodeCanvas
                id={`create-stockin-qr-canvas-${idx}`}
                value={qrPayload}
                size={240}
                level="M"
              />
            </div>
          );
        })}
      </div>

      <div className={containerClasses}>
        {/* Page Header with Top-Right Actions (Matching PR & GRN) */}
        {variant === "page" && (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <h1 className="type-page-title text-ink">Create Stock-In</h1>
              <p className="type-body text-ink-muted">
                Select an eligible Goods Receipt Note to review items, download QR labels, and commit to inventory.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => setConfirmCancelOpen(true)}
                disabled={submitting}
                className="rounded-control border border-border bg-surface px-4 h-9 type-label-button text-ink hover:bg-subtle shadow-none cursor-pointer"
              >
                Cancel
              </Button>
              <Button
                type="button"
                disabled={lines.length === 0 || submitting}
                onClick={handleTryCommit}
                className="rounded-control bg-primary text-on-brand px-4 h-9 type-label-button hover:bg-primary-hover shadow-none disabled:opacity-45 cursor-pointer"
              >
                {submitting ? "Committing…" : "Commit to Inventory"}
              </Button>
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-inner border border-notice-danger-border bg-notice-danger-bg px-3.5 py-2.5 type-caption text-notice-danger-text flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0 text-destructive" />
              <span className="font-medium">{error}</span>
            </div>
            <button
              type="button"
              onClick={() => setError(null)}
              className="type-caption font-semibold text-notice-danger-text hover:underline shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Main 2-Column Layout (Matching CreateGrnForm & CreatePRForm) */}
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
              <div className="flex items-center justify-between gap-2">
                <h2 className="type-subsection text-ink">Stock-In details</h2>
                {!loading && (
                  <span className="type-caption text-ink-muted tabular-nums">
                    {grns.length} eligible {grns.length === 1 ? "GRN" : "GRNs"}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-4 items-end">
                <div>
                  <label
                    htmlFor="create-stockin-grn-select"
                    className="mb-1.5 flex items-center gap-1 type-label-field text-ink-strong whitespace-nowrap"
                  >
                    <span>Goods Receipt Note</span>
                    <span className="text-destructive">*</span>
                  </label>
                  <div className="relative">
                    <select
                      id="create-stockin-grn-select"
                      value={selectedGrnId}
                      onChange={(e) => {
                        const id = Number(e.target.value);
                        if (id) handleSelectGrn(id);
                      }}
                      className={`w-full h-10 appearance-none rounded-control border border-input bg-surface pl-3.5 pr-9 type-body-secondary focus:outline-none focus:border-primary focus:ring-2 focus:ring-focus/30 transition-colors cursor-pointer ${
                        selectedGrnId ? "text-ink" : "text-ink-disabled"
                      }`}
                    >
                      <option value="" disabled>
                        {grns.length === 0
                          ? "No eligible GRNs available"
                          : "Select Goods Receipt Note..."}
                      </option>
                      {grns.map((g) => (
                        <option key={g.grnId} value={g.grnId} className="text-ink">
                          {g.grnNumber} — {g.supplierName}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="w-4 h-4 text-ink-muted pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Supplier
                  </label>
                  <div
                    className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary truncate"
                    title={selectedGrn?.supplierName || "—"}
                  >
                    {selectedGrn?.supplierName || "—"}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Purchase Order No.
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary tabular-nums">
                    {selectedGrn?.poNumber || "—"}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block type-label-field text-ink-strong whitespace-nowrap">
                    Received Date
                  </label>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary">
                    {formattedReceivedDate}
                  </div>
                </div>
              </div>
            </div>

            {/* Card 2: Items to commit */}
            <div className="rounded-card border border-border bg-surface p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="type-subsection text-ink">Items to stock in</h2>
                {lines.length > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleDownloadAllLabels}
                    className="rounded-control border border-border bg-surface px-3 h-8 type-caption font-medium text-ink hover:bg-subtle shadow-none cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5 text-primary shrink-0" />
                    <span>Download All QR Labels</span>
                  </Button>
                )}
              </div>

              {loading ? (
                <ReceivingSkeleton />
              ) : !selectedGrn || lines.length === 0 ? (
                <p className="py-8 text-center type-body-secondary text-ink-muted">
                  {grns.length === 0
                    ? "No Goods Receipt Notes are currently awaiting stock-in."
                    : "Select a Goods Receipt Note above to load items and lot QR labels."}
                </p>
              ) : (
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
                          Qty to stock
                        </th>
                        <th className="pb-2.5 pt-1 px-2 type-table-header text-ink-muted font-medium text-right">
                          Current stock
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
                      {lines.map((line, lineIndex) => (
                        <tr
                          key={`${line.grnItemId || line.itemId}-${lineIndex}`}
                          className="hover:bg-page transition-colors"
                        >
                          <td className="py-3 pr-3 font-medium text-ink whitespace-nowrap">
                            {line.itemName}
                          </td>
                          <td className="py-3 px-2 text-ink-secondary whitespace-nowrap">
                            {line.purchaseUomName}
                          </td>
                          <td className="py-3 px-2 text-right font-semibold text-ink whitespace-nowrap tabular-nums">
                            {line.quantityToStock.toLocaleString()}
                          </td>
                          <td className="py-3 px-2 text-right text-ink-secondary whitespace-nowrap tabular-nums">
                            {line.currentStock.toLocaleString()}
                          </td>
                          <td className="py-3 px-2 whitespace-nowrap">
                            <span className="inline-flex items-center rounded-sm border border-divider bg-page px-2 py-0.5 font-mono type-caption text-ink-strong tabular-nums">
                              {line.lotCode}
                            </span>
                          </td>
                          {hasAnyExpiry && (
                            <td className="py-3 px-2 type-caption text-ink-secondary whitespace-nowrap tabular-nums">
                              {line.expiryDate ? formatDisplayDate(line.expiryDate) : "No Expiry"}
                            </td>
                          )}
                          <td className="py-3 pl-2 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleDownloadLabel(line, lineIndex)}
                              className="inline-flex items-center gap-1.5 h-7 rounded-control border border-border bg-surface px-2.5 type-caption font-medium text-ink hover:bg-subtle transition-colors cursor-pointer"
                              title="Download printable QR label"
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
              )}
            </div>

            {/* Modal-only Notes Card */}
            {variant === "modal" && (
              <div className="rounded-card border border-border bg-surface p-5 space-y-2.5">
                <label
                  htmlFor="create-stockin-notes-modal"
                  className="block type-subsection text-ink"
                >
                  Notes
                </label>
                <textarea
                  id="create-stockin-notes-modal"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={2}
                  placeholder="Optional storage location or handling instructions..."
                  className="w-full rounded-control border border-input bg-surface px-3.5 py-2.5 type-body-secondary text-ink placeholder:text-ink-disabled focus:outline-none focus:border-primary focus:ring-2 focus:ring-focus/30 transition-colors resize-none"
                />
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
                    <span className="text-ink-muted">GRN No.</span>
                    <span className="font-medium text-ink tabular-nums">
                      {selectedGrn?.grnNumber || "—"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3 type-body-secondary">
                    <span className="text-ink-muted">Status</span>
                    {selectedGrn ? (
                      <StatusBadge status={selectedGrn.status} />
                    ) : (
                      <span className="font-medium text-ink-muted">—</span>
                    )}
                  </div>
                  <div className="flex items-start justify-between gap-3 type-body-secondary">
                    <span className="text-ink-muted shrink-0">Supplier</span>
                    <span className="font-medium text-ink text-right break-words">
                      {selectedGrn?.supplierName || "—"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3 type-body-secondary">
                    <span className="text-ink-muted">Purchase Order</span>
                    <span className="font-medium text-ink tabular-nums">
                      {selectedGrn?.poNumber || "—"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3 type-body-secondary">
                    <span className="text-ink-muted">Line Items</span>
                    <span className="font-medium text-ink tabular-nums">{lines.length}</span>
                  </div>
                </div>

                <div className="border-t border-divider pt-3.5 flex items-center justify-between gap-3">
                  <span className="type-subsection text-ink">Total units</span>
                  <span className="type-card-title text-primary tabular-nums">
                    {totalUnitsToStock.toLocaleString()}{" "}
                    {totalUnitsToStock === 1 ? "unit" : "units"}
                  </span>
                </div>
              </div>

              <div className="rounded-card border border-border bg-surface p-6 space-y-3">
                <label
                  htmlFor="create-stockin-notes"
                  className="block type-subsection text-ink"
                >
                  Storage notes
                </label>
                <textarea
                  id="create-stockin-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={3}
                  placeholder="Optional aisle, refrigeration, or handling notes..."
                  className="w-full rounded-control border border-input bg-surface px-3.5 py-2.5 type-body-secondary text-ink placeholder:text-ink-disabled focus:outline-none focus:border-primary focus:ring-2 focus:ring-focus/30 transition-colors resize-none"
                />
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer (Modal Mode Only) */}
        {variant === "modal" && (
          <div className="flex flex-wrap items-center justify-end gap-2 pt-4 border-t border-divider">
            <button
              type="button"
              onClick={() => setConfirmCancelOpen(true)}
              disabled={submitting}
              className="h-9 px-3.5 rounded-control border border-border bg-surface type-label-button-sm text-ink hover:bg-subtle transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={lines.length === 0 || submitting}
              onClick={handleTryCommit}
              className="h-9 px-4 rounded-control bg-primary type-label-button-sm text-on-brand hover:bg-primary-hover disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              {submitting ? "Committing…" : "Commit to Inventory"}
            </button>
          </div>
        )}
      </div>

      {/* Cancel Confirmation Modal */}
      <ActionConfirmModal
        open={confirmCancelOpen}
        title="Discard Stock-In?"
        subtitle={selectedGrn ? `GRN: ${selectedGrn.grnNumber}` : undefined}
        description="Are you sure you want to cancel? Any unsaved stock-in details or storage notes will be lost."
        confirmLabel="Discard & Leave"
        cancelLabel="Stay"
        onCancel={() => setConfirmCancelOpen(false)}
        onConfirm={() => {
          setConfirmCancelOpen(false);
          onClose();
        }}
      />

      {/* Confirmation Modal (Nested Radix Dialog) */}
      <NestedDialog
        open={confirmOpen}
        title="Commit Stock-In to Inventory"
        onClose={() => setConfirmOpen(false)}
        maxWidth={440}
      >
        <div className="flex flex-col items-center justify-center text-center">
          <div className="size-12 rounded-pill bg-subtle flex items-center justify-center mb-4 text-status-amber-fg">
            <AlertTriangle className="size-6" />
          </div>

          <h2 className="type-modal-title text-ink mb-1">
            Commit Stock-In to Inventory
          </h2>

          <p className="type-caption font-medium text-ink-muted mb-3 tabular-nums">
            GRN Reference:{" "}
            {grns.find((g) => g.grnId === Number(selectedGrnId))?.grnNumber || "N/A"}
          </p>

          <p className="type-body text-ink-secondary mb-6 leading-relaxed">
            Commit {lines.length} {lines.length === 1 ? "item" : "items"} ({totalUnitsToStock.toLocaleString()}{" "}
            {totalUnitsToStock === 1 ? "unit" : "units"}) to inventory? Stock balances and traceability lots will update immediately.
          </p>

          <div className="flex justify-center gap-3 w-full">
            <button
              type="button"
              onClick={() => setConfirmOpen(false)}
              disabled={submitting}
              className="flex-1 h-10 px-4 type-label-button text-ink border border-input bg-surface hover:bg-subtle rounded-control transition-colors disabled:opacity-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={executeCommit}
              className="flex-1 h-10 px-4 type-label-button bg-primary text-on-brand hover:bg-primary-hover rounded-control transition-colors disabled:opacity-50 cursor-pointer"
            >
              {submitting ? "Committing…" : "Confirm & Commit"}
            </button>
          </div>
        </div>
      </NestedDialog>
    </>
  );
}

/**
 * Full-page Create Stock-In form matching CreateGrnForm & CreatePRForm.
 */
export function CreateStockInForm(props: CreateStockInFormProps) {
  return <CreateStockInBody {...props} active variant="page" />;
}

/**
 * Backward-compatible modal wrapper for standalone modal callers or tests.
 */
export default function CreateStockInModal({
  open,
  initialEligibleGrns,
  onClose,
  onSuccess,
}: CreateStockInModalProps) {
  return (
    <ModalWrapper
      open={open}
      title="Create Stock-In"
      onClose={onClose}
      maxWidthPx={820}
    >
      <div className="px-6 py-5">
        <CreateStockInBody
          active={open}
          variant="modal"
          initialEligibleGrns={initialEligibleGrns}
          onClose={onClose}
          onSuccess={(saved) => {
            onSuccess(saved);
            onClose();
          }}
        />
      </div>
    </ModalWrapper>
  );
}
