"use client";
import { FilterRow, StatusTabs } from "@/components/shared/StatusTabs";
import { FilterSelect } from "@/components/shared/FilterSelect";
import { ProductionSkeleton } from "./ProductionSkeleton";
import { listBatches as productionListBatches } from "@/app/actions/production/batches";
import { commitBatchInventory as productionCommitBatchInventory } from "@/app/actions/production/batch-add-to-inventory";

import React, { useState, useCallback, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { listItems } from "@/app/actions/production/lookups";
import { actionResponse } from "@/lib/resources/action-response";
import { toast } from "sonner";
import { Plus, MoreHorizontal, Eye, ArrowDownToLine, ChevronDown, RefreshCw } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SearchInput } from "@/components/shared/SearchInput";
import { StatusBadge } from "@/components/shared/StatusBadge";
import ActionConfirmModal from "@/components/shared/ActionConfirmModal";
import { resolveStaffName } from "@/lib/orders/dto";
import { useIsAdmin } from "@/context/StaffContext";

/* eslint-disable @typescript-eslint/no-explicit-any -- Preserve existing production batch DTO shapes. */

interface ProductionStockInTabProps {
  initialRows: any[];
  initialItems: any[];
  currentUser?: string;
  onViewOpenChange?: (open: boolean) => void;
}

export default function ProductionStockInTab({
  initialRows,
  initialItems,
  onViewOpenChange,
}: ProductionStockInTabProps) {
  const isAdmin = useIsAdmin();
  const [batches, setBatches] = useState<any[]>(initialRows);
  const [inventoryItems, setInventoryItems] = useState<any[]>(initialItems);
  const [loading, setLoading] = useState<boolean>(false);

  // Filter & Search states (matching Inbound Processing Stock-In layout)
  const [subTab, setSubTab] = useState<"all" | "pending" | "history">("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [productFilter, setProductFilter] = useState<string>("All");
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">("newest");

  // Full-Page View State: "Create & Commit Stock-In"
  const [isStockInModalOpen, setIsStockInModalOpen] = useState<boolean>(false);
  const [modalSelectedBatchId, setModalSelectedBatchId] = useState<number | "">("");
  const [stockInNotes, setStockInNotes] = useState<string>("");
  const [committing, setCommitting] = useState<boolean>(false);
  const [confirmCommitModal, setConfirmCommitModal] = useState<boolean>(false);
  const [confirmCancelCreate, setConfirmCancelCreate] = useState<boolean>(false);

  // Full-Page View State: "Stock-In Details"
  const [viewingBatch, setViewingBatch] = useState<any | null>(null);
  const [isDetailsModalOpen, setIsDetailsModalOpen] = useState<boolean>(false);

  // Fetch batches & inventory reference
  const fetchBatches = useCallback(async () => {
    setLoading(true);
    try {
      const [batchesRes, invRes] = await Promise.all([
        actionResponse(productionListBatches()),
        actionResponse(listItems()),
      ]);

      const batchList = Array.isArray(batchesRes.data)
        ? batchesRes.data
        : Array.isArray(batchesRes.data?.data)
          ? batchesRes.data.data
          : [];
      setBatches(batchList);

      const invList = Array.isArray(invRes.data?.data?.items)
        ? invRes.data.data.items
        : Array.isArray(invRes.data?.data)
          ? invRes.data.data
          : [];
      setInventoryItems(invList);
    } catch (err: any) {
      console.error(err);
      toast.error("Failed to load batches for stock-in.");
    } finally {
      setLoading(false);
    }
  }, []);


  // Derived unique product names for dropdown filter
  const uniqueProducts = useMemo(() => {
    return Array.from(new Set(batches.map((b) => b.productName).filter(Boolean)));
  }, [batches]);

  // Status Filter splits
  const pendingBatches = useMemo(() => {
    return batches.filter((b) => b.status === "For Stock-in");
  }, [batches]);

  const historyBatches = useMemo(() => {
    return batches.filter((b) => b.status === "Stocked In" || b.status === "Completed");
  }, [batches]);

  const allBatches = useMemo(() => {
    return batches.filter(
      (b) => b.status === "For Stock-in" || b.status === "Stocked In" || b.status === "Completed"
    );
  }, [batches]);

  // Filtered batches according to subTab, search, product filter, and sort order
  const displayedBatches = useMemo(() => {
    let list = subTab === "all" ? allBatches : subTab === "pending" ? pendingBatches : historyBatches;

    if (productFilter !== "All") {
      list = list.filter((b) => b.productName === productFilter);
    }

    const q = searchQuery.toLowerCase().trim();
    if (q) {
      list = list.filter(
        (b) =>
          b.batchNumber?.toLowerCase().includes(q) ||
          (b.reqNumber && b.reqNumber.toLowerCase().includes(q)) ||
          b.productName?.toLowerCase().includes(q) ||
          (b.fgLotCode && b.fgLotCode.toLowerCase().includes(q))
      );
    }

    return [...list].sort((a, b) => {
      const timeA = new Date(a.completedDate || a.packagedAt || a.productionDate || 0).getTime();
      const timeB = new Date(b.completedDate || b.packagedAt || b.productionDate || 0).getTime();
      const diff = timeA - timeB || Number(a.batchId ?? 0) - Number(b.batchId ?? 0);
      return sortOrder === "newest" ? -diff : diff;
    });
  }, [subTab, allBatches, pendingBatches, historyBatches, productFilter, searchQuery, sortOrder]);

  // Currently selected batch inside the modal
  const selectedBatchInModal = useMemo(() => {
    if (!modalSelectedBatchId) return null;
    return batches.find((b) => b.batchId === Number(modalSelectedBatchId)) || null;
  }, [batches, modalSelectedBatchId]);

  // Get current stock for a given batch product
  const getCurrentStockForBatch = useCallback(
    (batch: any | null) => {
      if (!batch) return 0;
      const match = inventoryItems.find(
        (i) => i.itemName?.toLowerCase() === batch.productName?.toLowerCase()
      );
      return match ? Number(match.currentStock ?? 0) : 0;
    },
    [inventoryItems]
  );

  const currentStockForSelected = useMemo(
    () => getCurrentStockForBatch(selectedBatchInModal),
    [getCurrentStockForBatch, selectedBatchInModal]
  );

  const currentStockForViewing = useMemo(
    () => getCurrentStockForBatch(viewingBatch),
    [getCurrentStockForBatch, viewingBatch]
  );

  // Eligible finished goods lots for the dropdown:
  // Strictly finished batches ready for stock in (plus the active one if pre-selected)
  const availableLotsForDropdown = useMemo(() => {
    if (selectedBatchInModal && !pendingBatches.some((b) => b.batchId === selectedBatchInModal.batchId)) {
      return [selectedBatchInModal, ...pendingBatches];
    }
    return pendingBatches;
  }, [pendingBatches, selectedBatchInModal]);

  const formatModalDate = (raw?: string | null) => {
    if (!raw) return "—";
    const d = new Date(raw);
    return isNaN(d.getTime())
      ? raw
      : d.toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
          year: "numeric",
        });
  };

  const formatLotDisplay = (batch: any) =>
    (batch?.fgLotCode || "").replace(/^FG-/i, "") || batch?.batchNumber || "Pending Lot";

  // Strip internal [STAGE:...] / [ACTIVITY:...] / auto-generated batch timeline lines from batch.notes
  const extractUserNotes = (raw?: string | null): string => {
    if (!raw) return "";
    return raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(
        (line) =>
          line.length > 0 &&
          !/^\[(STAGE|ACTIVITY):/i.test(line) &&
          !/^Started from Request\b/i.test(line)
      )
      .join("\n");
  };

  // Open Create full-page view from Header button: start empty (not pre-filled)
  const handleOpenCreateModal = () => {
    setIsDetailsModalOpen(false);
    setViewingBatch(null);
    setModalSelectedBatchId("");
    setStockInNotes("");
    setConfirmCommitModal(false);
    setConfirmCancelCreate(false);
    setIsStockInModalOpen(true);
    onViewOpenChange?.(true);
  };

  // Open Create/Commit full-page view pre-selected for a specific batch
  const handleOpenCommitForBatch = (b: any) => {
    setIsDetailsModalOpen(false);
    setViewingBatch(null);
    setModalSelectedBatchId(b.batchId);
    setStockInNotes("");
    setConfirmCommitModal(false);
    setConfirmCancelCreate(false);
    setIsStockInModalOpen(true);
    onViewOpenChange?.(true);
  };

  const handleCloseCreateView = () => {
    setIsStockInModalOpen(false);
    setConfirmCancelCreate(false);
    setConfirmCommitModal(false);
    setModalSelectedBatchId("");
    setStockInNotes("");
    onViewOpenChange?.(false);
  };

  const handleRequestCancelCreate = () => {
    if (modalSelectedBatchId || stockInNotes.trim()) {
      setConfirmCancelCreate(true);
      return;
    }
    handleCloseCreateView();
  };

  // Open read-only Stock-In Details full-page view
  const handleOpenViewDetails = (b: any) => {
    setIsStockInModalOpen(false);
    setViewingBatch(b);
    setIsDetailsModalOpen(true);
    onViewOpenChange?.(true);
  };

  const handleCloseDetailsView = () => {
    setIsDetailsModalOpen(false);
    setViewingBatch(null);
    onViewOpenChange?.(false);
  };

  // Commit Stock-In Handler
  const handleCommitStockIn = async () => {
    if (!selectedBatchInModal) {
      toast.error("Please select a finished goods lot first.");
      return;
    }

    if (selectedBatchInModal.status !== "For Stock-in") {
      toast.error(`Batch is currently in status "${selectedBatchInModal.status}". Only batches in "For Stock-in" can be committed.`);
      return;
    }

    setCommitting(true);
    try {
      const res = await actionResponse(productionCommitBatchInventory(selectedBatchInModal.batchId, {
        notes: stockInNotes.trim(),
      }));

      if (res.data?.success) {
        const added = res.data.data?.quantityAdded ?? selectedBatchInModal.finalQuantity ?? selectedBatchInModal.actualQuantity;
        const retained = Number(res.data.data?.retentionQuantity ?? 0);
        toast.success(
          retained > 0
            ? `Stock-in committed! ${added} units added to inventory and ${retained} units held in retention under lot ${res.data.data?.lotCode || selectedBatchInModal.fgLotCode}.`
            : `Stock-in committed! ${added} units added under lot ${res.data.data?.lotCode || selectedBatchInModal.fgLotCode}.`
        );
        setIsStockInModalOpen(false);
        setModalSelectedBatchId("");
        setStockInNotes("");
        onViewOpenChange?.(false);
        await fetchBatches();
      } else {
        toast.error(res.data?.message || "Failed to commit stock-in.");
      }
    } catch (err: any) {
      console.error(err);
      toast.error(err.response?.data?.message || "An error occurred during stock-in.");
    } finally {
      setCommitting(false);
    }
  };

  // Full-Page View 1: Create & Commit Stock-In (Matching Inbound Processing CreateStockInForm)
  if (isStockInModalOpen) {
    const packedTotal = selectedBatchInModal
      ? Number(selectedBatchInModal.finalQuantity || selectedBatchInModal.actualQuantity || 0)
      : 0;
    const retentionQty = selectedBatchInModal
      ? Math.min(packedTotal, Math.max(0, Number(selectedBatchInModal.retentionQuantity || 0)))
      : 0;
    const unitsToStock = Math.max(0, packedTotal - retentionQty);
    const uomLabel = selectedBatchInModal?.yieldUom || "jars";

    return (
      <div className="space-y-5 animate-page-in">
        {/* Page Header */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="type-page-title text-ink">Create &amp; Commit Stock-In</h2>
            <p className="mt-1 type-body text-ink-muted">
              {selectedBatchInModal
                ? "Review finished goods lot details, verify stock quantities, and commit completed units to inventory."
                : "Select an eligible finished goods lot to review quantities and commit to inventory."}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              onClick={handleRequestCancelCreate}
              disabled={committing}
              className="h-9 px-3.5 rounded-control border border-border bg-surface hover:bg-subtle type-label-button text-ink cursor-pointer shadow-none"
            >
              Cancel
            </Button>
            {!isAdmin && (
              <Button
                type="button"
                disabled={!selectedBatchInModal || committing || selectedBatchInModal.status !== "For Stock-in"}
                onClick={() => setConfirmCommitModal(true)}
                className="h-9 px-4 rounded-control bg-primary type-label-button text-on-brand hover:bg-primary-hover disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer shadow-none"
              >
                {committing
                  ? "Committing..."
                  : selectedBatchInModal && selectedBatchInModal.status !== "For Stock-in"
                    ? "Already Stocked In"
                    : "Commit to Inventory"}
              </Button>
            )}
          </div>
        </div>

        {/* 2-Column Body */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Left Main Column */}
          <div className="xl:col-span-8 min-w-0 space-y-5">
            {/* Lot Selection Card */}
            <div className="rounded-card border border-border bg-surface p-5 space-y-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="production-stockin-lot-select"
                    className="flex items-center gap-1 type-label-field text-ink-strong"
                  >
                    <span>Select Finished Goods Lot</span>
                    <span className="text-destructive">*</span>
                  </label>
                  <span className="type-caption text-ink-muted tabular-nums">
                    {pendingBatches.length} eligible {pendingBatches.length === 1 ? "lot" : "lots"}
                  </span>
                </div>
                <div className="relative">
                  <select
                    id="production-stockin-lot-select"
                    value={modalSelectedBatchId}
                    onChange={(e) => setModalSelectedBatchId(e.target.value ? Number(e.target.value) : "")}
                    className={`w-full h-[38px] appearance-none rounded-control border border-input bg-surface pl-3 pr-9 type-body focus:outline-none focus:border-primary focus:ring-2 focus:ring-focus/30 transition-colors cursor-pointer ${
                      modalSelectedBatchId ? "text-ink" : "text-ink-disabled"
                    }`}
                  >
                    <option value="">Select Finished Goods Lot...</option>
                    {availableLotsForDropdown.map((b) => (
                      <option key={b.batchId} value={b.batchId} className="text-ink">
                        {formatLotDisplay(b)} — {b.productName} ({Number(b.finalQuantity || b.actualQuantity).toLocaleString()} {b.yieldUom || "jars"})
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-4 h-4 text-ink-muted pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
                </div>
              </div>

              {!selectedBatchInModal && (
                <div className="rounded-inner border border-dashed border-input bg-page px-6 py-10 flex flex-col items-center justify-center text-center gap-2">
                  <div className="size-10 rounded-pill bg-status-purple-bg text-primary flex items-center justify-center type-caption font-semibold">
                    LOT
                  </div>
                  <p className="type-body-strong text-ink">
                    {pendingBatches.length === 0
                      ? "No eligible finished goods lots"
                      : "No finished goods lot selected yet"}
                  </p>
                  <p className="type-body-secondary text-ink-muted max-w-md">
                    {pendingBatches.length === 0
                      ? "There are currently no Quality Assurance cleared production batches awaiting stock-in."
                      : "Choose an eligible finished goods lot above to review units to stock, current inventory, and lot details."}
                  </p>
                </div>
              )}
            </div>

            {/* Selected Batch Items Card */}
            {selectedBatchInModal && (
              <>
                <div className="rounded-card border border-border bg-surface p-5 space-y-3">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="type-label-field text-ink-strong">
                        Items to commit to inventory
                      </span>
                      <span className="inline-flex items-center rounded-pill bg-status-purple-bg px-2 py-0.5 type-badge-compact text-primary tabular-nums">
                        1 item
                      </span>
                    </div>
                    <p className="type-caption text-ink-muted">
                      Finished goods batch cleared by Quality Assurance and ready to commit.
                    </p>
                  </div>

                  <div className="overflow-x-auto custom-scrollbar">
                    <table className="w-full border-collapse text-left">
                      <thead>
                        <tr className="border-b border-divider whitespace-nowrap">
                          <th className="pb-2.5 pr-4 type-table-header text-ink-muted">Supply name</th>
                          <th className="pb-2.5 pr-4 type-table-header text-ink-muted">UOM</th>
                          <th className="pb-2.5 pr-4 type-table-header text-ink-muted text-right">Stock to put in</th>
                          <th className="pb-2.5 pr-4 type-table-header text-ink-muted text-right">Current stock</th>
                          <th className="pb-2.5 pr-4 type-table-header text-ink-muted">Lot No.</th>
                          {selectedBatchInModal.expiryDate && (
                            <th className="pb-2.5 type-table-header text-ink-muted">Expiry date</th>
                          )}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-divider">
                        <tr className="hover:bg-page/70 transition-colors">
                          <td className="py-3 pr-4 type-body font-medium text-ink whitespace-nowrap">
                            {selectedBatchInModal.productName}
                          </td>
                          <td className="py-3 pr-4 type-body-secondary text-ink-muted whitespace-nowrap">
                            {uomLabel}
                          </td>
                          <td className="py-3 pr-4 type-body text-right font-semibold text-ink whitespace-nowrap tabular-nums">
                            <div>{unitsToStock.toLocaleString()}</div>
                            {retentionQty > 0 && (
                              <div className="type-caption font-normal text-primary">
                                +{retentionQty.toLocaleString()} retention
                              </div>
                            )}
                          </td>
                          <td className="py-3 pr-4 type-body-secondary text-right text-ink-muted whitespace-nowrap tabular-nums">
                            {currentStockForSelected.toLocaleString()}
                          </td>
                          <td className="py-3 pr-4 whitespace-nowrap">
                            <span className="inline-flex items-center rounded-sm border border-divider bg-page px-2 py-0.5 font-mono type-caption text-ink-strong tabular-nums">
                              {formatLotDisplay(selectedBatchInModal)}
                            </span>
                          </td>
                          {selectedBatchInModal.expiryDate && (
                            <td className="py-3 type-body-secondary text-ink-muted whitespace-nowrap tabular-nums">
                              {new Date(selectedBatchInModal.expiryDate).toLocaleDateString("en-US", {
                                year: "numeric",
                                month: "2-digit",
                                day: "2-digit",
                              })}
                            </td>
                          )}
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Stock-In Notes Card */}
                <div className="rounded-card border border-border bg-surface p-5 space-y-2">
                  <div className="flex items-center gap-1.5">
                    <label
                      htmlFor="production-stockin-notes"
                      className="type-label-field text-ink-strong"
                    >
                      Stock-In Notes / Storage Instructions
                    </label>
                    <span className="type-caption text-ink-disabled">(optional)</span>
                  </div>
                  <textarea
                    id="production-stockin-notes"
                    rows={3}
                    value={stockInNotes}
                    onChange={(e) => setStockInNotes(e.target.value)}
                    placeholder="Specify designated warehouse aisle, refrigeration, or special storage notes..."
                    className="w-full rounded-control border border-input bg-surface px-3 py-2.5 type-body-secondary text-ink placeholder:text-ink-disabled focus:outline-none focus:border-primary focus:ring-2 focus:ring-focus/30 transition-colors resize-none"
                  />
                </div>
              </>
            )}
          </div>

          {/* Right Summary Column */}
          <div className="xl:col-span-4 min-w-0">
            <div className="rounded-card border border-border bg-surface p-5 space-y-4">
              <div className="type-label-field text-ink">Stock-in summary</div>

              <dl className="space-y-2.5 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <dt className="type-caption text-ink-muted">Finished goods lot</dt>
                  <dd className="type-body-secondary font-medium text-ink text-right tabular-nums">
                    {selectedBatchInModal ? formatLotDisplay(selectedBatchInModal) : "—"}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <dt className="type-caption text-ink-muted">Batch No.</dt>
                  <dd className="type-body-secondary font-medium text-ink text-right tabular-nums">
                    {selectedBatchInModal?.batchNumber || "—"}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <dt className="type-caption text-ink-muted">Production request ref.</dt>
                  <dd className="type-body-secondary font-medium text-ink text-right tabular-nums">
                    {selectedBatchInModal?.reqNumber || "—"}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <dt className="type-caption text-ink-muted">Status</dt>
                  <dd className="text-right">
                    {selectedBatchInModal ? (
                      <StatusBadge status={selectedBatchInModal.status} />
                    ) : (
                      <span className="type-body-secondary text-ink-muted">—</span>
                    )}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <dt className="type-caption text-ink-muted">Expiry date</dt>
                  <dd className="type-body-secondary font-medium text-ink text-right tabular-nums">
                    {selectedBatchInModal ? formatModalDate(selectedBatchInModal.expiryDate) : "—"}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <dt className="type-caption text-ink-muted">Current stock</dt>
                  <dd className="type-body-secondary font-medium text-ink text-right tabular-nums">
                    {selectedBatchInModal ? `${currentStockForSelected.toLocaleString()} ${uomLabel}` : "—"}
                  </dd>
                </div>
                {retentionQty > 0 && (
                  <>
                    <div className="flex items-start justify-between gap-3">
                      <dt className="type-caption text-ink-muted">Total packed / accepted</dt>
                      <dd className="type-body-secondary font-medium text-ink text-right tabular-nums">
                        {packedTotal.toLocaleString()} {uomLabel}
                      </dd>
                    </div>
                    <div className="flex items-start justify-between gap-3">
                      <dt className="type-caption text-ink-muted">Retention (not for sale)</dt>
                      <dd className="type-body-secondary font-semibold text-primary text-right tabular-nums">
                        {retentionQty.toLocaleString()} {uomLabel}
                      </dd>
                    </div>
                  </>
                )}
              </dl>

              <div className="pt-3 border-t border-divider flex items-baseline justify-between gap-3">
                <span className="type-label-field text-ink">Units to inventory</span>
                <span className="type-body-strong text-primary tabular-nums">
                  {selectedBatchInModal ? `${unitsToStock.toLocaleString()} ${uomLabel}` : "0"}
                </span>
              </div>

              <p className="type-caption text-ink-muted tabular-nums">
                {!selectedBatchInModal
                  ? "Step 1 of 2 · Select a finished goods lot to continue."
                  : retentionQty > 0
                    ? `Step 2 of 2 · ${unitsToStock.toLocaleString()} ${uomLabel} to inventory · ${retentionQty.toLocaleString()} ${uomLabel} to retention.`
                    : `Step 2 of 2 · 1 item · ${unitsToStock.toLocaleString()} ${uomLabel} ready to commit.`}
              </p>
            </div>
          </div>
        </div>

        {/* Confirm Commit Modal */}
        <ActionConfirmModal
          open={confirmCommitModal}
          title="Commit Stock-In to Inventory"
          subtitle={selectedBatchInModal ? `Lot Reference: ${formatLotDisplay(selectedBatchInModal)}` : undefined}
          description={
            selectedBatchInModal
              ? retentionQty > 0
                ? `Commit ${unitsToStock.toLocaleString()} ${uomLabel} of ${selectedBatchInModal.productName} to active Finished Products inventory and hold ${retentionQty.toLocaleString()} ${uomLabel} in Retention (not for sale)?`
                : `Are you sure you want to commit ${unitsToStock.toLocaleString()} ${uomLabel} of ${selectedBatchInModal.productName} directly to active inventory? Stock balances and traceability lots will be updated immediately.`
              : ""
          }
          confirmText="Confirm & Commit"
          loading={committing}
          loadingText="Committing..."
          onConfirm={async () => {
            setConfirmCommitModal(false);
            await handleCommitStockIn();
          }}
          onClose={() => setConfirmCommitModal(false)}
        />

        {/* Confirm Cancel Modal */}
        <ActionConfirmModal
          open={confirmCancelCreate}
          title="Discard Stock-In?"
          description="Your selected lot and entered notes have not been committed yet. Are you sure you want to leave?"
          confirmText="Discard"
          cancelText="Stay"
          onConfirm={handleCloseCreateView}
          onClose={() => setConfirmCancelCreate(false)}
        />
      </div>
    );
  }

  // Full-Page View 2: Stock-In Details (Matching Inbound Processing StockInDetailsView)
  if (isDetailsModalOpen && viewingBatch) {
    const qtyValue = Number(viewingBatch.finalQuantity || viewingBatch.actualQuantity || 0);
    const uomLabel = viewingBatch.yieldUom || "jars";
    const userNotes = extractUserNotes(viewingBatch.notes);

    return (
      <div className="space-y-5 animate-page-in">
        {/* Page Header */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="type-page-title text-ink">
                Stock-In Details — {formatLotDisplay(viewingBatch)}
              </h2>
              <StatusBadge status={viewingBatch.status} />
            </div>
            <p className="mt-1 type-body text-ink-muted">
              Review finished goods traceability lot, stock snapshot, and batch reference.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              onClick={handleCloseDetailsView}
              className="h-9 px-4 rounded-control border border-border bg-surface hover:bg-subtle type-label-button text-ink cursor-pointer shadow-none"
            >
              Close
            </Button>
            {!isAdmin && viewingBatch.status === "For Stock-in" && (
              <Button
                type="button"
                onClick={() => handleOpenCommitForBatch(viewingBatch)}
                className="h-9 px-4 rounded-control bg-primary type-label-button text-on-brand hover:bg-primary-hover cursor-pointer shadow-none"
              >
                Commit Stock-In
              </Button>
            )}
          </div>
        </div>

        {/* 2-Column Body */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Left Main Column */}
          <div className="xl:col-span-8 min-w-0 space-y-5">
            {/* Items & Traceability Lots Card */}
            <div className="rounded-card border border-border bg-surface p-5 space-y-3">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <span className="type-label-field text-ink-strong">
                    {viewingBatch.status === "For Stock-in" ? "Item ready for stock-in" : "Committed items"}
                  </span>
                  <span className="inline-flex items-center rounded-pill bg-status-purple-bg px-2 py-0.5 type-badge-compact text-primary tabular-nums">
                    1 item
                  </span>
                </div>
                <p className="type-caption text-ink-muted">
                  {viewingBatch.status === "For Stock-in"
                    ? "Finished goods lot cleared by Quality Assurance and awaiting inventory commit."
                    : "Finished goods traceability lot recorded in active inventory."}
                </p>
              </div>

              <div className="overflow-x-auto custom-scrollbar">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-divider whitespace-nowrap">
                      <th className="pb-2.5 pr-4 type-table-header text-ink-muted">Supply name</th>
                      <th className="pb-2.5 pr-4 type-table-header text-ink-muted">UOM</th>
                      <th className="pb-2.5 pr-4 type-table-header text-ink-muted text-right">
                        {viewingBatch.status === "For Stock-in" ? "Stock to Put In" : "Stock Put In"}
                      </th>
                      <th className="pb-2.5 pr-4 type-table-header text-ink-muted text-right">Current stock</th>
                      <th className="pb-2.5 pr-4 type-table-header text-ink-muted">Lot No.</th>
                      {viewingBatch.expiryDate && (
                        <th className="pb-2.5 type-table-header text-ink-muted">Expiry date</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-divider">
                    <tr className="hover:bg-page/70 transition-colors">
                      <td className="py-3 pr-4 type-body font-medium text-ink whitespace-nowrap">
                        {viewingBatch.productName}
                      </td>
                      <td className="py-3 pr-4 type-body-secondary text-ink-muted whitespace-nowrap">
                        {uomLabel}
                      </td>
                      <td className="py-3 pr-4 type-body text-right font-semibold text-ink whitespace-nowrap tabular-nums">
                        {qtyValue.toLocaleString()}
                      </td>
                      <td className="py-3 pr-4 type-body-secondary text-right text-ink-muted whitespace-nowrap tabular-nums">
                        {currentStockForViewing.toLocaleString()}
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap">
                        <span className="inline-flex items-center rounded-sm border border-divider bg-page px-2 py-0.5 font-mono type-caption text-ink-strong tabular-nums">
                          {formatLotDisplay(viewingBatch)}
                        </span>
                      </td>
                      {viewingBatch.expiryDate && (
                        <td className="py-3 type-body-secondary text-ink-muted whitespace-nowrap tabular-nums">
                          {new Date(viewingBatch.expiryDate).toLocaleDateString("en-US", {
                            year: "numeric",
                            month: "2-digit",
                            day: "2-digit",
                          })}
                        </td>
                      )}
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* Notes Card (if user-entered notes exist) */}
            {userNotes && (
              <div className="rounded-card border border-border bg-surface p-5 space-y-2">
                <span className="block type-label-field text-ink-strong">
                  Stock-In Notes / Storage Instructions
                </span>
                <div className="rounded-control border border-topbar bg-page px-3.5 py-2.5 type-body-secondary text-ink whitespace-pre-wrap">
                  {userNotes}
                </div>
              </div>
            )}
          </div>

          {/* Right Summary Column */}
          <div className="xl:col-span-4 min-w-0">
            <div className="rounded-card border border-border bg-surface p-5 space-y-4">
              <div className="type-label-field text-ink">Stock-in summary</div>

              <dl className="space-y-2.5 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <dt className="type-caption text-ink-muted">Finished goods lot</dt>
                  <dd className="type-body-secondary font-medium text-ink text-right tabular-nums">
                    {formatLotDisplay(viewingBatch)}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <dt className="type-caption text-ink-muted">Batch reference</dt>
                  <dd className="type-body-secondary font-medium text-ink text-right tabular-nums">
                    {viewingBatch.batchNumber || "—"}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <dt className="type-caption text-ink-muted">Request ref.</dt>
                  <dd className="type-body-secondary font-medium text-ink text-right tabular-nums">
                    {viewingBatch.reqNumber || "—"}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <dt className="type-caption text-ink-muted">Packaged by</dt>
                  <dd className="type-body-secondary font-medium text-ink text-right">
                    {resolveStaffName(viewingBatch.packagedBy || viewingBatch.assignedCook) || "—"}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <dt className="type-caption text-ink-muted">
                    {viewingBatch.status === "For Stock-in" ? "Completed on" : "Stocked in on"}
                  </dt>
                  <dd className="type-body-secondary font-medium text-ink text-right tabular-nums">
                    {formatModalDate(viewingBatch.completedDate || viewingBatch.packagedAt || viewingBatch.productionDate)}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <dt className="type-caption text-ink-muted">Status</dt>
                  <dd className="text-right">
                    <StatusBadge status={viewingBatch.status} />
                  </dd>
                </div>
              </dl>

              <div className="pt-3 border-t border-divider flex items-baseline justify-between gap-3">
                <span className="type-label-field text-ink">
                  {viewingBatch.status === "For Stock-in" ? "Units to stock" : "Units committed"}
                </span>
                <span className="type-body-strong text-primary tabular-nums">
                  {qtyValue.toLocaleString()} {uomLabel}
                </span>
              </div>

              <p className="type-caption text-ink-muted tabular-nums">
                1 item · {qtyValue.toLocaleString()} {uomLabel}{" "}
                {viewingBatch.status === "For Stock-in" ? "ready for stock-in" : "committed"}
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 animate-page-in">
      {/* ── Header ── */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="type-page-title text-ink">Finished Goods Stock-In</h2>
          <p className="mt-1 type-body text-ink-muted">
            Review completed batches passed by Quality Assurance and commit finished products into active inventory.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={fetchBatches}
            disabled={loading}
            className="h-9 rounded-control border border-border bg-surface px-3.5 py-2 type-label-button text-ink hover:bg-subtle transition-colors flex items-center gap-1.5 cursor-pointer shadow-none"
          >
            <RefreshCw className="w-4 h-4" />
            Refresh
          </Button>
          {!isAdmin && (
            <Button
              onClick={handleOpenCreateModal}
              className="flex items-center gap-1.5 h-9 rounded-control bg-primary px-3.5 py-2 type-label-button text-on-brand hover:bg-primary-hover transition-colors shadow-none cursor-pointer"
            >
              <Plus size={16} /> Create Stock-In
            </Button>
          )}
        </div>
      </div>

      {/* Status tabs with the search & filter row */}
      <StatusTabs
        label="Stock-in view"
        active={subTab}
        onSelect={setSubTab}
        tabs={[
          { key: "all", label: "All", count: allBatches.length },
          { key: "pending", label: "Ready for Stock-In", count: pendingBatches.length },
          { key: "history", label: "Stock-In History", count: historyBatches.length },
        ]}
      >
        <FilterRow>
          <SearchInput
            placeholder="Search lot, product, or batch..."
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
            }}
          />
          <FilterSelect
            label="Product"
            prefix="Product:"
            value={productFilter}
            onChange={(val) => {
              setProductFilter(val);
            }}
            options={[{ value: "All", label: "All products" }, ...uniqueProducts.map((p) => ({ value: p, label: p }))]}
          />
          <FilterSelect
            label="Sort"
            prefix="Sort:"
            value={sortOrder}
            onChange={(val) => setSortOrder(val as "newest" | "oldest")}
            options={[
              { value: "newest", label: "Newest first" },
              { value: "oldest", label: "Oldest first" },
            ]}
          />
        </FilterRow>
      </StatusTabs>


      {/* ── Padded Table Card ── */}
      <div className="rounded-card border border-border bg-surface p-5">
        {loading ? (
          <ProductionSkeleton />
        ) : displayedBatches.length === 0 ? (
          <div className="py-12 text-center space-y-2">
            <p className="type-body font-medium text-ink">
              {subTab === "pending"
                ? "No finished goods batches waiting for stock-in."
                : "No stock-in records found."}
            </p>
            <p className="type-caption text-ink-muted">
              Batches cleared by Quality Assurance will appear here ready to commit to inventory.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto custom-scrollbar">
            <table className="w-full min-w-[760px] border-collapse">
              <thead>
                <tr className="border-b border-divider">
                  <th className="sticky left-0 z-20 bg-surface pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap min-w-[160px]">Finished goods lot</th>
                  <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">Product name</th>
                  <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">Batch number</th>
                  <th className="pb-2.5 pt-1 pr-6 type-table-header text-ink-muted text-right whitespace-nowrap">Units to stock</th>
                  <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">Expiry date</th>
                  <th className="w-16 pb-2.5 pt-1 pl-4 type-table-header text-ink-muted text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-divider">
                {displayedBatches.map((b) => (
                  <tr
                    key={b.batchId}
                    onClick={() => handleOpenViewDetails(b)}
                    className="group hover:bg-page transition-colors cursor-pointer"
                  >
                    <td className="sticky left-0 z-10 bg-surface group-hover:bg-page transition-colors py-3 pr-4 type-body font-medium text-primary whitespace-nowrap tabular-nums min-w-[160px]">
                      {(b.fgLotCode || "").replace(/^FG-/i, "") || "Pending Lot"}
                    </td>
                    <td className="py-3 pr-4 type-body text-ink whitespace-nowrap">
                      {b.productName}
                    </td>
                    <td className="py-3 pr-4 type-body text-ink-muted whitespace-nowrap tabular-nums">
                      {b.batchNumber}
                    </td>
                    <td className="py-3 pr-6 type-body font-medium text-ink text-right whitespace-nowrap tabular-nums">
                      {Number(b.finalQuantity || b.actualQuantity).toLocaleString()} {b.yieldUom || "jars"}
                    </td>
                    <td className="py-3 pr-4 type-body text-ink whitespace-nowrap">
                      {b.expiryDate
                        ? new Date(b.expiryDate).toLocaleDateString("en-GB", {
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                        })
                        : "—"}
                    </td>
                    <td className="w-16 py-3 pl-4 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            className="p-1.5 rounded-control text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer focus:outline-none"
                            title="Actions"
                            aria-label="Actions"
                          >
                            <MoreHorizontal size={18} />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-44">
                          <DropdownMenuItem
                            onClick={() => handleOpenViewDetails(b)}
                            className="cursor-pointer type-body-secondary"
                          >
                            <Eye size={14} className="shrink-0" />
                            <span>View Details</span>
                          </DropdownMenuItem>
                          {!isAdmin && b.status === "For Stock-in" && (
                            <DropdownMenuItem
                              onClick={() => handleOpenCommitForBatch(b)}
                              className="cursor-pointer type-body-secondary font-medium"
                            >
                              <ArrowDownToLine size={14} className="shrink-0" />
                              <span>Commit Stock-In</span>
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
