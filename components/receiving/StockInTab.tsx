"use client";
import { FilterRow, StatusTabs } from "@/components/shared/StatusTabs";
import { FilterSelect } from "@/components/shared/FilterSelect";
import { useTrackedTransition } from "@/hooks/use-loading-bar";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ReceivingSkeleton } from "./ReceivingSkeleton";

import React, { useState, useEffect, useMemo } from "react";
import { MoreHorizontal, Eye, RefreshCw, Plus, History } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SearchInput } from "@/components/shared/SearchInput";
import { StatusBadge } from "@/components/shared/StatusBadge";
import Pagination from "@/components/Pagination";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useStaff } from "@/context/StaffContext";
import { isAdminStaff } from "@/lib/auth-roles";
import { CreateStockInForm } from "./CreateStockInModal";
import { StockInDetailsView } from "./StockInDetailsModal";
import { useReceivingFullPage } from "./ReceivingFullPageContext";
import { GRN, StockIn } from "./types";

interface StockInTabProps {
  initialStockIns: StockIn[];
  initialEligibleGrns?: GRN[];
}

export default function StockInTab({
  initialStockIns,
  initialEligibleGrns,
}: StockInTabProps) {
  const router = useRouter();
  const staff = useStaff();
  const isAdmin = isAdminStaff(staff);
  const [loading, startRefresh] = useTrackedTransition();
  const [search, setSearch] = useState("");
  const [supplierFilter, setSupplierFilter] = useState("All");
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">("newest");
  const [page, setPage] = useState(1);
  const pageSize = 10;

  // Optimistic overrides so a newly committed Stock-In appears immediately before router.refresh() completes
  const [recentStockIns, setRecentStockIns] = useState<Record<number, StockIn>>({});
  const [committedGrnIds, setCommittedGrnIds] = useState<Set<number>>(() => new Set());

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRecentStockIns({});
    setCommittedGrnIds(new Set());
  }, [initialStockIns, initialEligibleGrns]);

  const mergedStockIns = useMemo(() => {
    const overrides = Object.values(recentStockIns);
    if (overrides.length === 0) return initialStockIns;
    const byId = new Map<number, StockIn>();
    for (const s of initialStockIns) byId.set(s.stockInId, s);
    for (const ov of overrides) byId.set(ov.stockInId, ov);
    return Array.from(byId.values());
  }, [initialStockIns, recentStockIns]);

  const availableEligibleGrns = useMemo(() => {
    if (initialEligibleGrns === undefined) return undefined;
    if (committedGrnIds.size === 0) return initialEligibleGrns;
    return initialEligibleGrns.filter((g) => !committedGrnIds.has(g.grnId));
  }, [initialEligibleGrns, committedGrnIds]);

  // Full-page Create / Details view state (matching GrnTab & PRTab)
  const { setFullPageActive } = useReceivingFullPage();
  const [createPageOpen, setCreatePageOpen] = useState(false);
  const [selectedStockIn, setSelectedStockIn] = useState<StockIn | null>(null);
  const [detailsPageOpen, setDetailsPageOpen] = useState(false);

  useEffect(() => {
    setFullPageActive(createPageOpen || (detailsPageOpen && !!selectedStockIn));
    return () => setFullPageActive(false);
  }, [createPageOpen, detailsPageOpen, selectedStockIn, setFullPageActive]);

  const fetchStockIns = () => startRefresh(() => router.refresh());

  // Active/Committed Stock-Ins (excluding rejected/cancelled records)
  const committedStockIns = useMemo(() => {
    return mergedStockIns.filter((s) => s.status !== "Rejected" && s.status !== "Cancelled");
  }, [mergedStockIns]);

  // Unique Suppliers
  const uniqueSuppliers = useMemo(() => {
    const set = new Set<string>();
    committedStockIns.forEach((s) => {
      if (s.supplierName) set.add(s.supplierName);
    });
    return Array.from(set).sort();
  }, [committedStockIns]);

  // Search, Supplier Filter & Sort (Newest to oldest / Oldest to newest)
  const searchFiltered = useMemo(() => {
    let filtered = committedStockIns;

    if (supplierFilter !== "All") {
      filtered = filtered.filter((s) => s.supplierName === supplierFilter);
    }

    if (search.trim()) {
      const q = search.toLowerCase();
      filtered = filtered.filter((s) => {
        return (
          s.stockInNumber?.toLowerCase().includes(q) ||
          s.grnNumber?.toLowerCase().includes(q) ||
          s.supplierName?.toLowerCase().includes(q) ||
          s.createdBy?.toLowerCase().includes(q) ||
          s.committedBy?.toLowerCase().includes(q)
        );
      });
    }

    return [...filtered].sort((a, b) => {
      const aTime = new Date(a.committedAt || a.createdAt || 0).getTime();
      const bTime = new Date(b.committedAt || b.createdAt || 0).getTime();
      const cmp = aTime !== bTime ? aTime - bTime : (a.stockInId ?? 0) - (b.stockInId ?? 0);
      return sortOrder === "newest" ? -cmp : cmp;
    });
  }, [committedStockIns, search, supplierFilter, sortOrder]);

  // Pagination
  const totalCount = searchFiltered.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const paginatedList = useMemo(() => {
    const start = (page - 1) * pageSize;
    return searchFiltered.slice(start, start + pageSize);
  }, [searchFiltered, page, pageSize]);

  // Full-page Create Stock-In view
  if (createPageOpen) {
    return (
      <CreateStockInForm
        embedded
        initialEligibleGrns={availableEligibleGrns}
        onClose={() => setCreatePageOpen(false)}
        onSuccess={(saved) => {
          if (saved?.stockInId) {
            setRecentStockIns((prev) => ({ ...prev, [saved.stockInId]: saved }));
          }
          if (saved?.grnId) {
            setCommittedGrnIds((prev) => {
              const next = new Set(prev);
              next.add(saved.grnId);
              return next;
            });
          }
          setCreatePageOpen(false);
          setPage(1);
          if (saved?.stockInId) {
            setSelectedStockIn(saved);
            setDetailsPageOpen(true);
          }
          fetchStockIns();
        }}
      />
    );
  }

  // Full-page Stock-In Details view
  if (detailsPageOpen && selectedStockIn) {
    const latestStockIn =
      mergedStockIns.find((s) => s.stockInId === selectedStockIn.stockInId) || selectedStockIn;
    return (
      <StockInDetailsView
        embedded
        stockIn={latestStockIn}
        onClose={() => {
          setDetailsPageOpen(false);
          setSelectedStockIn(null);
        }}
        onSuccess={() => {
          fetchStockIns();
        }}
      />
    );
  }

  return (
    <div className="space-y-5 animate-page-in">
      {/* Top Header (matching PRTab & GrnTab typography and spacing) */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="type-page-title text-ink">Stock In</h2>
          <p className="mt-1 type-body text-ink-muted">
            Record approved goods into inventory and download printable lot QR labels.
          </p>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={fetchStockIns}
            disabled={loading}
            className="h-9 px-3.5 py-2 type-label-button rounded-control border border-border bg-surface hover:bg-subtle text-ink flex items-center gap-1.5 cursor-pointer shadow-none"
          >
            <RefreshCw className="w-4 h-4" />
            Refresh
          </Button>
          {isAdmin && (
            <Button
              asChild
              variant="outline"
              size="sm"
              className="h-9 px-3.5 py-2 type-label-button rounded-control border border-border bg-surface hover:bg-subtle text-ink flex items-center gap-1.5 cursor-pointer shadow-none"
            >
              <Link href="/inbound-processing/logs">
                <History className="w-4 h-4" />
                Transaction History
              </Link>
            </Button>
          )}
          <Button
            type="button"
            onClick={() => {
              setDetailsPageOpen(false);
              setCreatePageOpen(true);
            }}
            className="h-9 px-3.5 py-2 type-label-button rounded-control bg-primary text-on-brand hover:bg-primary-hover flex items-center gap-1.5 cursor-pointer shadow-none"
          >
            <Plus className="w-4 h-4" />
            Create Stock-In
          </Button>
        </div>
      </div>

      {/* Committed tab with the search & filter row */}
      <StatusTabs
        label="Stock-in view"
        active="committed"
        tabs={[{ key: "committed", label: "Committed", count: committedStockIns.length }]}
      >
        <FilterRow>
          <SearchInput
            aria-label="Search records"
            placeholder="Search stock-in, GRN, or supplier..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
          <FilterSelect
            label="Supplier"
            prefix="Supplier:"
            value={supplierFilter}
            onChange={(val) => {
              setSupplierFilter(val);
              setPage(1);
            }}
            options={[
              { value: "All", label: "All suppliers" },
              ...uniqueSuppliers.map((supp) => ({ value: supp, label: supp })),
            ]}
          />
          <FilterSelect
            label="Sort"
            prefix="Sort:"
            value={sortOrder}
            onChange={(val) => {
              setSortOrder(val as "newest" | "oldest");
              setPage(1);
            }}
            options={[
              { value: "newest", label: "Newest to oldest" },
              { value: "oldest", label: "Oldest to newest" },
            ]}
          />
        </FilterRow>
      </StatusTabs>

      {/* Padded Table Card */}
      {loading ? (
        <ReceivingSkeleton />
      ) : (
        <div className="rounded-card border border-border bg-surface p-5">
          <div className="overflow-x-auto custom-scrollbar">
            <table className="w-full min-w-[760px] border-collapse">
              <thead>
                <tr className="border-b border-divider">
                  <th className="sticky left-0 z-20 bg-surface pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap min-w-[150px]">Stock-In No.</th>
                  <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">Goods receipt note No.</th>
                  <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">Supplier</th>
                  <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">Date</th>
                  <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-center whitespace-nowrap">Items</th>
                  <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">Status</th>
                  <th className="w-16 pb-2.5 pt-1 pl-4 type-table-header text-ink-muted text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-divider">
                {paginatedList.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center type-body text-ink-muted">
                      No committed stock-in records found
                    </td>
                  </tr>
                ) : (
                  paginatedList.map((s) => (
                    <tr
                      key={s.stockInId}
                      onClick={() => {
                        setSelectedStockIn(s);
                        setCreatePageOpen(false);
                        setDetailsPageOpen(true);
                      }}
                      className="group hover:bg-page transition-colors cursor-pointer"
                    >
                      <td className="sticky left-0 z-10 bg-surface group-hover:bg-page transition-colors py-3 pr-4 type-body font-medium text-primary whitespace-nowrap tabular-nums min-w-[150px]">
                        {s.stockInNumber}
                      </td>
                      <td className="py-3 pr-4 type-body text-ink whitespace-nowrap tabular-nums">
                        {s.grnNumber}
                      </td>
                      <td className="py-3 pr-4 type-body text-ink max-w-[200px] truncate" title={s.supplierName}>
                        {s.supplierName}
                      </td>
                      <td className="py-3 pr-4 type-body text-ink whitespace-nowrap">
                        {new Date(s.committedAt || s.createdAt).toLocaleDateString()}
                      </td>
                      <td className="py-3 pr-4 type-body text-ink text-center whitespace-nowrap tabular-nums">
                        {s.lines.length}
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap">
                        <StatusBadge status={s.status} />
                      </td>
                      <td
                        className="w-16 py-3 pl-4 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              type="button"
                              aria-label="Record actions"
                              onClick={(e) => e.stopPropagation()}
                              className="p-1.5 rounded-control text-ink-muted hover:text-ink hover:bg-subtle transition-colors focus:outline-none cursor-pointer"
                            >
                              <MoreHorizontal size={18} />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent
                            align="end"
                            onClick={(e) => e.stopPropagation()}
                            className="w-44"
                          >
                            <DropdownMenuItem
                              onSelect={() => {
                                setSelectedStockIn(s);
                                setCreatePageOpen(false);
                                setDetailsPageOpen(true);
                              }}
                              className="cursor-pointer type-body-secondary"
                            >
                              <Eye size={14} className="shrink-0" /> View &amp; QR Tags
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <Pagination
            currentPage={page}
            totalPages={totalPages}
            totalCount={totalCount}
            onPageChange={setPage}
            embedded
          />
        </div>
      )}
    </div>
  );
}
