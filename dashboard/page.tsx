import { getDashboardAnalytics } from "@/app/actions/dashboard";
import {
  InventoryForecastCard,
  ProcurementRecommendationCard,
} from "@/components/dashboard/ai-recommendations";
import { DashboardToolbar } from "@/components/dashboard/DashboardToolbar";
import DistributionAnalyticsChart from "@/components/dashboard/distribution-analytics-chart";
import InventoryDistributionChart from "@/components/dashboard/inventory-distribution-chart";
import KpiCards from "@/components/dashboard/kpi-cards";
import NeedsAttention, {
  ReorderBanner,
  hasAttentionData,
} from "@/components/dashboard/needs-attention";
import ProcurementTrendChart from "@/components/dashboard/procurement-trend-chart";
import ProductionQualityChart from "@/components/dashboard/production-quality-chart";
import SupplierPerformanceChart from "@/components/dashboard/supplier-performance-chart";
import type { DashboardDateRange } from "@/lib/dashboard/types";

type DashboardSearchParams = {
  from?: string | string[];
  to?: string | string[];
  preset?: string | string[];
};

const pickParam = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] : value;

export default async function AnalyticsDashboardPage(props?: {
  searchParams?: Promise<DashboardSearchParams>;
}) {
  const params = props?.searchParams ? await props.searchParams : undefined;
  const from = pickParam(params?.from);
  const to = pickParam(params?.to);
  const preset = pickParam(params?.preset);
  const range: DashboardDateRange | null =
    from && to ? { from, to, ...(preset ? { label: preset } : {}) } : null;

  const analytics = range
    ? await getDashboardAnalytics(range)
    : await getDashboardAnalytics();

  const isRangeFiltered = Boolean(analytics.dateRange);
  const hasKpis = Object.values(analytics.kpis).some(Boolean);
  const showAttention = hasAttentionData(analytics);
  const hasPrimaryBand = analytics.procurementTrend || showAttention;
  const insightCards = [
    analytics.inventoryForecasts && (
      <InventoryForecastCard
        key="forecast"
        inventoryForecasts={analytics.inventoryForecasts}
      />
    ),
    analytics.supplierPerformance && (
      <SupplierPerformanceChart key="suppliers" data={analytics.supplierPerformance} />
    ),
    analytics.inventoryDistribution && (
      <InventoryDistributionChart
        key="distribution"
        data={analytics.inventoryDistribution}
      />
    ),
  ].filter(Boolean);
  const sideCards = [
    analytics.productionQuality && (
      <ProductionQualityChart key="quality" data={analytics.productionQuality} />
    ),
    analytics.distribution && (
      <DistributionAnalyticsChart key="branches" data={analytics.distribution} />
    ),
  ].filter(Boolean);
  const recs = analytics.procurementRecommendations;

  return (
    <div className="page-container px-4 sm:px-8 w-full min-h-full space-y-5 animate-page-in">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <h1 className="type-page-title text-ink tracking-tight">Dashboard</h1>
          <p className="type-body-secondary text-ink-muted">
            Overview of inventory, procurement, production, and distribution metrics.
          </p>
        </div>

        <DashboardToolbar analytics={analytics} />
      </div>

      <ReorderBanner analytics={analytics} />

      {hasKpis && (
        <KpiCards kpis={analytics.kpis} isRangeFiltered={isRangeFiltered} />
      )}

      {/* Row 1: wide trend chart + "Needs attention" list (CREOMS Summary layout). */}
      {hasPrimaryBand && (
        <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-12 items-stretch">
          {analytics.procurementTrend && (
            <div className={showAttention ? "min-w-0 xl:col-span-8" : "min-w-0 xl:col-span-12"}>
              <ProcurementTrendChart
                data={analytics.procurementTrend}
                isRangeFiltered={isRangeFiltered}
              />
            </div>
          )}
          {showAttention && (
            <div
              className={
                analytics.procurementTrend ? "min-w-0 xl:col-span-4" : "min-w-0 xl:col-span-12"
              }
            >
              <NeedsAttention analytics={analytics} />
            </div>
          )}
        </div>
      )}

      {/* Row 2: three equal insight cards. */}
      {insightCards.length > 0 && (
        <div
          className={`grid min-w-0 grid-cols-1 gap-4 items-stretch ${
            insightCards.length === 3
              ? "lg:grid-cols-3"
              : insightCards.length === 2
                ? "lg:grid-cols-2"
                : ""
          }`}
        >
          {insightCards}
        </div>
      )}

      {/* Row 3: recommendations list beside stacked quality + branch cards. */}
      {(recs || sideCards.length > 0) && (
        <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-12 items-stretch">
          {recs && (
            <div className={sideCards.length ? "min-w-0 xl:col-span-7" : "min-w-0 xl:col-span-12"}>
              <ProcurementRecommendationCard procurementRecommendations={recs} />
            </div>
          )}
          {sideCards.length > 0 && (
            <div
              className={`grid min-w-0 grid-cols-1 gap-4 ${
                recs ? "xl:col-span-5" : "xl:col-span-12 lg:grid-cols-2"
              }`}
            >
              {sideCards}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
