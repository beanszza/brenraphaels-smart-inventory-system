import { redirect } from "next/navigation";
import { requireShell } from "@/lib/portal/staff";
import { PRODUCTION_AREAS, areaForTab, type ProductionArea } from "@/lib/production/areas";

/**
 * Production & Quality was split into Production Operations, Kitchen Operations and Quality Control.
 * Old links and notifications land here and go to the page that now owns the requested tab, or to
 * the first production page this Staff member holds.
 */
export default async function ProductionQualityRedirect({ searchParams }: {
  searchParams?: Promise<{ tab?: string; batch?: string; issuance?: string }>;
} = {}) {
  const params = (await searchParams) ?? {};
  const { modules } = await requireShell("/production-quality");
  const held = (Object.keys(PRODUCTION_AREAS) as ProductionArea[])
    .filter((area) => modules.includes(PRODUCTION_AREAS[area].module));
  const requested = areaForTab(params.tab);
  const area = requested && held.includes(requested) ? requested : held[0];
  if (!area) redirect("/no-access");
  const query = new URLSearchParams();
  if (requested === area && params.tab) query.set("tab", params.tab);
  if (params.batch) query.set("batch", params.batch);
  if (params.issuance) query.set("issuance", params.issuance);
  const qs = query.toString();
  redirect(`${PRODUCTION_AREAS[area].basePath}${qs ? `?${qs}` : ""}`);
}
