"use client";

import type { DashboardKpis } from "@/lib/dashboard/types";
import {
  ArrowDown,
  ArrowUp,
  Boxes,
  Factory,
  TriangleAlert,
  Truck,
  type LucideIcon,
} from "lucide-react";

type Tone = "violet" | "amber" | "rose" | "teal" | "blue";

/** Pastel icon chip per KPI: tinted background with a matching foreground. */
const TONE_CHIP: Record<Tone, string> = {
  violet: "bg-status-purple-bg text-status-purple-fg",
  amber: "bg-status-amber-bg text-status-amber-fg",
  rose: "bg-status-red-bg text-status-red-fg",
  teal: "bg-status-teal-bg text-status-teal-fg",
  blue: "bg-status-blue-bg text-status-blue-fg",
};

interface KpiCardProps {
  title: string;
  value: number;
  subtitle: string;
  trend: number | null;
  trendComparisonLabel?: string;
  isAlert?: boolean;
  icon: LucideIcon;
  tone: Tone;
}

function KpiCard({
  title,
  value,
  subtitle,
  trend,
  trendComparisonLabel = "vs last month",
  isAlert,
  icon: Icon,
  tone,
}: KpiCardProps) {
  const isPositive = (trend ?? 0) >= 0;
  const TrendIcon = isPositive ? ArrowUp : ArrowDown;

  return (
    <section className="rounded-card border border-border bg-surface px-5 py-4 flex min-w-0 flex-col items-start justify-between gap-1.5">
      <div className="flex w-full items-center justify-between gap-2">
        <h2 className="type-body-secondary font-medium text-ink-muted">{title}</h2>
        <span
          className={`inline-flex size-7 items-center justify-center rounded-inner shrink-0 ${TONE_CHIP[tone]}`}
          aria-hidden="true"
        >
          <Icon className="size-4" />
        </span>
      </div>

      <p className="type-stat-value text-ink tabular-nums tracking-tight">
        {value.toLocaleString()}
      </p>

      {trend !== null ? (
        <p
          className={`inline-flex items-center gap-1 type-caption font-medium tabular-nums ${
            isPositive ? "text-success" : "text-destructive"
          }`}
        >
          <TrendIcon className="size-3 shrink-0" />
          <span>
            {Math.abs(trend)}% {trendComparisonLabel}
          </span>
        </p>
      ) : (
        <p
          className={`type-caption font-medium ${
            isAlert && value > 0 ? "text-status-amber-fg" : "text-ink-muted"
          }`}
        >
          {subtitle}
        </p>
      )}
    </section>
  );
}

export default function KpiCards({
  kpis: kpiData,
  isRangeFiltered = false,
}: {
  kpis: DashboardKpis;
  isRangeFiltered?: boolean;
}) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {kpiData.activeInventory && (
        <KpiCard
          title="Active Inventory"
          value={kpiData.activeInventory.value}
          subtitle="Active items across categories"
          trend={kpiData.activeInventory.trend}
          icon={Boxes}
          tone="violet"
        />
      )}
      {kpiData.lowStockAlerts && (
        <KpiCard
          title="Low Stock Alerts"
          value={kpiData.lowStockAlerts.value}
          subtitle="At or below minimum level"
          trend={kpiData.lowStockAlerts.trend}
          isAlert
          icon={TriangleAlert}
          tone={kpiData.lowStockAlerts.value > 0 ? "rose" : "amber"}
        />
      )}
      {kpiData.productionBatches && (
        <KpiCard
          title="Production Batches"
          value={kpiData.productionBatches.value}
          subtitle={
            isRangeFiltered
              ? "Active batches in selected range"
              : "Active batches this month"
          }
          trend={kpiData.productionBatches.trend}
          icon={Factory}
          tone="teal"
          trendComparisonLabel={
            isRangeFiltered ? "vs prior period" : "vs last month"
          }
        />
      )}
      {kpiData.activeSuppliers && (
        <KpiCard
          title="Active Suppliers"
          value={kpiData.activeSuppliers.value}
          subtitle="Registered vendor partners"
          trend={kpiData.activeSuppliers.trend}
          icon={Truck}
          tone="blue"
        />
      )}
    </div>
  );
}
