"use client";
import { ProductionSkeleton } from "./ProductionSkeleton";
import { listBatches as productionListBatches } from "@/app/actions/production/batches";
import { commitBatchInventory as productionCommitBatchInventory } from "@/app/actions/production/batch-add-to-inventory";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { listItems } from "@/app/actions/production/lookups";
import { actionResponse } from "@/lib/resources/action-response";
import { toast } from "sonner";
import { Plus, MoreHorizontal, Eye, ArrowDownToLine, AlertTriangle, ChevronDown } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SearchInput } from "@/components/shared/SearchInput";
import { StatusBadge } from "@/components/shared/StatusBadge";
import ModalWrapper from "@/components/resources-suppliers/ModalWrapper";
import { ModalNativeCloseButton } from "@/components/shared/ModalCloseContext";
import NestedDialog from "@/components/receiving/NestedDialog";
import { resolveStaffName } from "@/lib/orders/dto";
import { useIsAdmin } from "@/context/StaffContext";

interface ProductionStockInTabProps {
  initialRows: any[];
  initialItems: any[];
  currentUser?: string;
}

export default function ProductionStockInTab({ initialRows, initialItems, currentUser = "Inventory Manager" }: ProductionStockInTabProps) {
  const isAdmin = useIsAdmin();
  const [batches, setBatches] = useState<any[]>(initialRows);
  const [inventoryItems, setInventoryItems] = useState<any[]>(initialItems);
  const [loading, setLoading] = useState<boolean>(false);

  // Filter & Search states (matching Resources & Suppliers layout)
  const [subTab, setSubTab] = useState<"all" | "pending" | "history">("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [productFilter, setProductFilter] = useState<string>("All");

  // Dropdown row action state
  const [activeDropdownId, setActiveDropdownId] = useState<number | null>(null);

  // Modal State: "Create & Commit Stock-In"
  const [isStockInModalOpen, setIsStockInModalOpen] = useState<boolean>(false);
  const [modalSelectedBatchId, setModalSelectedBatchId] = useState<number | "">("");
  const [stockInNotes, setStockInNotes] = useState<string>("");
  const [committing, setCommitting] = useState<boolean>(false);
  const [confirmCommitModal, setConfirmCommitModal] = useState<boolean>(false);

  // Modal State: "Stock-In Details" (Viewing Modal)
  const [viewingBatch, setViewingBatch] = useState<any | null>(null);
  const [isDetailsModalOpen, setIsDetailsModalOpen] = useState<boolean>(false);

  // Close row dropdown on outside click
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest(".action-menu-container")) {
        setActiveDropdownId(null);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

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

  // Filtered batches according to subTab, search, and product filter
  const displayedBatches = useMemo(() => {
    let list = subTab === "all" ? allBatches : subTab === "pending" ? pendingBatches : historyBatches;

    if (productFilter !== "All") {
      list = list.filter((b) => b.productName === productFilter);
    }

    const q = searchQuery.toLowerCase().trim();
    if (!q) return list;

    return list.filter(
      (b) =>
        b.batchNumber?.toLowerCase().includes(q) ||
        (b.reqNumber && b.reqNumber.toLowerCase().includes(q)) ||
        b.productName?.toLowerCase().includes(q) ||
        (b.fgLotCode && b.fgLotCode.toLowerCase().includes(q))
    );
  }, [subTab, allBatches, pendingBatches, historyBatches, productFilter, searchQuery]);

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

  // Open Create modal from Header button: start empty (not pre-filled)
  const handleOpenCreateModal = () => {
    setModalSelectedBatchId("");
    setStockInNotes("");
    setConfirmCommitModal(false);
    setIsStockInModalOpen(true);
  };

  // Open Create/Commit modal pre-selected for a specific batch
  const handleOpenCommitForBatch = (b: any) => {
    setIsDetailsModalOpen(false);
    setModalSelectedBatchId(b.batchId);
    setStockInNotes("");
    setConfirmCommitModal(false);
    setIsStockInModalOpen(true);
    setActiveDropdownId(null);
  };

  // Open read-only Stock-In Details viewing modal
  const handleOpenViewDetails = (b: any) => {
    setViewingBatch(b);
    setIsDetailsModalOpen(true);
    setActiveDropdownId(null);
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
        toast.success(
          `Stock-in committed! ${res.data.data?.quantityAdded ?? selectedBatchInModal.finalQuantity ?? selectedBatchInModal.actualQuantity} units added under lot ${res.data.data?.lotCode || selectedBatchInModal.fgLotCode}.`
        );
        setIsStockInModalOpen(false);
        setModalSelectedBatchId("");
        setStockInNotes("");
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
            className="h-9 rounded-control border border-border bg-surface px-3.5 py-2 type-label-button text-ink hover:bg-subtle transition-colors cursor-pointer shadow-none"
          >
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

      {/* ── Status Sub-tabs ── */}
      <div className="overflow-x-auto">
        <div className="flex items-center gap-1 min-w-max">
          <button
            type="button"
            onClick={() => setSubTab("all")}
            aria-pressed={subTab === "all"}
            className={`flex items-center gap-1.5 rounded-control px-3.5 py-2 type-label-tab transition-colors cursor-pointer whitespace-nowrap ${
              subTab === "all"
                ? "bg-status-purple-bg text-primary"
                : "text-ink-muted hover:text-ink hover:bg-subtle"
            }`}
          >
            <span>All</span>
            <span className="tabular-nums">{allBatches.length}</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab("pending")}
            aria-pressed={subTab === "pending"}
            className={`flex items-center gap-1.5 rounded-control px-3.5 py-2 type-label-tab transition-colors cursor-pointer whitespace-nowrap ${
              subTab === "pending"
                ? "bg-status-purple-bg text-primary"
                : "text-ink-muted hover:text-ink hover:bg-subtle"
            }`}
          >
            <span>Ready for Stock-In</span>
            <span className="tabular-nums">{pendingBatches.length}</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab("history")}
            aria-pressed={subTab === "history"}
            className={`flex items-center gap-1.5 rounded-control px-3.5 py-2 type-label-tab transition-colors cursor-pointer whitespace-nowrap ${
              subTab === "history"
                ? "bg-status-purple-bg text-primary"
                : "text-ink-muted hover:text-ink hover:bg-subtle"
            }`}
          >
            <span>Stock-In History</span>
            <span className="tabular-nums">{historyBatches.length}</span>
          </button>
        </div>
      </div>

      {/* ── Standalone Filters & Search Row ── */}
      <div className="flex flex-wrap items-center gap-2">
        <Select value={productFilter} onValueChange={setProductFilter}>
          <SelectTrigger className="h-[38px] w-full sm:w-auto sm:min-w-[230px] rounded-control border border-input bg-surface px-3 type-body text-ink shadow-none focus:ring-1 focus:ring-ring">
            <span className="truncate">
              <span className="text-ink-muted font-normal mr-1.5">Product:</span>
              <span className="font-medium text-ink">
                <SelectValue placeholder="All Products" />
              </span>
            </span>
          </SelectTrigger>
          <SelectContent
            position="popper"
            side="bottom"
            align="start"
            sideOffset={4}
            avoidCollisions={false}
            className="min-w-[230px] max-h-72"
          >
            <SelectItem value="All">All Products</SelectItem>
            {uniqueProducts.map((p) => (
              <SelectItem key={p} value={p}>
                {p}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <SearchInput
          containerClassName="flex-none w-full sm:w-[300px] h-[38px]"
          placeholder="Search lot, product, or batch..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
      </div>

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
                  <th className="sticky left-0 z-20 bg-surface pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap min-w-[160px]">Finished Goods Lot</th>
                  <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">Product Name</th>
                  <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">Batch Number</th>
                  <th className="pb-2.5 pt-1 pr-6 type-table-header text-ink-muted text-right whitespace-nowrap">Units to Stock</th>
                  <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">Expiry Date</th>
                  <th className="w-16 pb-2.5 pt-1 pl-4 type-table-header text-ink-muted text-center whitespace-nowrap">Actions</th>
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
                    <td className="w-16 py-3 pl-4 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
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

      {/* ── Modal: Create & Commit Stock-In (Matching Inbound Processing CreateStockInModal UI) ── */}
      <ModalWrapper
        open={isStockInModalOpen}
        title="Create & Commit Stock-In"
        subtitle={
          selectedBatchInModal
            ? "Review finished goods lot details, verify stock quantities, and commit completed units to inventory."
            : "Select an eligible finished goods lot to review quantities and commit to inventory."
        }
        onClose={() => setIsStockInModalOpen(false)}
        maxWidthPx={selectedBatchInModal ? 820 : 620}
        bodyClassName="flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden"
      >
        {/* Scrollable Modal Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-6 py-5 space-y-4 custom-scrollbar text-ink">
          {/* Finished Goods Lot Selection */}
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
                <option value="">
                  Select Finished Goods Lot...
                </option>
                {availableLotsForDropdown.map((b) => (
                  <option key={b.batchId} value={b.batchId} className="text-ink">
                    {formatLotDisplay(b)} — {b.productName} ({Number(b.finalQuantity || b.actualQuantity).toLocaleString()} {b.yieldUom || "jars"})
                  </option>
                ))}
              </select>
              <ChevronDown className="w-4 h-4 text-ink-muted pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
            </div>
          </div>

          {/* Phase 1: Empty State (before a lot is selected) */}
          {!selectedBatchInModal && (
            <div className="rounded-inner border border-dashed border-input bg-page px-6 py-9 flex flex-col items-center justify-center text-center gap-2">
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

          {/* Phase 2: Selected Batch Summary Strip, Items Table & Notes */}
          {selectedBatchInModal && (
            <div className="space-y-4">
              {/* Batch Summary Strip */}
              <div className="rounded-inner border border-topbar bg-page px-4 py-3 grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
                <div className="min-w-0 space-y-1">
                  <span className="block type-caption text-ink-muted">Batch No.</span>
                  <span
                    className="block type-body-strong text-ink tabular-nums truncate"
                    title={selectedBatchInModal.batchNumber || "—"}
                  >
                    {selectedBatchInModal.batchNumber || "—"}
                  </span>
                </div>

                <div className="min-w-0 space-y-1">
                  <span className="block type-caption text-ink-muted">
                    Status &amp; expiry date
                  </span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <StatusBadge status={selectedBatchInModal.status} />
                    <span className="type-caption text-ink-muted tabular-nums">
                      {formatModalDate(selectedBatchInModal.expiryDate)}
                    </span>
                  </div>
                </div>

                <div className="min-w-0 space-y-1 sm:text-right">
                  <span className="block type-caption text-ink-muted">Production request ref.</span>
                  <span className="block type-body-strong text-ink tabular-nums">
                    {selectedBatchInModal.reqNumber || "—"}
                  </span>
                </div>
              </div>

              {/* Items Section */}
              <div className="space-y-2">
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

                <div className="rounded-inner border border-input bg-surface overflow-hidden">
                  <div className="overflow-x-auto custom-scrollbar">
                    <table className="w-full border-collapse text-left">
                      <thead>
                        <tr className="bg-page border-b border-topbar whitespace-nowrap">
                          <th className="px-3 py-2.5 type-table-header text-ink-muted">
                            Supply Name
                          </th>
                          <th className="px-3 py-2.5 type-table-header text-ink-muted">UOM</th>
                          <th className="px-3 py-2.5 type-table-header font-semibold text-ink-strong text-right">
                            Stock to Put In
                          </th>
                          <th className="px-3 py-2.5 type-table-header text-ink-muted text-right">
                            Current Stock
                          </th>
                          <th className="px-3 py-2.5 type-table-header text-ink-muted">Lot No.</th>
                          {selectedBatchInModal.expiryDate && (
                            <th className="px-3 py-2.5 type-table-header text-ink-muted">
                              Expiry Date
                            </th>
                          )}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-divider">
                        <tr className="bg-surface hover:bg-page transition-colors">
                          <td className="px-3 py-2.5 type-table-cell font-medium text-ink whitespace-nowrap">
                            {selectedBatchInModal.productName}
                          </td>
                          <td className="px-3 py-2.5 type-table-cell text-ink-muted whitespace-nowrap">
                            {selectedBatchInModal.yieldUom || "jars"}
                          </td>
                          <td className="px-3 py-2.5 type-table-cell text-right font-semibold text-ink whitespace-nowrap tabular-nums">
                            {Number(
                              selectedBatchInModal.finalQuantity || selectedBatchInModal.actualQuantity
                            ).toLocaleString()}
                          </td>
                          <td className="px-3 py-2.5 type-table-cell text-right text-ink-muted whitespace-nowrap tabular-nums">
                            {currentStockForSelected.toLocaleString()}
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <span className="inline-flex items-center rounded-sm border border-divider bg-page px-2 py-0.5 font-mono type-caption text-ink-strong tabular-nums">
                              {formatLotDisplay(selectedBatchInModal)}
                            </span>
                          </td>
                          {selectedBatchInModal.expiryDate && (
                            <td className="px-3 py-2.5 type-caption text-ink-muted whitespace-nowrap tabular-nums">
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
              </div>

              {/* Stock-In Notes / Storage Instructions */}
              <div className="space-y-1.5">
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
                  rows={2}
                  value={stockInNotes}
                  onChange={(e) => setStockInNotes(e.target.value)}
                  placeholder="Specify designated warehouse aisle, refrigeration, or special storage notes..."
                  className="w-full rounded-control border border-input bg-surface px-3 py-2.5 type-body-secondary text-ink placeholder:text-ink-disabled focus:outline-none focus:border-primary focus:ring-2 focus:ring-focus/30 transition-colors resize-none"
                />
              </div>
            </div>
          )}
        </div>

        {/* Pinned Modal Footer */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 border-t border-topbar bg-page px-6 py-3.5">
          <p className="type-caption text-ink-muted tabular-nums">
            {!selectedBatchInModal
              ? "Step 1 of 2 · Select a finished goods lot to continue."
              : `Step 2 of 2 · 1 item · ${Number(
                  selectedBatchInModal.finalQuantity || selectedBatchInModal.actualQuantity || 0
                ).toLocaleString()} ${selectedBatchInModal.yieldUom || "jars"} ready to commit.`}
          </p>
          <div className="flex items-center gap-2 ml-auto">
            <ModalNativeCloseButton
              fallbackOnClose={() => setIsStockInModalOpen(false)}
              disabled={committing}
              className="h-9 px-3.5 rounded-control border border-border bg-surface type-label-button-sm text-ink hover:bg-subtle transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              Cancel
            </ModalNativeCloseButton>
            {!isAdmin && (
              <button
                type="button"
                disabled={!selectedBatchInModal || committing || selectedBatchInModal.status !== "For Stock-in"}
                onClick={() => setConfirmCommitModal(true)}
                className="h-9 px-4 rounded-control bg-primary type-label-button-sm text-on-brand hover:bg-primary-hover disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                {committing
                  ? "Committing…"
                  : selectedBatchInModal && selectedBatchInModal.status !== "For Stock-in"
                    ? "Already Stocked In"
                    : "Commit to Inventory"}
              </button>
            )}
          </div>
        </div>

        {/* Confirmation Modal (Nested Radix Dialog matching Inbound Processing) */}
        <NestedDialog
          open={confirmCommitModal}
          title="Commit Stock-In to Inventory"
          onClose={() => setConfirmCommitModal(false)}
          maxWidth={440}
        >
          {selectedBatchInModal && (
            <div className="flex flex-col items-center justify-center text-center">
              <div className="size-12 rounded-pill bg-subtle flex items-center justify-center mb-4 text-status-amber-fg">
                <AlertTriangle className="size-6" />
              </div>

              <h2 className="type-modal-title text-ink mb-1">
                Commit Stock-In to Inventory
              </h2>

              <p className="type-caption font-medium text-ink-muted mb-3 tabular-nums">
                Lot Reference: {formatLotDisplay(selectedBatchInModal)}
              </p>

              <p className="type-body text-ink-secondary mb-6 leading-relaxed">
                Are you sure you want to commit{" "}
                <strong className="text-ink">
                  {Number(selectedBatchInModal.finalQuantity || selectedBatchInModal.actualQuantity).toLocaleString()}{" "}
                  {selectedBatchInModal.yieldUom || "jars"}
                </strong>{" "}
                of <strong className="text-ink">{selectedBatchInModal.productName}</strong> directly to
                active inventory? Stock balances and traceability lots will be updated immediately.
              </p>

              <div className="flex justify-center gap-3 w-full">
                <button
                  type="button"
                  onClick={() => setConfirmCommitModal(false)}
                  disabled={committing}
                  className="flex-1 h-10 px-4 type-label-button text-ink border border-input bg-surface hover:bg-subtle rounded-control transition-colors disabled:opacity-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={committing}
                  onClick={async () => {
                    setConfirmCommitModal(false);
                    await handleCommitStockIn();
                  }}
                  className="flex-1 h-10 px-4 type-label-button bg-primary text-on-brand hover:bg-primary-hover rounded-control transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {committing ? "Committing…" : "Confirm & Commit"}
                </button>
              </div>
            </div>
          )}
        </NestedDialog>
      </ModalWrapper>

      {/* ── Modal: Stock-In Details Viewing Modal (Matching Inbound Processing StockInDetailsModal UI) ── */}
      {viewingBatch && (
        <ModalWrapper
          open={isDetailsModalOpen}
          title={`Stock-In Details — ${formatLotDisplay(viewingBatch)}`}
          titleBadge={<StatusBadge status={viewingBatch.status} />}
          subtitle="Review finished goods traceability lot, stock snapshot, and batch reference."
          onClose={() => setIsDetailsModalOpen(false)}
          maxWidthPx={820}
          bodyClassName="flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden"
        >
          {/* Scrollable Modal Body */}
          <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-6 py-5 space-y-5 custom-scrollbar text-ink">
            {/* Summary Strip */}
            <div className="rounded-inner border border-topbar bg-page px-4 py-3.5 grid grid-cols-2 sm:grid-cols-4 gap-x-5 gap-y-3">
              <div className="min-w-0 space-y-1">
                <span className="block type-caption text-ink-muted">Batch Reference</span>
                <span
                  className="block type-body-strong text-ink tabular-nums truncate"
                  title={viewingBatch.batchNumber || "—"}
                >
                  {viewingBatch.batchNumber || "—"}
                </span>
              </div>

              <div className="min-w-0 space-y-1">
                <span className="block type-caption text-ink-muted">Request Ref.</span>
                <span
                  className="block type-body-strong text-ink tabular-nums truncate"
                  title={viewingBatch.reqNumber || "—"}
                >
                  {viewingBatch.reqNumber || "—"}
                </span>
              </div>

              <div className="min-w-0 space-y-1">
                <span className="block type-caption text-ink-muted">Packaged By</span>
                <span
                  className="block type-body-strong text-ink truncate"
                  title={resolveStaffName(viewingBatch.packagedBy || viewingBatch.assignedCook) || "—"}
                >
                  {resolveStaffName(viewingBatch.packagedBy || viewingBatch.assignedCook) || "—"}
                </span>
              </div>

              <div className="min-w-0 space-y-1 sm:text-right">
                <span className="block type-caption text-ink-muted">
                  {viewingBatch.status === "For Stock-in" ? "Completed On" : "Stocked In On"}
                </span>
                <span className="block type-body-strong text-ink tabular-nums">
                  {formatModalDate(viewingBatch.completedDate || viewingBatch.packagedAt || viewingBatch.productionDate)}
                </span>
              </div>
            </div>

            {/* Items & Traceability Lots Section */}
            <div className="space-y-2.5">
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

              <div className="rounded-inner border border-input bg-surface overflow-hidden">
                <div className="overflow-x-auto custom-scrollbar">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="bg-page border-b border-topbar whitespace-nowrap">
                        <th className="px-3 py-2.5 type-table-header text-ink-muted">
                          Supply Name
                        </th>
                        <th className="px-3 py-2.5 type-table-header text-ink-muted">
                          UOM
                        </th>
                        <th className="px-3 py-2.5 type-table-header font-semibold text-ink-strong text-right">
                          {viewingBatch.status === "For Stock-in" ? "Stock to Put In" : "Stock Put In"}
                        </th>
                        <th className="px-3 py-2.5 type-table-header text-ink-muted text-right">
                          Current Stock
                        </th>
                        <th className="px-3 py-2.5 type-table-header text-ink-muted">
                          Lot No.
                        </th>
                        {viewingBatch.expiryDate && (
                          <th className="px-3 py-2.5 type-table-header text-ink-muted">
                            Expiry Date
                          </th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-divider">
                      <tr className="bg-surface hover:bg-page transition-colors">
                        <td className="px-3 py-2.5 type-table-cell font-medium text-ink whitespace-nowrap">
                          {viewingBatch.productName}
                        </td>
                        <td className="px-3 py-2.5 type-table-cell text-ink-muted whitespace-nowrap">
                          {viewingBatch.yieldUom || "jars"}
                        </td>
                        <td className="px-3 py-2.5 type-table-cell text-right font-semibold text-ink whitespace-nowrap tabular-nums">
                          {Number(viewingBatch.finalQuantity || viewingBatch.actualQuantity || 0).toLocaleString()}
                        </td>
                        <td className="px-3 py-2.5 type-table-cell text-right text-ink-muted whitespace-nowrap tabular-nums">
                          {currentStockForViewing.toLocaleString()}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span className="inline-flex items-center rounded-sm border border-divider bg-page px-2 py-0.5 font-mono type-caption text-ink-strong tabular-nums">
                            {formatLotDisplay(viewingBatch)}
                          </span>
                        </td>
                        {viewingBatch.expiryDate && (
                          <td className="px-3 py-2.5 type-caption text-ink-muted whitespace-nowrap tabular-nums">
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
            </div>

            {/* Notes (if user-entered notes exist; internal [STAGE]/[ACTIVITY] logs are excluded) */}
            {extractUserNotes(viewingBatch.notes) && (
              <div className="space-y-1.5">
                <span className="block type-label-field text-ink-strong">
                  Stock-In Notes / Storage Instructions
                </span>
                <div className="rounded-control border border-topbar bg-page px-3.5 py-2.5 type-body-secondary text-ink whitespace-pre-wrap">
                  {extractUserNotes(viewingBatch.notes)}
                </div>
              </div>
            )}
          </div>

          {/* Pinned Modal Footer */}
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 border-t border-topbar bg-page px-6 py-3.5">
            <p className="type-caption text-ink-muted tabular-nums">
              1 item ·{" "}
              {Number(viewingBatch.finalQuantity || viewingBatch.actualQuantity || 0).toLocaleString()}{" "}
              {viewingBatch.yieldUom || "jars"}{" "}
              {viewingBatch.status === "For Stock-in" ? "ready for stock-in" : "committed"}
            </p>
            <div className="flex items-center gap-2 ml-auto">
              <ModalNativeCloseButton
                fallbackOnClose={() => setIsDetailsModalOpen(false)}
                className="h-9 px-4 rounded-control border border-border bg-surface type-label-button-sm text-ink hover:bg-subtle transition-colors cursor-pointer"
              >
                Close
              </ModalNativeCloseButton>
              {!isAdmin && viewingBatch.status === "For Stock-in" && (
                <button
                  type="button"
                  onClick={() => handleOpenCommitForBatch(viewingBatch)}
                  className="h-9 px-4 rounded-control bg-primary type-label-button-sm text-on-brand hover:bg-primary-hover transition-colors cursor-pointer"
                >
                  Commit Stock-In
                </button>
              )}
            </div>
          </div>
        </ModalWrapper>
      )}
    </div>
  );
}
