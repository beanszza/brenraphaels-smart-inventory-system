"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Plus, RefreshCw, FileText } from "lucide-react";
import { useIsAdmin } from "@/context/StaffContext";
import { SearchInput } from "@/components/shared/SearchInput";
import Pagination from "@/components/Pagination";
import { CategoryItem } from "./types";
import CategoryTable from "./CategoryTable";
import { FilterRow, StatusTabs } from "@/components/shared/StatusTabs";

interface CategoryTabProps {
  categories: CategoryItem[];
  searchQuery: string;
  onSearchChange: (q: string) => void;
  statusFilter: string;
  onStatusFilterChange: (status: string) => void;
  currentPage: number;
  onPageChange: (page: number) => void;
  canConfigure?: boolean;
  onAddNew: () => void;
  onEdit: (item: CategoryItem) => void;
  onDelete?: (item: CategoryItem) => void;
}

export default function CategoryTab({
  categories,
  searchQuery,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  currentPage,
  onPageChange,
  canConfigure = true,
  onAddNew,
  onEdit,
  onDelete,
}: CategoryTabProps) {
  const router = useRouter();
  const isAdmin = useIsAdmin();
  const [refreshing, setRefreshing] = React.useState(false);

  const handleRefresh = () => {
    setRefreshing(true);
    router.refresh();
    setTimeout(() => setRefreshing(false), 600);
  };

  const statusCounts = {
    all: categories.length,
    active: categories.filter((c) => c.isActive !== false).length,
    inactive: categories.filter((c) => c.isActive === false).length,
  };

  const filteredCategories = categories.filter((item) => {
    const q = searchQuery.toLowerCase().trim();
    const matchesSearch =
      !q ||
      item.categoryName.toLowerCase().includes(q) ||
      item.categoryId.toString().includes(q) ||
      (item.description && item.description.toLowerCase().includes(q));
    const matchesStatus =
      statusFilter === "All" ||
      (statusFilter === "Active" && item.isActive !== false) ||
      (statusFilter === "Inactive" && item.isActive === false);
    return matchesSearch && matchesStatus;
  });

  const pageSize = 10;
  const totalCount = filteredCategories.length;
  const totalPages = Math.ceil(totalCount / pageSize) || 1;
  const paginatedCategories = filteredCategories.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  );

  return (
    <div className="space-y-5 animate-page-in">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="type-page-title text-ink">Supply Categories</h2>
          <p className="mt-1 type-body text-ink-muted">
            Manage classification categories for supplies and inventory tracking
          </p>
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
          {canConfigure && (
            <Button
              type="button"
              onClick={onAddNew}
              className="flex items-center justify-center gap-1.5 rounded-control bg-primary px-3.5 py-2 type-label-button text-on-brand hover:bg-primary-hover transition-colors h-9 shadow-none"
            >
              <Plus className="w-4 h-4" /> Add New Category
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
            placeholder="Search category or description..."
            value={searchQuery}
            onChange={(e) => {
              onSearchChange(e.target.value);
              onPageChange(1);
            }}
          />
        </FilterRow>
      </StatusTabs>

      <div className="rounded-card border border-border bg-surface p-5">
        <CategoryTable
          items={paginatedCategories}
          currentPage={currentPage}
          pageSize={pageSize}
          canConfigure={canConfigure}
          onEdit={onEdit}
          onDelete={onDelete}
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
