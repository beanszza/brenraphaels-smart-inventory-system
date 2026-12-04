"use client";
import { FilterRow, StatusTabs } from "@/components/shared/StatusTabs";
import { FilterSelect } from "@/components/shared/FilterSelect";
import { useTrackedTransition } from "@/hooks/use-loading-bar";
import Link from "next/link";
import { useRouter } from "next/navigation";

import React, { useState, useEffect, useMemo } from "react";
import { RefreshCw, Plus, History } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SearchInput } from "@/components/shared/SearchInput";
import GrnTable from "./GrnTable";
import PendingReceivingTable from "./PendingReceivingTable";
import { CreateGrnForm } from "./CreateGrnModal";
import { GrnDetailsView } from "./GrnDetailsModal";
import { DeliveryDetailsView } from "./DeliveryDetailsModal";
import { useReceivingFullPage } from "./ReceivingFullPageContext";
import Pagination from "@/components/Pagination";
import { useStaff } from "@/context/StaffContext";
import { isQaStaff, isAdminStaff } from "@/lib/auth-roles";
import { GRN, ArrivedDelivery } from "./types";

type SubTab = "pending" | "posted";

interface GrnTabProps {
  initialReceipts: GRN[];
  initialDeliveries: ArrivedDelivery[];
}

export default function GrnTab({ initialReceipts, initialDeliveries }: GrnTabProps) {
  const router = useRouter();
  const staff = useStaff();
  const isQa = isQaStaff(staff);
  const isAdmin = isAdminStaff(staff);
  const onPosted = () => {
    if (isQa) {
      setActiveSubTab("posted");
      startRefresh(() => router.refresh());
    } else {
      window.dispatchEvent(new CustomEvent("receiving:switch-tab", { detail: "stockin" }));
    }
  };
  const [activeSubTab, setActiveSubTab] = useState<SubTab>("pending");
  const [loading, startRefresh] = useTrackedTransition();
  const [search, setSearch] = useState("");
  const [supplierFilter, setSupplierFilter] = useState("All");
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">("newest");
  const [page, setPage] = useState(1);
  const pageSize = 10;

  // Optimistic GRN overrides so a newly signed-off GRN appears immediately before router.refresh() completes
  const [recentReceipts, setRecentReceipts] = useState<Record<number, GRN>>({});
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRecentReceipts({});
  }, [initialReceipts]);

  const mergedReceipts = useMemo(() => {
    const overrides = Object.values(recentReceipts);
    if (overrides.length === 0) return initialReceipts;
    const byId = new Map<number, GRN>();
    for (const r of initialReceipts) byId.set(r.grnId, r);
    for (const ov of overrides) byId.set(ov.grnId, ov);
    return Array.from(byId.values());
  }, [initialReceipts, recentReceipts]);

  // Data states
  const postedGrns = useMemo(
    () => mergedReceipts.filter((g) => g.status !== "Draft" && g.status !== "Cancelled"),
    [mergedReceipts]
  );
  const pendingDeliveries = useMemo(() => {
    const postedDeliveryIds = new Set(postedGrns.map((g) => g.deliveryId));
    return initialDeliveries.filter(
      (d) => d.status === "Arrived" && !postedDeliveryIds.has(d.deliveryId)
    );
  }, [initialDeliveries, postedGrns]);

  // Full-page Create GRN / View GRN state
  const { setFullPageActive } = useReceivingFullPage();
  const [createPageOpen, setCreatePageOpen] = useState(false);
  const [targetDeliveryId, setTargetDeliveryId] = useState<number | undefined>(undefined);
  const [selectedGrn, setSelectedGrn] = useState<GRN | null>(null);
  const [detailsPageOpen, setDetailsPageOpen] = useState(false);

  // Full-page Delivery details view
  const [viewDelivery, setViewDelivery] = useState<ArrivedDelivery | null>(null);
  const [deliveryDetailsOpen, setDeliveryDetailsOpen] = useState(false);

  useEffect(() => {
    setFullPageActive(
      createPageOpen ||
        (detailsPageOpen && !!selectedGrn) ||
        (deliveryDetailsOpen && !!viewDelivery)
    );
    return () => setFullPageActive(false);
  }, [createPageOpen, detailsPageOpen, selectedGrn, deliveryDetailsOpen, viewDelivery, setFullPageActive]);

  const fetchData = () => startRefresh(() => router.refresh());

  // Counts
  const counts = useMemo(
    () => ({
      pending: pendingDeliveries.length,
      posted: postedGrns.length,
    }),
    [pendingDeliveries, postedGrns]
  );

  // Unique Suppliers from both pending deliveries and posted GRNs
  const uniqueSuppliers = useMemo(() => {
    const set = new Set<string>();
    pendingDeliveries.forEach((d) => {
      if (d.supplierName) set.add(d.supplierName);
    });
    postedGrns.forEach((g) => {
      if (g.supplierName) set.add(g.supplierName);
    });
    return Array.from(set).sort();
  }, [pendingDeliveries, postedGrns]);

  // Filter & sort pending deliveries
  const filteredDeliveries = useMemo(() => {
    let filtered = pendingDeliveries;

    if (supplierFilter !== "All") {
      filtered = filtered.filter((d) => d.supplierName === supplierFilter);
    }

    if (search.trim()) {
      const s = search.toLowerCase();
      filtered = filtered.filter((d) => {
        return (
          d.deliveryNumber?.toLowerCase().includes(s) ||
          d.poNumber?.toLowerCase().includes(s) ||
          d.prNumber?.toLowerCase().includes(s) ||
          d.supplierName?.toLowerCase().includes(s) ||
          d.carrier?.toLowerCase().includes(s)
        );
      });
    }

    return [...filtered].sort((a, b) => {
      const aTime = new Date(a.actualArrival || a.estimatedArrival || 0).getTime();
      const bTime = new Date(b.actualArrival || b.estimatedArrival || 0).getTime();
      const cmp = aTime !== bTime ? aTime - bTime : (a.deliveryId ?? 0) - (b.deliveryId ?? 0);
      return sortOrder === "newest" ? -cmp : cmp;
    });
  }, [pendingDeliveries, search, supplierFilter, sortOrder]);

  // Filter & sort posted GRNs
  const filteredGrns = useMemo(() => {
    let filtered = postedGrns;

    if (supplierFilter !== "All") {
      filtered = filtered.filter((g) => g.supplierName === supplierFilter);
    }

    if (search.trim()) {
      const s = search.toLowerCase();
      filtered = filtered.filter((g) => {
        return (
          g.grnNumber?.toLowerCase().includes(s) ||
          g.poNumber?.toLowerCase().includes(s) ||
          g.prNumber?.toLowerCase().includes(s) ||
          g.deliveryNumber?.toLowerCase().includes(s) ||
          g.supplierName?.toLowerCase().includes(s)
        );
      });
    }

    return [...filtered].sort((a, b) => {
      const aTime = new Date(a.receivedDate || a.createdAt || 0).getTime();
      const bTime = new Date(b.receivedDate || b.createdAt || 0).getTime();
      const cmp = aTime !== bTime ? aTime - bTime : (a.grnId ?? 0) - (b.grnId ?? 0);
      return sortOrder === "newest" ? -cmp : cmp;
    });
  }, [postedGrns, search, supplierFilter, sortOrder]);

  // Pagination for active list
  const currentList = activeSubTab === "pending" ? filteredDeliveries : filteredGrns;
  const totalCount = currentList.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  const paginatedDeliveries = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredDeliveries.slice(start, start + pageSize);
  }, [filteredDeliveries, page, pageSize]);

  const paginatedGrns = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredGrns.slice(start, start + pageSize);
  }, [filteredGrns, page, pageSize]);

  // Handlers
  const handleViewDelivery = (del: ArrivedDelivery) => {
    setViewDelivery(del);
    setDeliveryDetailsOpen(true);
  };

  const handleCreateGrn = (deliveryId?: number) => {
    setTargetDeliveryId(deliveryId);
    setDetailsPageOpen(false);
    setDeliveryDetailsOpen(false);
    setViewDelivery(null);
    setCreatePageOpen(true);
  };

  const handleSelectGrn = (grn: GRN) => {
    setSelectedGrn(grn);
    setCreatePageOpen(false);
    setDetailsPageOpen(true);
  };

  // Full-page Unified Create GRN + QA view (matching Figma Form · New goods receipt note 142:21)
  if (createPageOpen) {
    return (
      <CreateGrnForm
        embedded
        initialDeliveryId={targetDeliveryId}
        initialDeliveries={pendingDeliveries}
        initialReceipts={mergedReceipts}
        onClose={() => {
          setCreatePageOpen(false);
          setTargetDeliveryId(undefined);
        }}
        onSuccess={(grn) => {
          if (grn?.grnId) {
            setRecentReceipts((prev) => ({ ...prev, [grn.grnId]: grn }));
          }
          fetchData();
          setCreatePageOpen(false);
          setTargetDeliveryId(undefined);
          setActiveSubTab("posted");
          setSelectedGrn(grn);
          setDetailsPageOpen(true);
        }}
      />
    );
  }

  // Full-page GRN Details view (matching CreateGrnForm & Figma 142:433)
  if (detailsPageOpen && selectedGrn) {
    const latestGrn =
      mergedReceipts.find((r) => r.grnId === selectedGrn.grnId) || selectedGrn;
    return (
      <GrnDetailsView
        embedded
        grn={latestGrn}
        onClose={() => {
          setDetailsPageOpen(false);
          setSelectedGrn(null);
        }}
        onUpdated={() => {
          fetchData();
        }}
        onPosted={onPosted}
      />
    );
  }

  // Full-page Pending Delivery Details view
  if (deliveryDetailsOpen && viewDelivery) {
    return (
      <DeliveryDetailsView
        open={deliveryDetailsOpen}
        delivery={viewDelivery}
        onClose={() => {
          setDeliveryDetailsOpen(false);
          setViewDelivery(null);
        }}
        onCreateGrn={(deliveryId) => handleCreateGrn(deliveryId)}
      />
    );
  }

  return (
    <div className="space-y-5 animate-page-in">
      {/* Single Unified Page Header with Top-Right Actions (no redundant outer tab bar) */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="type-page-title text-ink">Goods Receiving &amp; Inbound Logistics</h1>
          <p className="mt-1 type-body text-ink-muted">
            Receive inbound supplier deliveries, verify batch counts, and conduct Quality Assurance inspections.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            variant="outline"
            size="sm"
            onClick={fetchData}
            disabled={loading}
            className="flex items-center justify-center gap-1.5 rounded-control bg-surface border border-border px-3.5 py-2 type-label-button text-ink hover:bg-subtle transition-colors h-9 shadow-none cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" /> Refresh
          </Button>

          {isAdmin && (
            <Button
              asChild
              variant="outline"
              size="sm"
              className="flex items-center justify-center gap-1.5 rounded-control bg-surface border border-border px-3.5 py-2 type-label-button text-ink hover:bg-subtle transition-colors h-9 shadow-none cursor-pointer"
            >
              <Link href="/goods-receiving/logs">
                <History className="w-4 h-4" /> Transaction History
              </Link>
            </Button>
          )}

          <Button
            type="button"
            onClick={() => handleCreateGrn(undefined)}
            className="flex items-center justify-center gap-1.5 rounded-control bg-primary px-3.5 py-2 type-label-button text-on-brand hover:bg-primary-hover transition-colors h-9 shadow-none cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Create Goods Receipt Note
          </Button>
        </div>
      </div>

      {/* Sub-tabs with the search & filter row */}
      <StatusTabs
        label="Receiving view"
        active={activeSubTab}
        onSelect={(id) => {
          setActiveSubTab(id as typeof activeSubTab);
          setPage(1);
        }}
        tabs={[
          { key: "pending", label: "Pending Receiving", count: counts.pending },
          { key: "posted", label: "Posted GRNs", count: counts.posted },
        ]}
      >
        <FilterRow>
          <SearchInput
            aria-label="Search records"
            placeholder={
            activeSubTab === "pending"
              ? "Search delivery or supplier..."
              : "Search GRN, delivery, or supplier..."
          }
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
            options={[{ value: "All", label: "All suppliers" }, ...uniqueSuppliers.map((supp) => ({ value: supp, label: supp }))]}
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
      <div className="rounded-card border border-border bg-surface p-5">
        {activeSubTab === "pending" ? (
          <PendingReceivingTable
            deliveries={paginatedDeliveries}
            loading={loading}
            onViewDelivery={handleViewDelivery}
          />
        ) : (
          <GrnTable
            grns={paginatedGrns}
            loading={loading}
            onSelectGrn={handleSelectGrn}
          />
        )}

        <Pagination
          currentPage={page}
          totalPages={totalPages}
          totalCount={totalCount}
          onPageChange={setPage}
          embedded
        />
      </div>
    </div>
  );
}
