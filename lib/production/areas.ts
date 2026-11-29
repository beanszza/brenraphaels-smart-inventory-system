import type { Module } from "@/lib/portal/config";
import type { ProductionTab } from "@/lib/production/screen-data";

/** The three production sidebar tabs, one per role, each with the tabs it relocates unchanged. */
export type ProductionArea = "operations" | "kitchen" | "quality";

export const PRODUCTION_AREAS: Record<ProductionArea, {
  module: Module;
  basePath: string;
  title: string;
  description: string;
  tabs: readonly { key: ProductionTab; label: string }[];
}> = {
  operations: {
    module: "Production Operations",
    basePath: "/production-operations",
    title: "Production Operations",
    description: "Production requests, material lot reservations and issuance, finished-goods stock-in, configuration, and production loss.",
    tabs: [
      { key: "requests", label: "Production Requests" },
      { key: "issuance", label: "Material Issuance" },
      { key: "stockin", label: "Stock-In" },
      { key: "configuration", label: "Configuration" },
      { key: "loss", label: "Loss" },
    ],
  },
  kitchen: {
    module: "Kitchen Operations",
    basePath: "/kitchen-operations",
    title: "Kitchen Operations",
    description: "Sequential stage tracking of production batches, from start through packaging.",
    tabs: [{ key: "tracking", label: "Production Tracking" }],
  },
  quality: {
    module: "Quality Control",
    basePath: "/quality-control",
    title: "Quality Control",
    description: "Quality assurance review of produced and packaged batches.",
    tabs: [{ key: "qa", label: "Quality Assurance" }],
  },
};

/** Which area owns a tab, so old /production-quality?tab=… links land on the right page. */
export function areaForTab(tab: string | undefined): ProductionArea | undefined {
  return (Object.keys(PRODUCTION_AREAS) as ProductionArea[])
    .find((area) => PRODUCTION_AREAS[area].tabs.some((t) => t.key === tab));
}

/** The tab an area opens on when the address names none of its own. */
export function areaTab(area: ProductionArea, requested: string | undefined): ProductionTab {
  const { tabs } = PRODUCTION_AREAS[area];
  return tabs.find((t) => t.key === requested)?.key ?? tabs[0].key;
}
