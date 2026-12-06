"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTrackedTransition } from "@/hooks/use-loading-bar";
import {
  Calendar,
  ChevronDown,
  Download,
  FileSpreadsheet,
  FileText,
  RefreshCw,
} from "lucide-react";
import type { DashboardAnalytics } from "@/lib/dashboard/types";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  downloadDashboardExcel,
  downloadDashboardPdf,
} from "./exportDashboardReport";

const TIME_ZONE = "Asia/Manila";

function toManilaIsoDate(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

function parseIsoParts(iso: string): { y: number; m: number; d: number } {
  const [y, m, d] = iso.split("-").map(Number);
  return { y, m, d };
}

function toUtcIsoDate(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatCompactRange(from: string, to: string): string {
  const f = new Date(`${from}T00:00:00.000Z`);
  const t = new Date(`${to}T00:00:00.000Z`);
  if (Number.isNaN(f.getTime()) || Number.isNaN(t.getTime())) return `${from} – ${to}`;
  const sameYear = f.getUTCFullYear() === t.getUTCFullYear();
  const startFmt = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
    timeZone: "UTC",
  }).format(f);
  const endFmt = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(t);
  return from === to ? endFmt : `${startFmt} – ${endFmt}`;
}

type PresetOption = {
  id: string;
  label: string;
  quick?: boolean;
  resolve: (todayIso: string) => { from: string; to: string };
};

const PRESETS: PresetOption[] = [
  {
    id: "today",
    label: "Today",
    resolve: (todayIso) => ({ from: todayIso, to: todayIso }),
  },
  {
    id: "7d",
    label: "Last 7 days",
    quick: true,
    resolve: (todayIso) => {
      const { y, m, d } = parseIsoParts(todayIso);
      const start = new Date(Date.UTC(y, m - 1, d - 6));
      return { from: toUtcIsoDate(start), to: todayIso };
    },
  },
  {
    id: "this-month",
    label: "This month",
    quick: true,
    resolve: (todayIso) => {
      const { y, m } = parseIsoParts(todayIso);
      const start = new Date(Date.UTC(y, m - 1, 1));
      return { from: toUtcIsoDate(start), to: todayIso };
    },
  },
  {
    id: "last-month",
    label: "Last month",
    resolve: (todayIso) => {
      const { y, m } = parseIsoParts(todayIso);
      const start = new Date(Date.UTC(y, m - 2, 1));
      const end = new Date(Date.UTC(y, m - 1, 0));
      return { from: toUtcIsoDate(start), to: toUtcIsoDate(end) };
    },
  },
  {
    id: "90d",
    label: "Last 90 days",
    resolve: (todayIso) => {
      const { y, m, d } = parseIsoParts(todayIso);
      const start = new Date(Date.UTC(y, m - 1, d - 89));
      return { from: toUtcIsoDate(start), to: todayIso };
    },
  },
  {
    id: "6m",
    label: "Last 6 months",
    quick: true,
    resolve: (todayIso) => {
      const { y, m } = parseIsoParts(todayIso);
      const start = new Date(Date.UTC(y, m - 6, 1));
      return { from: toUtcIsoDate(start), to: todayIso };
    },
  },
];

const QUICK_PRESETS = PRESETS.filter((p) => p.quick);

export function DashboardToolbar({ analytics }: { analytics: DashboardAnalytics }) {
  const router = useRouter();
  const [isPending, startTransition] = useTrackedTransition();
  const activeRange = analytics.dateRange ?? null;
  const isLive = !activeRange;

  const anchorDate = new Date(analytics.generatedAt);
  const todayIso = Number.isNaN(anchorDate.getTime())
    ? toManilaIsoDate(new Date())
    : toManilaIsoDate(anchorDate);

  const [calendarOpen, setCalendarOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [fromInput, setFromInput] = useState(activeRange?.from ?? todayIso);
  const [toInput, setToInput] = useState(activeRange?.to ?? todayIso);
  const [rangeError, setRangeError] = useState<string | null>(null);

  useEffect(() => {
    setFromInput(activeRange?.from ?? todayIso);
    setToInput(activeRange?.to ?? todayIso);
  }, [activeRange?.from, activeRange?.to, todayIso]);

  const isCustomOrExtended =
    !isLive && !QUICK_PRESETS.some((p) => p.label === activeRange?.label);

  const customLabel = isCustomOrExtended
    ? activeRange?.label
      ? `${activeRange.label}`
      : formatCompactRange(activeRange!.from, activeRange!.to)
    : "Custom";

  const navigateToRange = (from: string, to: string, preset?: string) => {
    const params = new URLSearchParams();
    params.set("from", from);
    params.set("to", to);
    if (preset) params.set("preset", preset);
    setCalendarOpen(false);
    startTransition(() => {
      router.push(`/?${params.toString()}`);
      router.refresh();
    });
  };

  const handleSelectLive = () => {
    setRangeError(null);
    setCalendarOpen(false);
    startTransition(() => {
      router.push("/");
      router.refresh();
    });
  };

  const handleRefresh = () => {
    startTransition(() => {
      router.refresh();
    });
  };

  const handleSelectPreset = (preset: PresetOption) => {
    setRangeError(null);
    const { from, to } = preset.resolve(todayIso);
    navigateToRange(from, to, preset.label);
  };

  const handleApplyCustom = () => {
    if (!fromInput || !toInput) {
      setRangeError("Select both start and end dates.");
      return;
    }
    if (fromInput > toInput) {
      setRangeError("Start date must be on or before end date.");
      return;
    }
    setRangeError(null);
    navigateToRange(fromInput, toInput);
  };

  const handleExportExcel = () => {
    setExportOpen(false);
    downloadDashboardExcel(analytics);
  };

  const handleExportPdf = async () => {
    setExportOpen(false);
    await downloadDashboardPdf(analytics);
  };

  return (
    <div className="flex flex-wrap items-center gap-2 shrink-0">
      <nav aria-label="Period" className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={handleSelectLive}
          aria-current={isLive ? "true" : undefined}
          className={`h-9 px-3 rounded-control border type-label-button-sm transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
            isLive
              ? "border-primary bg-violet-gradient text-on-brand"
              : "border-input bg-surface text-ink hover:bg-tint-soft"
          }`}
        >
          <span
            className={`size-1.5 rounded-pill shrink-0 ${
              isLive ? "bg-on-brand" : "bg-success"
            }`}
            aria-hidden="true"
          />
          <span>Live</span>
        </button>

        {QUICK_PRESETS.map((preset) => {
          const active = !isLive && activeRange?.label === preset.label;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => handleSelectPreset(preset)}
              aria-current={active ? "true" : undefined}
              className={`h-9 px-3 rounded-control border type-label-button-sm transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? "border-primary bg-violet-gradient text-on-brand"
                  : "border-input bg-surface text-ink hover:bg-tint-soft"
              }`}
            >
              {preset.label}
            </button>
          );
        })}

        <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              className={`h-9 px-3 rounded-control border type-label-button-sm transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                isCustomOrExtended
                  ? "border-primary bg-violet-gradient text-on-brand"
                  : "border-input bg-surface text-ink hover:bg-tint-soft"
              }`}
            >
              <Calendar
                className={`size-3.5 shrink-0 ${
                  isCustomOrExtended ? "text-on-brand" : "text-ink-muted"
                }`}
              />
              <span>{customLabel}</span>
              <ChevronDown
                className={`size-3.5 shrink-0 ${
                  isCustomOrExtended ? "text-on-brand" : "text-ink-muted"
                }`}
              />
            </button>
          </PopoverTrigger>

          <PopoverContent align="end" className="w-80 p-3.5 space-y-3 border-border">
            <div className="flex items-center justify-between gap-2">
              <span className="type-caption font-semibold text-ink">
                More Ranges
              </span>
              {activeRange && (
                <span className="type-caption text-ink-muted">
                  {formatCompactRange(activeRange.from, activeRange.to)}
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {PRESETS.map((preset) => {
                const active = !isLive && activeRange?.label === preset.label;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectPreset(preset)}
                    className={`h-8 px-2.5 rounded-control type-caption font-medium text-left transition-colors cursor-pointer ${
                      active
                        ? "bg-violet-gradient text-on-brand border border-primary"
                        : "bg-surface text-ink-secondary border border-input hover:bg-tint-soft hover:text-ink"
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <div className="pt-2.5 border-t border-divider space-y-2.5">
              <p className="type-caption font-medium text-ink-muted">
                Custom date range
              </p>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="block type-caption text-ink-muted">From</span>
                  <input
                    type="date"
                    value={fromInput}
                    onChange={(e) => {
                      setFromInput(e.target.value);
                      setRangeError(null);
                    }}
                    className="h-8 w-full rounded-control border border-input bg-surface px-2 type-caption text-ink focus:outline-none focus:ring-2 focus:ring-focus"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block type-caption text-ink-muted">To</span>
                  <input
                    type="date"
                    value={toInput}
                    onChange={(e) => {
                      setToInput(e.target.value);
                      setRangeError(null);
                    }}
                    className="h-8 w-full rounded-control border border-input bg-surface px-2 type-caption text-ink focus:outline-none focus:ring-2 focus:ring-focus"
                  />
                </label>
              </div>

              {rangeError && (
                <p className="type-caption text-destructive">{rangeError}</p>
              )}

              <button
                type="button"
                onClick={handleApplyCustom}
                className="h-8 w-full rounded-control bg-violet-gradient text-on-brand type-label-button-sm hover:opacity-95 transition-opacity cursor-pointer"
              >
                Apply Range
              </button>
            </div>
          </PopoverContent>
        </Popover>
      </nav>

      <button
        type="button"
        onClick={handleRefresh}
        disabled={isPending}
        title="Refresh live data"
        aria-label="Refresh live data"
        className="h-9 w-9 rounded-control border border-input bg-surface text-ink-secondary hover:bg-tint-soft hover:text-primary transition-colors inline-flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-60"
      >
        <RefreshCw className={`size-3.5 ${isPending ? "animate-spin" : ""}`} />
      </button>

      <Popover open={exportOpen} onOpenChange={setExportOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="h-9 px-3 rounded-control border border-input bg-surface text-ink type-label-button-sm hover:bg-tint-soft transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Download className="size-3.5 text-primary shrink-0" />
            <span>Export</span>
            <ChevronDown className="size-3.5 text-ink-muted shrink-0" />
          </button>
        </PopoverTrigger>

        <PopoverContent align="end" className="w-52 p-1.5 space-y-1 border-border">
          <button
            type="button"
            onClick={handleExportExcel}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-control type-body-secondary text-ink hover:bg-tint-soft transition-colors text-left cursor-pointer"
          >
            <FileSpreadsheet className="size-4 text-primary shrink-0" />
            <span>Excel Report (.xls)</span>
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-control type-body-secondary text-ink hover:bg-tint-soft transition-colors text-left cursor-pointer"
          >
            <FileText className="size-4 text-primary shrink-0" />
            <span>PDF Report (.pdf)</span>
          </button>
        </PopoverContent>
      </Popover>
    </div>
  );
}
