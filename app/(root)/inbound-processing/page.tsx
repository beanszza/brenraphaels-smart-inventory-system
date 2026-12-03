import ViewInboundProcessing, { INBOUND_TABS, type InboundTab } from "@/components/pages/ViewInboundProcessing";
import { requireModule } from "@/lib/portal/staff";
import { isAdminStaff } from "@/lib/auth-roles";
import { listDiscrepancies } from "@/app/actions/receiving/discrepancies";
import { listEligibleReceiptsForStockIn } from "@/app/actions/receiving/receipts";
import { listStockIns } from "@/app/actions/receiving/stock-ins";
import { listReturns } from "@/app/actions/receiving/returns";
import { listLossReports } from "@/app/actions/receiving/losses";
import { receivingData } from "@/lib/receiving/screen-data";
import DiscrepancyTab from "@/components/receiving/DiscrepancyTab";
import StockInTab from "@/components/receiving/StockInTab";
import RtvTab from "@/components/receiving/RtvTab";
import LossReportTab from "@/components/receiving/LossReportTab";

export default async function InboundProcessingPage({ searchParams }: {
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const staff = await requireModule("Inbound Processing");
  const { tab } = await searchParams;
  const activeTab: InboundTab =
    typeof tab === "string" && (INBOUND_TABS as readonly string[]).includes(tab) ? (tab as InboundTab) : "stockin";

  const content = await (async () => {
    switch (activeTab) {
      case "discrepancies":
        return <DiscrepancyTab initialDiscrepancies={receivingData(await listDiscrepancies())} />;
      case "rtv":
        return <RtvTab initialReturns={receivingData(await listReturns())} />;
      case "loss":
        return <LossReportTab initialLossReports={receivingData(await listLossReports())} />;
      default: {
        const [stockInsRes, eligibleGrnsRes] = await Promise.all([
          listStockIns(),
          listEligibleReceiptsForStockIn(),
        ]);
        return (
          <StockInTab
            initialStockIns={receivingData(stockInsRes)}
            initialEligibleGrns={receivingData(eligibleGrnsRes)}
          />
        );
      }
    }
  })();

  return (
    <ViewInboundProcessing activeTab={activeTab} isAdmin={isAdminStaff(staff)}>
      {content}
    </ViewInboundProcessing>
  );
}
