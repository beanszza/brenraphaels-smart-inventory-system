import Link from "next/link";
import {
  ChevronRight,
  ClipboardList,
  PackageMinus,
  ShoppingCart,
  TimerReset,
  Truck,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import type { DashboardAnalytics } from "@/lib/dashboard/types";

type Tone = "danger" | "warning" | "info";

type AttentionItem = {
  key: string;
  label: string;
  detail: string;
  count: number;
  href: string;
  icon: LucideIcon;
  tone: Tone;
};

const COUNT_TONE: Record<Tone, string> = {
  danger: "text-status-red-fg",
  warning: "text-status-amber-fg",
  info: "text-status-blue-fg",
};

/** Builds the "Needs attention" rows from data the dashboard already loads. */
function buildItems(a: DashboardAnalytics): AttentionItem[] {
  const items: AttentionItem[] = [];
  const recs = a.procurementRecommendations;
  const forecasts = a.inventoryForecasts;

  if (a.kpis.lowStockAlerts) {
    items.push({
      key: "low-stock",
      label: "Low stock alerts",
      detail: "At or below minimum level",
      count: a.kpis.lowStockAlerts.value,
      href: "/inventory/raw-materials",
      icon: PackageMinus,
      tone: "danger",
    });
  }
  if (recs) {
    items.push(
      {
        key: "reorder-high",
        label: "Urgent reorders",
        detail: "Out of stock or 7 days or less left",
        count: recs.filter((r) => r.urgency === "High").length,
        href: "/orders-procurement?tab=pr",
        icon: ShoppingCart,
        tone: "danger",
      },
      {
        key: "reorder-medium",
        label: "Reorders to plan",
        detail: "Below minimum, nothing incoming",
        count: recs.filter((r) => r.urgency === "Medium").length,
        href: "/orders-procurement?tab=pr",
        icon: ClipboardList,
        tone: "info",
      },
    );
  }
  if (forecasts) {
    items.push({
      key: "forecast-medium",
      label: "Running low this month",
      detail: "8 to 21 days of forecast demand left",
      count: forecasts.filter((f) => f.urgency === "Medium").length,
      href: "/inventory/raw-materials",
      icon: TimerReset,
      tone: "warning",
    });
  }
  if (a.productionQuality) {
    const rejected = a.productionQuality.find((q) => q.name === "Rejected");
    items.push({
      key: "rejected",
      label: "Rejected batches",
      detail: "Failed quality inspection",
      count: rejected?.value ?? 0,
      href: "/quality-control",
      icon: XCircle,
      tone: "danger",
    });
  }
  if (a.supplierPerformance) {
    items.push({
      key: "late-suppliers",
      label: "Late suppliers",
      detail: "Under 70% on-time delivery",
      count: a.supplierPerformance.filter((s) => s.onTimeRate < 70).length,
      href: "/resources-suppliers",
      icon: Truck,
      tone: "warning",
    });
  }
  return items;
}

export function hasAttentionData(a: DashboardAnalytics): boolean {
  return buildItems(a).length > 0;
}

export default function NeedsAttention({ analytics }: { analytics: DashboardAnalytics }) {
  const items = buildItems(analytics);
  if (!items.length) return null;

  return (
    <section className="rounded-card border border-border bg-surface p-5 flex min-w-0 flex-col h-full gap-3">
      <p className="type-body-secondary font-medium text-ink-muted">Needs attention</p>

      <ul className="flex flex-col gap-1 flex-1">
        {items.map((item) => {
          const Icon = item.icon;
          const active = item.count > 0;
          return (
            <li key={item.key}>
              <Link
                href={item.href}
                className="group flex items-center gap-3 rounded-inner px-2 py-2 -mx-2 transition-colors hover:bg-tint-soft"
              >
                <span
                  className={`inline-flex size-8 shrink-0 items-center justify-center rounded-pill ${
                    active
                      ? "bg-status-purple-bg text-primary"
                      : "bg-tint-soft text-ink-disabled"
                  }`}
                  aria-hidden="true"
                >
                  <Icon className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span
                    className={`block type-body-secondary font-medium truncate ${
                      active ? "text-ink" : "text-ink-muted"
                    }`}
                  >
                    {item.label}
                  </span>
                  <span className="block type-caption text-ink-muted truncate">
                    {active ? item.detail : "Nothing waiting"}
                  </span>
                </span>
                <span
                  className={`type-body-secondary font-semibold tabular-nums ${COUNT_TONE[item.tone]}`}
                >
                  {item.count.toLocaleString()}
                </span>
                <ChevronRight className="size-4 shrink-0 text-ink-disabled transition-transform group-hover:translate-x-0.5" />
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Top-of-page notice, like the CREOMS approvals banner: summarises urgent reorders. */
export function ReorderBanner({ analytics }: { analytics: DashboardAnalytics }) {
  const recs = analytics.procurementRecommendations;
  if (!recs) return null;

  const high = recs.filter((r) => r.urgency === "High").length;
  const title =
    high > 0
      ? `${high} urgent ${high === 1 ? "reorder" : "reorders"} waiting`
      : "No urgent reorders";
  const detail =
    recs.length > 0
      ? `${recs.length} reorder ${recs.length === 1 ? "suggestion" : "suggestions"} based on stock levels and usage.`
      : "All active items are above their reorder thresholds.";

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-primary/40 bg-tint-soft px-4 py-3">
      <div className="min-w-0">
        <p className="type-body-secondary font-semibold text-ink">{title}</p>
        <p className="type-caption text-ink-muted">{detail}</p>
      </div>
      <Link
        href="/orders-procurement?tab=pr"
        className="shrink-0 rounded-control bg-primary px-3 py-1.5 type-caption font-medium text-on-brand transition-opacity hover:opacity-90"
      >
        Open procurement
      </Link>
    </div>
  );
}
