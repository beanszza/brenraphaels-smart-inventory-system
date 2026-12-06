"use client";
import { FilterRow, StatusTabs } from "@/components/shared/StatusTabs";
import { FilterSelect } from "@/components/shared/FilterSelect";
import { useTrackedTransition } from "@/hooks/use-loading-bar";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useStaff } from "@/context/StaffContext";
import { isAdminStaff } from "@/lib/auth-roles";

import React, { useState, useEffect, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { SearchInput } from "@/components/shared/SearchInput";
import DiscrepancyTable from "./DiscrepancyTable";
import { DiscrepancyDetailsView } from "./DiscrepancyDetailsModal";
import { useReceivingFullPage } from "./ReceivingFullPageContext";
import Pagination from "@/components/Pagination";
import { Discrepancy } from "./types";

type DiscrepancySubTab = "short" | "rejected" | "over";

export default function DiscrepancyTab({ initialDiscrepancies }: { initialDiscrepancies: Discrepancy[] }) {
  const router = useRouter();
  const staff = useStaff();
  const isAdmin = isAdminStaff(staff);
  const discrepancies = initialDiscrepancies;
  const [loading, startRefresh] = useTrackedTransition();
  const [search, setSearch] = useState("");
  const [supplierFilter, setSupplierFilter] = useState("All");
  const [activeSubTab, setActiveSubTab] = useState<DiscrepancySubTab>("short");
  const [page, setPage] = useState(1);
  const pageSize = 10;

  const { setFullPageActive } = useReceivingFullPage();
  const [selectedDiscrepancy, setSelectedDiscrepancy] = useState<Discrepancy | null>(null);

  useEffect(() => {
    setFullPageActive(!!selectedDiscrepancy);
    return () => setFullPageActive(false);
  }, [selectedDiscrepancy, setFullPageActive]);

  const fetchDiscrepancies = () => startRefresh(() => router.refresh());

  // Counts for each subtab
  const counts = useMemo(() => {
    let shortCount = 0;
    let rejectedCount = 0;
    let overCount = 0;

    discrepancies.forEach((d) => {
      const t = d.discrepancyType;
      if (t === "PartialShort" || t === "Short") shortCount++;
      else if (t === "Rejected") rejectedCount++;
      else if (t === "OverSupply" || t === "Over") overCount++;
    });

    return {
      short: shortCount,
      rejected: rejectedCount,
      over: overCount,
      all: discrepancies.length,
    };
  }, [discrepancies]);

  // Unique Suppliers
  const uniqueSuppliers = useMemo(() => {
    const set = new Set<string>();
    discrepancies.forEach((d) => {
      if (d.supplierName) set.add(d.supplierName);
    });
    return Array.from(set).sort();
  }, [discrepancies]);

  // Filtered list
  const filteredDiscrepancies = useMemo(() => {
    return discrepancies.filter((d) => {
      const t = d.discrepancyType;
      if (activeSubTab === "short" && t !== "PartialShort" && t !== "Short") return false;
      if (activeSubTab === "rejected" && t !== "Rejected") return false;
      if (activeSubTab === "over" && t !== "OverSupply" && t !== "Over") return false;

      // Supplier filter
      if (supplierFilter !== "All" && d.supplierName !== supplierFilter) return false;

      if (search.trim()) {
        const s = search.toLowerCase();
        return (
          d.discrepancyNumber?.toLowerCase().includes(s) ||
          d.grnNumber?.toLowerCase().includes(s) ||
          d.poNumber?.toLowerCase().includes(s) ||
          d.prNumber?.toLowerCase().includes(s) ||
          d.supplierName?.toLowerCase().includes(s) ||
          d.itemName?.toLowerCase().includes(s) ||
          d.resolutionType?.toLowerCase().includes(s) ||
          d.lossReportNumber?.toLowerCase().includes(s) ||
          d.rtvNumber?.toLowerCase().includes(s)
        );
      }
      return true;
    });
  }, [discrepancies, activeSubTab, search, supplierFilter]);

  const totalCount = filteredDiscrepancies.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const paginatedList = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredDiscrepancies.slice(start, start + pageSize);
  }, [filteredDiscrepancies, page, pageSize]);

  const handleSelect = (item: Discrepancy) => {
    setSelectedDiscrepancy(item);
  };

  if (selectedDiscrepancy) {
    const latest =
      discrepancies.find((d) => d.discrepancyId === selectedDiscrepancy.discrepancyId) ||
      selectedDiscrepancy;
    return (
      <DiscrepancyDetailsView
        discrepancy={latest}
        onClose={() => setSelectedDiscrepancy(null)}
        onResolved={() => {
          fetchDiscrepancies();
        }}
      />
    );
  }

  const tabs = [
    { id: "short" as DiscrepancySubTab, label: "Partial / Short", count: counts.short },
    { id: "rejected" as DiscrepancySubTab, label: "Rejected", count: counts.rejected },
    { id: "over" as DiscrepancySubTab, label: "Over Supply", count: counts.over },
  ];

  return (
    <div className="space-y-5 animate-page-in">
      {/* Top Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="type-page-title text-ink">Discrepancies</h2>
          <p className="mt-1 type-body text-ink-muted">
            Review and resolve delivery shortages, rejections, and over-supplies.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={fetchDiscrepancies}
            disabled={loading}
            className="flex items-center justify-center gap-1.5 h-9 rounded-control border border-border bg-surface px-3.5 py-2 type-label-button text-ink hover:bg-subtle transition-colors shadow-none cursor-pointer"
          >
            Refresh
          </Button>
          {isAdmin && (
            <Button
              asChild
              variant="outline"
              size="sm"
              className="h-9 rounded-control border border-border bg-surface px-3.5 py-2 type-label-button text-ink hover:bg-subtle transition-colors shadow-none cursor-pointer"
            >
              <Link href="/inbound-processing/logs">
                Transaction History
              </Link>
            </Button>
          )}
        </div>
      </div>

      {/* Sub-tabs with the search & filter row */}
      <StatusTabs
        label="Discrepancy status"
        active={activeSubTab}
        onSelect={(id) => {
          setActiveSubTab(id as typeof activeSubTab);
          setPage(1);
        }}
        tabs={tabs.map((t) => ({ key: t.id, label: t.label, count: t.count }))}
      >
        <FilterRow>
          <SearchInput
            aria-label="Search records"
            placeholder="Search discrepancy, GRN, or item..."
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
        </FilterRow>
      </StatusTabs>

      {/* Padded Table Card */}
      <div className="rounded-card border border-border bg-surface p-5">
        <DiscrepancyTable
          discrepancies={paginatedList}
          loading={loading}
          onSelectDiscrepancy={handleSelect}
        />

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
