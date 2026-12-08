"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Plus, FileText, RefreshCw } from "lucide-react";
import { SearchInput } from "@/components/shared/SearchInput";
import Link from "next/link";
import Pagination from "@/components/Pagination";
import { useIsAdmin } from "@/context/StaffContext";
import { SupplyItem } from "./types";
import SupplyTable from "./SupplyTable";
import { FilterSelect } from "@/components/shared/FilterSelect";
import { FilterRow, StatusTabs } from "@/components/shared/StatusTabs";

interface SupplyTabProps {
  supplies: SupplyItem[];
  categories?: { categoryId: number; categoryName: string }[];
  searchQuery: string;
  onSearchChange: (q: string) => void;
  categoryFilter: string;
  onCategoryFilterChange: (cat: string) => void;
  statusFilter: string;
  onStatusFilterChange: (status: string) => void;
  currentPage: number;
  onPageChange: (page: number) => void;
  isAuthorizedForReports: boolean;
  canConfigure?: boolean;
  onAddNew: () => void;
  onImport?: () => void;
  onEdit: (item: SupplyItem) => void;
  onView?: (item: SupplyItem) => void;
}

export default function SupplyTab({
  supplies,
  categories = [],
  searchQuery,
  onSearchChange,
  categoryFilter,
  onCategoryFilterChange,
  statusFilter,
  onStatusFilterChange,
  currentPage,
  onPageChange,
  isAuthorizedForReports,
  canConfigure = true,
  onAddNew,
  onImport,
  onEdit,
  onView,
}: SupplyTabProps) {
  const router = useRouter();
  const isAdmin = useIsAdmin();
  const [refreshing, setRefreshing] = React.useState(false);

  const handleRefresh = () => {
    setRefreshing(true);
    router.refresh();
    setTimeout(() => setRefreshing(false), 600);
  };

  const statusCounts = {
    all: supplies.length,
    active: supplies.filter((item) => item.isActive !== false).length,
    inactive: supplies.filter((item) => item.isActive === false).length,
  };

  const filteredSupplies = supplies.filter((item) => {
    const q = searchQuery.toLowerCase().trim();
    const matchesSearch =
      !q ||
      item.itemName.toLowerCase().includes(q) ||
      (item.itemCode ? item.itemCode.toLowerCase().includes(q) : false) ||
      item.itemId.toString().includes(q);
    const matchesCategory = categoryFilter === "All" || item.categoryName === categoryFilter;
    const matchesStatus =
      statusFilter === "All" ||
      (statusFilter === "Active" && item.isActive !== false) ||
      (statusFilter === "Inactive" && item.isActive === false);
    return matchesSearch && matchesCategory && matchesStatus;
  });

  const pageSize = 10;
  const totalCount = filteredSupplies.length;
  const totalPages = Math.ceil(totalCount / pageSize) || 1;
  const paginatedSupplies = filteredSupplies.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  return (
    <div className="space-y-5 animate-page-in">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="type-page-title text-ink">Supply List</h2>
          <p className="mt-1 type-body text-ink-muted">Raw materials, ingredients, and tools inventory</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={refreshing}
            className="flex items-center justify-center gap-1.5 rounded-control bg-surface border border-border px-3.5 py-2 type-label-button text-ink hover:bg-subtle transition-colors h-9 shadow-none"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} /> Refresh
          </Button>
          {isAdmin && (
            <Button
              variant="outline"
              size="sm"
              asChild
              className="flex items-center justify-center gap-1.5 rounded-control bg-surface border border-border px-3.5 py-2 type-label-button text-ink hover:bg-subtle transition-colors h-9 shadow-none cursor-pointer"
            >
              <Link href="/resources-suppliers/logs">
                <FileText className="w-4 h-4" /> Transaction History
              </Link>
            </Button>
          )}
          {canConfigure && onImport && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onImport}
              className="flex items-center justify-center rounded-control bg-surface border border-border px-3.5 py-2 type-label-button text-ink hover:bg-subtle transition-colors h-9 shadow-none cursor-pointer"
            >
              Import Spreadsheet
            </Button>
          )}
          {canConfigure && (
            <Button
              type="button"
              onClick={onAddNew}
              className="flex items-center justify-center gap-1.5 rounded-control bg-primary px-3.5 py-2 type-label-button text-on-brand hover:bg-primary-hover transition-colors h-9 shadow-none"
            >
              <Plus className="w-4 h-4" /> Add New Supply
            </Button>
          )}
        </div>
      </div>

      <StatusTabs
        label="Status"
        active={statusFilter}
        onSelect={(status) => {
          onStatusFilterChange(status as "All" | "Active" | "Inactive");
          onPageChange(1);
        }}
        tabs={[
          { key: "All", label: "All", count: statusCounts.all || 0 },
          { key: "Active", label: "Active", count: statusCounts.active || 0 },
          { key: "Inactive", label: "Inactive", count: statusCounts.inactive || 0 },
        ]}
      >
        <FilterRow>
          <SearchInput
            placeholder="Search supply name or code..."
            value={searchQuery}
            onChange={(e) => {
              onSearchChange(e.target.value);
              onPageChange(1);
            }}
          />
          <FilterSelect
            label="Category"
            prefix="Category:"
            value={categoryFilter}
            onChange={(val) => {
              onCategoryFilterChange(val);
              onPageChange(1);
            }}
            options={[
              { value: "All", label: "All categories" },
              ...categories.map((c) => ({
                value: c.categoryName,
                label: c.categoryName === "Tools and Supplies" ? "Tools & Supplies" : c.categoryName,
              })),
            ]}
          />
        </FilterRow>
      </StatusTabs>

      <div className="rounded-card border border-border bg-surface p-5">
        <SupplyTable
          items={paginatedSupplies}
          currentPage={currentPage}
          pageSize={pageSize}
          canConfigure={canConfigure}
          onEdit={onEdit}
          onView={onView}
        />

        <Pagination
          currentPage={currentPage}
          totalPages={totalPages}
          totalCount={totalCount}
          onPageChange={onPageChange}
          embedded
        />
      </div>
    </div>
  );
}
