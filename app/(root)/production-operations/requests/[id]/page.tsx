import { redirect } from "next/navigation";
import { requireModule } from "@/lib/portal/staff";
import { getProductionRequest } from "@/app/actions/production/request-detail";
import { suggestRequestLots } from "@/app/actions/production/lot-suggestions";
import ProductionRequestPage from "@/components/production/ProductionRequestPage";
import type { LotSuggestionsResponse, ProductionRequestEntity } from "@/components/production/types";

export default async function ViewProductionRequestPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  // Production Requests belong to the IMS Manager's Production Operations tab.
  await requireModule("Production Operations");
  const { id } = await params;
  const [res, lotRes] = await Promise.all([
    getProductionRequest(id),
    suggestRequestLots(id).catch(() => null),
  ]);

  if (!res.success || !res.data) {
    redirect("/production-operations?tab=requests");
  }

  return (
    <ProductionRequestPage
      mode="view"
      initialRequest={res.data as ProductionRequestEntity}
      initialLotSuggestions={
        lotRes?.success && lotRes.data ? (lotRes.data as LotSuggestionsResponse) : null
      }
    />
  );
}
