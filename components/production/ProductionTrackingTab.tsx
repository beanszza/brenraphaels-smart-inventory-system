"use client";
import { ProductionSkeleton } from "./ProductionSkeleton";
import { listBatches as productionListBatches } from "@/app/actions/production/batches";
import { actionResponse } from "@/lib/resources/action-response";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import { History, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { PageHeader } from "@/components/shared/PageHeader";
import { SearchInput } from "@/components/shared/SearchInput";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { useIsAdmin } from "@/context/StaffContext";
import { ProductionBatchEntity } from "./types";
import ProductionBatchDetailView from "./ProductionBatchDetailView";

type KitchenStatusFilter = "all" | "not_started" | "in_production" | "packaging";

function getBatchPhase(b: ProductionBatchEntity): Exclude<KitchenStatusFilter, "all"> {
  if (b.status === "Not Started") return "not_started";
  if (b.currentStage === "Packaging" || b.stage === "Packaging") return "packaging";
  return "in_production";
}

interface ProductionTrackingTabProps {
  initialRows: ProductionBatchEntity[];
  initialBatchId?: number | null;
  onNavigateToBatches?: () => void;
  currentUser: string;
}

export default function ProductionTrackingTab({
  initialRows,
  initialBatchId,
  currentUser,
}: ProductionTrackingTabProps) {
  const isAdmin = useIsAdmin();
  const [batches, setBatches] = useState<ProductionBatchEntity[]>(initialRows);
  const [loading, setLoading] = useState<boolean>(false);
  const [selectedBatchId, setSelectedBatchId] = useState<number | null>(initialBatchId ?? null);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<KitchenStatusFilter>("all");

  const fetchBatches = useCallback(async () => {
    setLoading(true);
    try {
      const res = await actionResponse(productionListBatches());
      const list = Array.isArray(res.data)
        ? res.data
        : Array.isArray(res.data?.data)
        ? res.data.data
        : [];
      setBatches(list);
    } catch (err: any) {
      console.error(err);
      toast.error("Failed to load production batches.");
    } finally {
      setLoading(false);
    }
  }, []);

  // Active Batches = Batches currently undergoing kitchen production or packaging
  // (Excluding rejected, completed, stocked in, for stock-in, or already sent to QA)
  const activeBatches = useMemo(() => {
    return batches.filter(
      (b) =>
        b.status !== "Rejected" &&
        b.status !== "Completed" &&
        b.status !== "Stocked In" &&
        b.status !== "For Stock-in" &&
        b.status !== "For QA" &&
        b.status !== "Cancelled"
    );
  }, [batches]);

  const filterCounts = useMemo(() => {
    let not_started = 0;
    let in_production = 0;
    let packaging = 0;
    for (const b of activeBatches) {
      const phase = getBatchPhase(b);
      if (phase === "not_started") not_started++;
      else if (phase === "packaging") packaging++;
      else in_production++;
    }
    return {
      all: activeBatches.length,
      not_started,
      in_production,
      packaging,
    };
  }, [activeBatches]);

  const displayedBatches = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return activeBatches.filter((b) => {
      if (statusFilter !== "all" && getBatchPhase(b) !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        b.batchNumber?.toLowerCase().includes(q) ||
        (b.reqNumber && b.reqNumber.toLowerCase().includes(q)) ||
        b.productName?.toLowerCase().includes(q) ||
        (b.recipeName && b.recipeName.toLowerCase().includes(q)) ||
        (b.assignedCook && b.assignedCook.toLowerCase().includes(q))
      );
    });
  }, [activeBatches, searchQuery, statusFilter]);

  // If currently selected batch is no longer active (e.g. finished packaging -> moved to QA), clear selection
  useEffect(() => {
    if (selectedBatchId && !loading) {
      const stillActive = activeBatches.some((b) => b.batchId === selectedBatchId);
      if (!stillActive) {
        setSelectedBatchId(null);
      }
    }
  }, [activeBatches, selectedBatchId, loading]);

  if (selectedBatchId) {
    return (
      <div className="animate-page-in">
        <ProductionBatchDetailView
          batchId={selectedBatchId}
          onBack={() => setSelectedBatchId(null)}
          currentUser={currentUser}
          onRefreshList={fetchBatches}
        />
      </div>
    );
  }

  const filterOptions: Array<{ key: KitchenStatusFilter; label: string; count: number }> = [
    { key: "all", label: "All", count: filterCounts.all },
    { key: "not_started", label: "Not started", count: filterCounts.not_started },
    { key: "in_production", label: "In production", count: filterCounts.in_production },
    { key: "packaging", label: "Packaging", count: filterCounts.packaging },
  ];

  return (
    <div className="space-y-5 animate-page-in">
      {/* Single Clean Page Header */}
      <PageHeader
        title="Kitchen Operations"
        description="Track active kitchen batches, advance cooking stages, and complete packaging."
        actions={
          <div className="flex items-center gap-2">
            {isAdmin && (
              <Button
                asChild
                variant="outline"
                size="sm"
                className="flex items-center gap-1.5 rounded-control bg-surface border border-input px-3.5 h-9 type-label-button-sm text-ink hover:bg-subtle transition-colors cursor-pointer shadow-none"
              >
                <Link href="/production-quality/logs">
                  <History className="w-4 h-4" /> Transaction History
                </Link>
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={fetchBatches}
              disabled={loading}
              className="flex items-center gap-1.5 h-9 px-3.5 rounded-control border border-input bg-surface hover:bg-subtle text-ink type-label-button-sm cursor-pointer shadow-none"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-ink-secondary ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </Button>
          </div>
        }
      />

      {/* Filter Pills + Search Controls Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Filter active batches">
          {filterOptions.map((opt) => {
            const isActive = statusFilter === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setStatusFilter(opt.key)}
                className={`px-3 h-8 rounded-control type-label-button-sm transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                  isActive
                    ? "bg-status-purple-bg text-primary"
                    : "text-ink-muted hover:text-ink hover:bg-subtle"
                }`}
              >
                <span>{opt.label}</span>
                <span className={`tabular-nums ${isActive ? "text-primary" : "text-ink-disabled"}`}>
                  {opt.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="w-full sm:w-[280px]">
          <SearchInput
            containerClassName="h-9"
            placeholder="Search batch, request, or product..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="type-body-secondary"
          />
        </div>
      </div>

      {/* Flat White Active Batches Table Card */}
      <div className="rounded-card border border-border bg-surface overflow-hidden">
        {loading ? (
          <ProductionSkeleton />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-border bg-page">
                  <th className="py-2.5 px-4 type-table-header text-ink-muted whitespace-nowrap">Batch ID</th>
                  <th className="py-2.5 px-4 type-table-header text-ink-muted whitespace-nowrap">Product</th>
                  <th className="py-2.5 px-4 type-table-header text-ink-muted whitespace-nowrap">Request</th>
                  <th className="py-2.5 px-4 type-table-header text-ink-muted whitespace-nowrap">Current stage</th>
                  <th className="py-2.5 px-4 type-table-header text-ink-muted text-right whitespace-nowrap">Target output</th>
                  <th className="py-2.5 px-4 type-table-header text-ink-muted whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-4 type-table-header text-ink-muted text-right whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody>
                {displayedBatches.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 px-4 text-center type-body-secondary text-ink-muted">
                      {activeBatches.length === 0
                        ? "No active batches in kitchen production."
                        : "No active batches match your current filter or search."}
                    </td>
                  </tr>
                ) : (
                  displayedBatches.map((b) => {
                    const phase = getBatchPhase(b);
                    const subline = [b.variant, b.recipeName].filter(Boolean).join(" · ");
                    const stageLabel =
                      phase === "not_started"
                        ? "Waiting to start"
                        : b.currentStage || b.stage || "Pre-Production";

                    return (
                      <tr
                        key={b.batchId}
                        onClick={() => setSelectedBatchId(b.batchId)}
                        className="border-b border-divider last:border-b-0 hover:bg-page transition-colors cursor-pointer group"
                      >
                        <td className="py-3.5 px-4 type-table-id text-primary whitespace-nowrap">
                          {b.batchNumber}
                        </td>
                        <td className="py-3.5 px-4 min-w-[200px]">
                          <div className="type-body-strong text-ink truncate" title={b.productName || b.recipeName}>
                            {b.productName || b.recipeName}
                          </div>
                          {subline && (
                            <div className="type-caption text-ink-muted truncate" title={subline}>
                              {subline}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 type-table-cell text-ink-secondary whitespace-nowrap">
                          {b.reqNumber || "—"}
                        </td>
                        <td className="py-3.5 px-4 type-table-cell whitespace-nowrap">
                          <span className={phase === "not_started" ? "text-ink-muted" : "font-medium text-ink"}>
                            {stageLabel}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 type-table-cell font-medium text-ink text-right tabular-nums whitespace-nowrap">
                          {b.estimatedQuantity} {b.yieldUom || "jars"}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          {phase === "not_started" ? (
                            <StatusBadge status="Not Yet Started" />
                          ) : phase === "packaging" ? (
                            <StatusBadge status="For QA">Packaging</StatusBadge>
                          ) : (
                            <StatusBadge status={b.status || "In Production"} />
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <span className="type-label-button-sm text-primary group-hover:underline">
                            Open →
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Soft Lavender-Gray Footer Info Bar */}
        <div className="p-3 bg-surface border-t border-divider">
          <div className="px-3.5 py-2.5 rounded-inner bg-switcher type-caption text-ink-secondary">
            Click any active batch to advance its sequential cooking stages and record packaging results before forwarding to Quality Assurance.
          </div>
        </div>
      </div>
    </div>
  );
}
