import ViewProduction from "@/components/pages/ViewProduction";
import { requireModule } from "@/lib/portal/staff";
import { loadProductionScreen } from "@/lib/production/screen-data";
import { PRODUCTION_AREAS, areaTab, type ProductionArea } from "@/lib/production/areas";

export type ProductionSearchParams = Promise<{ tab?: string; batch?: string; issuance?: string }>;

/** Server page for one production sidebar tab: its own Module guard, then the relocated tabs unchanged. */
export async function ProductionAreaPage({ area, searchParams }: { area: ProductionArea; searchParams?: ProductionSearchParams }) {
  await requireModule(PRODUCTION_AREAS[area].module);
  const params = await searchParams;
  const tab = areaTab(area, params?.tab);
  const data = await loadProductionScreen(tab);
  return <ViewProduction key={`${tab}:${params?.batch ?? ""}:${params?.issuance ?? ""}`} area={area} activeTab={tab}
    initialRows={data.rows} initialItems={data.items}
    initialBatchId={Number(params?.batch) || null} initialIssuanceId={Number(params?.issuance) || null} />;
}
