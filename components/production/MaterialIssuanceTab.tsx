"use client";
import { ProductionSkeleton } from "./ProductionSkeleton";
import { listIssuances as productionListIssuances } from "@/app/actions/production/issuances";
import { actionResponse } from "@/lib/resources/action-response";

import React, { useState, useCallback, useMemo } from "react";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Eye, QrCode, MoreHorizontal } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SearchInput } from "@/components/shared/SearchInput";
import Pagination from "@/components/Pagination";
import { toast } from "sonner";
import { MaterialIssuanceDTO } from "./types";
import MaterialIssuanceModal from "./MaterialIssuanceModal";

interface MaterialIssuanceTabProps {
  initialRows: MaterialIssuanceDTO[];
  initialIssuanceId?: number | null;
}

type StatusTab = "All" | "Pending" | "Issued";

function formatShortDate(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function getLotProgressLabel(iss: MaterialIssuanceDTO) {
  const reservations = iss.reservations ?? [];
  if (reservations.length === 0) return "—";
  if (iss.status === "Issued") {
    return `${reservations.length} / ${reservations.length} lots`;
  }
  const verifiedLotIds = new Set(
    (iss.scans ?? []).filter((s) => s.isVerified).map((s) => s.lotId)
  );
  const verifiedCount = reservations.filter((r) => verifiedLotIds.has(r.lotId)).length;
  return `${verifiedCount} / ${reservations.length} lots`;
}

export default function MaterialIssuanceTab({ initialRows, initialIssuanceId }: MaterialIssuanceTabProps) {
  const [issuances, setIssuances] = useState<MaterialIssuanceDTO[]>(initialRows);
  const [loading, setLoading] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<StatusTab>("All");
  const [productFilter, setProductFilter] = useState<string>("All");
  const [currentPage, setCurrentPage] = useState<number>(1);

  // Modal state
  const [selectedIssuanceId, setSelectedIssuanceId] = useState<number | null>(initialIssuanceId ?? null);
  const [isModalOpen, setIsModalOpen] = useState<boolean>(Boolean(initialIssuanceId));

  const fetchIssuances = useCallback(async () => {
    setLoading(true);
    try {
      const res = await actionResponse(productionListIssuances());
      if (res.data?.success && Array.isArray(res.data.data)) {
        setIssuances(res.data.data);
      }
    } catch (err: unknown) {
      console.error(err);
      toast.error("Failed to load material issuances.");
    } finally {
      setLoading(false);
    }
  }, []);

  const handleOpenScanner = (issuanceId: number) => {
    setSelectedIssuanceId(issuanceId);
    setIsModalOpen(true);
  };

  // Derived unique product names for dropdown filter
  const uniqueProducts = useMemo(() => {
    return Array.from(new Set(issuances.map((r) => r.productName).filter(Boolean))).sort();
  }, [issuances]);

  // Counts for the two statuses (Pending covers unissued records; Issued covers released records)
  const pendingCount = issuances.filter((r) => r.status !== "Issued").length;
  const issuedCount = issuances.filter((r) => r.status === "Issued").length;
  const tabs: Array<{ key: StatusTab; label: string; count: number }> = [
    { key: "All", label: "All", count: issuances.length },
    { key: "Pending", label: "Pending", count: pendingCount },
    { key: "Issued", label: "Issued", count: issuedCount },
  ];

  // Pagination & filtering
  const pageSize = 10;
  const q = searchQuery.trim().toLowerCase();
  const filteredIssuances = issuances.filter((r) => {
    const matchesStatus =
      statusFilter === "All" ||
      (statusFilter === "Issued" ? r.status === "Issued" : r.status !== "Issued");
    const matchesProduct = productFilter === "All" || r.productName === productFilter;
    const matchesQuery =
      !q ||
      `${r.issuanceNumber} ${r.reqNumber} ${r.productName} ${r.recipeName ?? ""}`
        .toLowerCase()
        .includes(q);
    return matchesStatus && matchesProduct && matchesQuery;
  });

  const totalCount = filteredIssuances.length;
  const totalPages = Math.ceil(totalCount / pageSize) || 1;
  const paginatedIssuances = filteredIssuances.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  );

  return (
    <div className="space-y-5 animate-page-in">
      {/* Section Header */}
      <div>
        <h2 className="type-page-title text-ink">Material Issuances</h2>
        <p className="mt-1 type-body text-ink-muted">
          Verify allocated lot codes by QR scan and release raw materials to the production floor.
        </p>
      </div>

      {/* Status Filter Tabs */}
      <div className="overflow-x-auto">
        <div
          className="flex items-center gap-1 min-w-max"
          role="tablist"
          aria-label="Filter issuances by status"
        >
          {tabs.map((tab) => {
            const isActive = statusFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => {
                  setStatusFilter(tab.key);
                  setCurrentPage(1);
                }}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-control type-label-tab transition-colors cursor-pointer whitespace-nowrap ${
                  isActive
                    ? "bg-status-purple-bg text-primary"
                    : "text-ink-muted hover:text-ink hover:bg-subtle"
                }`}
              >
                <span>{tab.label}</span>
                <span className="tabular-nums">{tab.count}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Standalone Filters & Search Row */}
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={productFilter}
          onValueChange={(val) => {
            setProductFilter(val);
            setCurrentPage(1);
          }}
        >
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
          placeholder="Search issuance, request, or product..."
          value={searchQuery}
          onChange={(e) => {
            setSearchQuery(e.target.value);
            setCurrentPage(1);
          }}
        />
      </div>

      {/* Figma Table Card */}
      <div className="rounded-card border border-border bg-surface p-5 space-y-4">
        <div className="overflow-x-auto custom-scrollbar">
          <table className="w-full min-w-[780px] border-collapse">
            <thead>
              <tr className="border-b border-divider">
                <th className="sticky left-0 z-20 bg-surface pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap min-w-[148px]">
                  Issuance ID
                </th>
                <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">
                  Request
                </th>
                <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">
                  Product
                </th>
                <th className="pb-2.5 pt-1 pr-6 type-table-header text-ink-muted text-right whitespace-nowrap">
                  Target output
                </th>
                <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">
                  Lots
                </th>
                <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">
                  Issued date
                </th>
                <th className="pb-2.5 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">
                  Status
                </th>
                <th className="w-14 pb-2.5 pt-1 pl-4 type-table-header text-ink-muted text-right whitespace-nowrap">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-divider">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center type-body text-ink-muted">
                    <ProductionSkeleton />
                  </td>
                </tr>
              ) : paginatedIssuances.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center type-body text-ink-muted">
                    No material issuances found. Once a production request is approved, initialize issuance to scan supplies.
                  </td>
                </tr>
              ) : (
                paginatedIssuances.map((iss) => {
                  const isDone = iss.status === "Issued";
                  const displayStatus = isDone ? "Issued" : "Pending";

                  return (
                    <tr
                      key={iss.issuanceId}
                      onClick={() => handleOpenScanner(iss.issuanceId)}
                      className="group hover:bg-page transition-colors cursor-pointer"
                    >
                      <td className="sticky left-0 z-10 bg-surface group-hover:bg-page transition-colors py-3 pr-4 type-body font-medium text-primary whitespace-nowrap tabular-nums min-w-[148px]">
                        {iss.issuanceNumber}
                      </td>

                      <td className="py-3 pr-4 type-body text-ink whitespace-nowrap tabular-nums">
                        {iss.reqNumber}
                      </td>

                      <td className="py-3 pr-4">
                        <div className="type-body font-medium text-ink leading-5 whitespace-nowrap">
                          {iss.productName}
                        </div>
                        {iss.recipeName && (
                          <div className="type-caption text-ink-muted whitespace-nowrap mt-0.5">
                            {iss.recipeName}
                          </div>
                        )}
                      </td>

                      <td className="py-3 pr-6 type-body font-medium text-ink text-right whitespace-nowrap tabular-nums">
                        {iss.requestQuantity}
                      </td>

                      <td className="py-3 pr-4 type-body-secondary text-ink-muted whitespace-nowrap tabular-nums">
                        {getLotProgressLabel(iss)}
                      </td>

                      <td className={`py-3 pr-4 type-body whitespace-nowrap ${iss.issuedAt ? "text-ink" : "text-ink-muted"}`}>
                        {formatShortDate(iss.issuedAt)}
                      </td>

                      <td className="py-3 pr-4 whitespace-nowrap">
                        <StatusBadge status={displayStatus} />
                      </td>

                      {/* Actions (Three Dots Menu) */}
                      <td className="w-14 py-3 pl-4 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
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
                            {!isDone && (
                              <DropdownMenuItem
                                onClick={() => handleOpenScanner(iss.issuanceId)}
                                className="cursor-pointer type-body-secondary font-medium"
                              >
                                <QrCode size={14} className="shrink-0" />
                                <span>Scan Materials</span>
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuItem
                              onClick={() => handleOpenScanner(iss.issuanceId)}
                              className="cursor-pointer type-body-secondary"
                            >
                              <Eye size={14} className="shrink-0" />
                              <span>View Details</span>
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Subtle Figma Helper Strip */}
        <div className="rounded-control bg-subtle/70 px-3.5 py-2.5 type-caption text-ink-muted">
          Click any issuance row to open its lot verification dialog. Once all reserved ingredient lots are verified, materials can be released to Production Tracking.
        </div>

        <Pagination
          currentPage={currentPage}
          totalPages={totalPages}
          totalCount={totalCount}
          onPageChange={setCurrentPage}
          embedded
        />
      </div>

      {/* Material Issuance Modal */}
      <MaterialIssuanceModal
        open={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setSelectedIssuanceId(null);
        }}
        issuanceId={selectedIssuanceId}
        initialIssuance={issuances.find((i) => i.issuanceId === selectedIssuanceId) ?? null}
        onSuccess={fetchIssuances}
      />
    </div>
  );
}
