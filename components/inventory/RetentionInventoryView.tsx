"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import {
  ChevronDown,
  ChevronRight,
  ArrowLeft,
  RefreshCw,
  FlaskConical,
  AlertTriangle,
  Package,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/PageHeader";
import { SearchInput } from "@/components/shared/SearchInput";
import { FilterSelect } from "@/components/shared/FilterSelect";
import { FilterRow } from "@/components/shared/StatusTabs";
import { StatusBadge } from "@/components/shared/StatusBadge";
import Pagination from "@/components/Pagination";
import { listRetentionInventory } from "@/app/actions/inventory/retention";
import type {
  RetentionInventoryResponse,
  RetentionLotDto,
} from "@/lib/inventory/retention";

interface RetentionInventoryViewProps {
  initialData?: RetentionInventoryResponse | null;
  onBack: () => void;
}

function formatDate(dateStr: string | null | undefined): string {
  if (!dateStr) return "—";
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-PH", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function renderExpiry(lot: RetentionLotDto) {
  if (!lot.expiryDate) {
    return <span className="text-ink-muted">No Expiry</span>;
  }
  const formatted = formatDate(lot.expiryDate);
  if (lot.isExpired) {
    return (
      <span className="font-semibold text-destructive">
        {formatted} <span className="type-caption text-destructive">(Expired)</span>
      </span>
    );
  }
  if (lot.isExpiringSoon && lot.daysToExpiry !== null) {
    return (
      <span className="font-medium text-ink">
        {formatted}{" "}
        <span className="type-caption text-ink-muted">({lot.daysToExpiry}d left)</span>
      </span>
    );
  }
  return <span className="text-ink">{formatted}</span>;
}

export default function RetentionInventoryView({
  initialData = null,
  onBack,
}: RetentionInventoryViewProps) {
  const [data, setData] = useState<RetentionInventoryResponse | null>(initialData);
  const [loading, setLoading] = useState<boolean>(!initialData);
  const [error, setError] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [productFilter, setProductFilter] = useState<string>("All");
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});
  const [page, setPage] = useState<number>(1);
  const pageSize = 10;

  const loadRetention = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await listRetentionInventory();
      if (!res.success) {
        setError(res.message || "Failed to load retention inventory.");
        return;
      }
      setData(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load retention inventory.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!initialData) {
      void loadRetention();
    }
  }, [initialData, loadRetention]);

  const products = useMemo(() => data?.products ?? [], [data]);

  const availableProductNames = useMemo(() => {
    const names = new Set<string>();
    products.forEach((p) => {
      if (p.itemName) names.add(p.itemName.trim());
    });
    return Array.from(names).sort();
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (productFilter !== "All" && p.itemName.toLowerCase() !== productFilter.toLowerCase()) {
        return false;
      }
      if (!q) return true;
      if (p.itemName.toLowerCase().includes(q)) return true;
      if (p.variantName.toLowerCase().includes(q)) return true;
      if (p.itemCode.toLowerCase().includes(q)) return true;
      return p.lots.some(
        (l) =>
          l.lotCode.toLowerCase().includes(q) ||
          l.batchNumber.toLowerCase().includes(q)
      );
    });
  }, [products, productFilter, searchQuery]);

  const totalCount = filteredProducts.length;
  const totalPages = Math.ceil(totalCount / pageSize) || 1;
  const paginatedProducts = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredProducts.slice(start, start + pageSize);
  }, [filteredProducts, page]);

  const toggleRow = (key: string) => {
    setExpandedKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const summary = data?.summary ?? {
    totalProducts: 0,
    totalLots: 0,
    totalRetentionUnits: 0,
    expiringSoonLots: 0,
    expiredLots: 0,
  };

  return (
    <div className="page-container px-4 sm:px-8 w-full min-h-full space-y-5 animate-page-in">
      <PageHeader
        title="Retention Inventory"
        description="QA keep-samples stored separately from sellable finished products. Not eligible for stock transfer; remove via Stock Write-Off."
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void loadRetention()}
              disabled={loading}
              className="h-9 rounded-control border border-border bg-surface px-3 type-label-button-sm text-ink hover:bg-subtle shadow-none cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 mr-1.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onBack}
              className="h-9 rounded-control border border-border bg-surface px-3.5 type-label-button-sm text-ink hover:bg-subtle shadow-none cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 mr-1.5" />
              Back to Finished Products
            </Button>
          </>
        }
      />

      {/* 3 KPI Summary Cards (matching InventorySummaryCards) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-card border border-border bg-surface p-5 flex items-start justify-between gap-3">
          <div>
            <p className="type-caption text-ink-muted">Retained Products</p>
            <p className="mt-1.5 text-2xl font-semibold text-ink tabular-nums">
              {summary.totalProducts.toLocaleString()}
            </p>
            <p className="mt-1 type-caption text-ink-muted tabular-nums">
              Across {summary.totalLots.toLocaleString()} {summary.totalLots === 1 ? "lot" : "lots"}
            </p>
          </div>
          <div className="size-9 rounded-control bg-subtle text-primary flex items-center justify-center shrink-0">
            <FlaskConical className="w-4 h-4" />
          </div>
        </div>

        <div className="rounded-card border border-border bg-surface p-5 flex items-start justify-between gap-3">
          <div>
            <p className="type-caption text-ink-muted">Total Retention Units</p>
            <p className="mt-1.5 text-2xl font-semibold text-ink tabular-nums">
              {summary.totalRetentionUnits.toLocaleString()}
            </p>
            <p className="mt-1 type-caption text-ink-muted">
              Excluded from sellable stock &amp; transfers
            </p>
          </div>
          <div className="size-9 rounded-control bg-subtle text-primary flex items-center justify-center shrink-0">
            <Package className="w-4 h-4" />
          </div>
        </div>

        <div className="rounded-card border border-border bg-surface p-5 flex items-start justify-between gap-3">
          <div>
            <p className="type-caption text-ink-muted">Expiring / Expired Lots</p>
            <p className="mt-1.5 text-2xl font-semibold text-ink tabular-nums">
              {(summary.expiringSoonLots + summary.expiredLots).toLocaleString()}
            </p>
            <p className="mt-1 type-caption text-ink-muted tabular-nums">
              {summary.expiredLots > 0 ? (
                <span className="text-destructive font-medium">
                  {summary.expiredLots} expired
                </span>
              ) : (
                "0 expired"
              )}{" "}
              · {summary.expiringSoonLots} expiring within 30d
            </p>
          </div>
          <div className="size-9 rounded-control bg-subtle text-warning flex items-center justify-center shrink-0">
            <AlertTriangle className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* Search & Product Filter */}
      <FilterRow>
        <SearchInput
          aria-label="Search retention inventory"
          placeholder="Search product, variant, or lot no..."
          value={searchQuery}
          onChange={(e) => {
            setSearchQuery(e.target.value);
            setPage(1);
          }}
        />
        {availableProductNames.length > 0 && (
          <FilterSelect
            label="Product"
            prefix="Product:"
            value={productFilter}
            onChange={(val) => {
              setProductFilter(val);
              setPage(1);
            }}
            options={[
              { value: "All", label: "All products" },
              ...availableProductNames.map((p) => ({ value: p, label: p })),
            ]}
          />
        )}
      </FilterRow>

      {/* Padded Table Card (same look as InventoryTable) */}
      <div className="rounded-card border border-border bg-surface p-5 space-y-4">
        {error && (
          <div className="rounded-control border border-destructive/30 bg-destructive/5 px-4 py-3 type-body-secondary text-destructive">
            {error}
          </div>
        )}

        <div className="overflow-x-auto custom-scrollbar">
          <table className="w-full min-w-[760px] border-collapse">
            <thead>
              <tr className="border-b border-divider">
                <th className="w-9 min-w-9 max-w-9 pb-2.5 pt-1 pr-2 text-center"></th>
                <th className="w-12 pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">
                  No.
                </th>
                <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap min-w-[200px]">
                  Item name
                </th>
                <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">
                  Variant
                </th>
                <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">
                  Retention stock
                </th>
                <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">
                  Pending SWO
                </th>
                <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">
                  Lots
                </th>
                <th className="pb-2.5 pt-1 type-table-header text-ink-muted text-left whitespace-nowrap">
                  Status
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-divider">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center type-body text-ink-muted">
                    Loading retention samples...
                  </td>
                </tr>
              ) : paginatedProducts.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center type-body text-ink-muted">
                    No retention samples found. Retention units set during packaging appear here after stock-in.
                  </td>
                </tr>
              ) : (
                paginatedProducts.map((product, idx) => {
                  const isExpanded = !!expandedKeys[product.key];
                  const rowStatus =
                    product.expiredCount > 0
                      ? "Expired"
                      : product.expiringSoonCount > 0
                        ? "Expiring Soon"
                        : "Retained";

                  return (
                    <React.Fragment key={product.key}>
                      <tr
                        onClick={() => toggleRow(product.key)}
                        className="hover:bg-page transition-colors cursor-pointer select-none group"
                      >
                        <td className="w-9 min-w-9 max-w-9 py-3 pr-2 text-center text-ink-muted group-hover:text-ink">
                          <button
                            type="button"
                            aria-label={`Show retention lots for ${product.itemName}`}
                            aria-expanded={isExpanded}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleRow(product.key);
                            }}
                          >
                            {isExpanded ? (
                              <ChevronDown size={14} className="text-ink" />
                            ) : (
                              <ChevronRight size={14} />
                            )}
                          </button>
                        </td>
                        <td className="w-12 py-3 pr-4 type-body text-ink-muted whitespace-nowrap tabular-nums">
                          {(page - 1) * pageSize + idx + 1}
                        </td>
                        <td className="py-3 pr-4 type-body font-medium text-primary min-w-[200px] whitespace-nowrap">
                          {product.itemName}
                        </td>
                        <td className="py-3 pr-4 type-body text-ink whitespace-nowrap">
                          {product.variantName || "Standard"}
                        </td>
                        <td className="py-3 pr-4 type-body font-semibold text-ink tabular-nums whitespace-nowrap">
                          {product.totalRetentionQuantity.toLocaleString()}{" "}
                          <span className="type-caption font-normal text-ink-muted">
                            {product.uomName}
                          </span>
                        </td>
                        <td className="py-3 pr-4 type-body text-ink-muted tabular-nums whitespace-nowrap">
                          {product.totalReservedQuantity > 0
                            ? `${product.totalReservedQuantity.toLocaleString()} ${product.uomName}`
                            : "—"}
                        </td>
                        <td className="py-3 pr-4 type-body text-ink tabular-nums whitespace-nowrap">
                          {product.lotCount} {product.lotCount === 1 ? "lot" : "lots"}
                        </td>
                        <td className="py-3 whitespace-nowrap">
                          <StatusBadge
                            status={
                              rowStatus === "Expired"
                                ? "Expired"
                                : rowStatus === "Expiring Soon"
                                  ? "Warning"
                                  : "Available"
                            }
                          >
                            {rowStatus}
                          </StatusBadge>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-page/60">
                          <td colSpan={8} className="px-6 py-4">
                            <div className="rounded-inner border border-divider bg-surface overflow-x-auto">
                              <table className="w-full min-w-[640px] border-collapse">
                                <thead>
                                  <tr className="border-b border-divider bg-page/50">
                                    <th className="py-2 px-3.5 type-table-header text-ink-muted text-left whitespace-nowrap">
                                      Lot No.
                                    </th>
                                    <th className="py-2 px-3.5 type-table-header text-ink-muted text-left whitespace-nowrap">
                                      Batch No.
                                    </th>
                                    <th className="py-2 px-3.5 type-table-header text-ink-muted text-right whitespace-nowrap">
                                      Retained qty
                                    </th>
                                    <th className="py-2 px-3.5 type-table-header text-ink-muted text-right whitespace-nowrap">
                                      Pending SWO
                                    </th>
                                    <th className="py-2 px-3.5 type-table-header text-ink-muted text-right whitespace-nowrap">
                                      Available
                                    </th>
                                    <th className="py-2 px-3.5 type-table-header text-ink-muted text-left whitespace-nowrap">
                                      Expiry date
                                    </th>
                                    <th className="py-2 px-3.5 type-table-header text-ink-muted text-left whitespace-nowrap">
                                      Status
                                    </th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-divider">
                                  {product.lots.map((lot) => (
                                    <tr key={lot.lotId} className="hover:bg-page/40 transition-colors">
                                      <td className="py-2.5 px-3.5 whitespace-nowrap">
                                        <span className="inline-flex items-center rounded-sm border border-divider bg-page px-2 py-0.5 font-mono type-caption text-ink-strong tabular-nums">
                                          {lot.lotCode}
                                        </span>
                                      </td>
                                      <td className="py-2.5 px-3.5 type-body-secondary text-ink-muted whitespace-nowrap tabular-nums">
                                        {lot.batchNumber || "—"}
                                      </td>
                                      <td className="py-2.5 px-3.5 type-body font-semibold text-ink text-right whitespace-nowrap tabular-nums">
                                        {lot.retentionQuantity.toLocaleString()} {lot.uomName}
                                      </td>
                                      <td className="py-2.5 px-3.5 type-body-secondary text-ink-muted text-right whitespace-nowrap tabular-nums">
                                        {lot.retentionReservedQuantity > 0
                                          ? `${lot.retentionReservedQuantity.toLocaleString()} ${lot.uomName}`
                                          : "—"}
                                      </td>
                                      <td className="py-2.5 px-3.5 type-body font-medium text-ink text-right whitespace-nowrap tabular-nums">
                                        {lot.availableRetentionQuantity.toLocaleString()} {lot.uomName}
                                      </td>
                                      <td className="py-2.5 px-3.5 type-body-secondary whitespace-nowrap tabular-nums">
                                        {renderExpiry(lot)}
                                      </td>
                                      <td className="py-2.5 px-3.5 whitespace-nowrap">
                                        <StatusBadge status={lot.isExpired ? "Expired" : "Available"}>
                                          {lot.isExpired ? "Expired" : "Retained"}
                                        </StatusBadge>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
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

        <p className="type-caption text-ink-muted pt-2 border-t border-divider">
          Note: Retention samples are read-only and excluded from cycle counts, sellable inventory, and stock transfers. To dispose of expired or used samples, submit a Stock Write-Off under the <span className="font-medium text-ink">Retention</span> category.
        </p>
      </div>
    </div>
  );
}
