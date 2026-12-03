"use client";

import React from "react";
import { Input } from "@/components/ui/input";
import { getMaxFutureDateString } from "@/lib/date-limits";
import { SearchInput } from "@/components/shared/SearchInput";
import { FilterSelect } from "@/components/shared/FilterSelect";
import { FilterRow, StatusTabs } from "@/components/shared/StatusTabs";
import { Button } from "@/components/ui/button";
import { Calendar, RotateCcw, Download } from "lucide-react";

interface AuditLogsFilterBarProps {
  filterMode: "all" | "specific" | "range";
  setFilterMode: (mode: "all" | "specific" | "range") => void;
  specificDate: string;
  setSpecificDate: (d: string) => void;
  startDate: string;
  setStartDate: (d: string) => void;
  endDate: string;
  setEndDate: (d: string) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  entityOptions?: string[];
  entityFilter?: string;
  setEntityFilter?: (entity: string) => void;
  onResetFilters: () => void;
  onDownloadPdf: () => void;
  downloadingPdf?: boolean;
}

export default function AuditLogsFilterBar({
  filterMode,
  setFilterMode,
  specificDate,
  setSpecificDate,
  startDate,
  setStartDate,
  endDate,
  setEndDate,
  searchQuery,
  setSearchQuery,
  entityOptions,
  entityFilter,
  setEntityFilter,
  onResetFilters: _onResetFilters,
  onDownloadPdf,
  downloadingPdf = false,
}: AuditLogsFilterBarProps) {
  const hasEntityTabs = Boolean(entityOptions && entityOptions.length > 1 && setEntityFilter);

  return (
    <StatusTabs
      label="Record type"
      active={entityFilter}
      onSelect={(opt) => setEntityFilter?.(opt)}
      tabs={hasEntityTabs ? entityOptions!.map((opt) => ({ key: opt, label: opt })) : []}
    >
      <div className="space-y-3">
        <FilterRow>
          <SearchInput
            placeholder="Search by ID, activity, items, staff..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          <FilterSelect
            label="Date filter"
            value={filterMode}
            onChange={(mode) => setFilterMode(mode as "all" | "specific" | "range")}
            options={[
              { value: "all", label: "All history" },
              { value: "specific", label: "Specific date" },
              { value: "range", label: "Date range" },
            ]}
          />
          <Button
            type="button"
            onClick={onDownloadPdf}
            disabled={downloadingPdf}
            className="ml-auto flex items-center justify-center gap-2 rounded-control bg-primary px-3.5 h-9 type-label-button-sm text-primary-foreground hover:bg-primary-hover transition-colors whitespace-nowrap cursor-pointer shrink-0"
          >
            <Download size={14} />
            {downloadingPdf ? "Generating PDF..." : "Download Report (PDF)"}
          </Button>
        </FilterRow>

        {filterMode === "specific" && (
          <FilterRow>
            <div className="flex h-9 items-center gap-2 rounded-control border border-border bg-surface px-3 type-body text-ink">
              <Calendar size={14} className="text-ink-muted shrink-0" />
              <span className="text-ink-muted shrink-0">Date:</span>
              <Input
                type="date"
                max={getMaxFutureDateString()}
                value={specificDate}
                onChange={(e) => setSpecificDate(e.target.value)}
                className="h-7 w-36 border-0 p-0 type-body bg-transparent shadow-none focus-visible:ring-0 focus:outline-none"
              />
            </div>
            {specificDate && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setSpecificDate("")}
                className="flex items-center gap-1 type-caption text-ink-muted hover:text-ink h-8 px-2 cursor-pointer"
              >
                <RotateCcw size={12} /> Clear date
              </Button>
            )}
          </FilterRow>
        )}

        {filterMode === "range" && (
          <FilterRow>
            <div className="flex h-9 items-center gap-2 rounded-control border border-border bg-surface px-3 type-body text-ink">
              <Calendar size={14} className="text-ink-muted shrink-0" />
              <span className="text-ink-muted shrink-0">From:</span>
              <Input
                type="date"
                max={getMaxFutureDateString()}
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="h-7 w-36 border-0 p-0 type-body bg-transparent shadow-none focus-visible:ring-0 focus:outline-none"
              />
            </div>
            <div className="flex h-9 items-center gap-2 rounded-control border border-border bg-surface px-3 type-body text-ink">
              <Calendar size={14} className="text-ink-muted shrink-0" />
              <span className="text-ink-muted shrink-0">To:</span>
              <Input
                type="date"
                max={getMaxFutureDateString()}
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="h-7 w-36 border-0 p-0 type-body bg-transparent shadow-none focus-visible:ring-0 focus:outline-none"
              />
            </div>
            {(startDate || endDate) && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setStartDate("");
                  setEndDate("");
                }}
                className="flex items-center gap-1 type-caption text-ink-muted hover:text-ink h-8 px-2 cursor-pointer"
              >
                <RotateCcw size={12} /> Clear range
              </Button>
            )}
          </FilterRow>
        )}
      </div>
    </StatusTabs>
  );
}
