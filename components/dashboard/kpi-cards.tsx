"use client";

import type { DashboardKpis } from "@/lib/dashboard/types";
import { ArrowDown, ArrowUp } from "lucide-react";

interface KpiCardProps {
  title: string;
  value: number;
  subtitle: string;
  trend: number | null;
  trendComparisonLabel?: string;
  isAlert?: boolean;
}

function KpiCard({
  title,
  value,
  subtitle,
  trend,
  trendComparisonLabel = "vs last month",
  isAlert,
}: KpiCardProps) {
  const isPositive = (trend ?? 0) >= 0;
  const TrendIcon = isPositive ? ArrowUp : ArrowDown;

  return (
    <section className="relative overflow-hidden rounded-card border border-border bg-surface px-5 py-4 flex min-w-0 flex-col items-start justify-between gap-1.5 transition-colors hover:border-focus/60">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-violet-progress opacity-85"
      />
      <h2 className="type-body-secondary font-medium text-ink-muted">{title}</h2>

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
        />
      )}
      {kpiData.lowStockAlerts && (
        <KpiCard
          title="Low Stock Alerts"
          value={kpiData.lowStockAlerts.value}
          subtitle="At or below minimum level"
          trend={kpiData.lowStockAlerts.trend}
          isAlert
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
        />
      )}
    </div>
  );
}
