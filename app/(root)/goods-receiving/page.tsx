import { redirect } from "next/navigation";
import ViewGoodsReceiving from "@/components/pages/ViewGoodsReceiving";
import { INBOUND_TABS } from "@/components/pages/ViewInboundProcessing";
import { requireModule } from "@/lib/portal/staff";
import { isAdminStaff } from "@/lib/auth-roles";
import { listReceipts } from "@/app/actions/receiving/receipts";
import { listDeliveriesForReceiving } from "@/app/actions/receiving/procurement-reads";
import { receivingData, receivingDeliveries } from "@/lib/receiving/screen-data";
import GrnTab from "@/components/receiving/GrnTab";

export default async function GoodsReceivingPage({ searchParams }: {
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const { tab } = await searchParams;
  // Discrepancies, Stock In, Supplier Returns and Loss / Disposal moved to Inbound Processing;
  // keep old bookmarks and notification links working.
  if (typeof tab === "string" && (INBOUND_TABS as readonly string[]).includes(tab)) {
    redirect(`/inbound-processing?tab=${tab}`);
  }

  const staff = await requireModule("Goods Receiving");
  const [receipts, deliveries] = await Promise.all([
    listReceipts(),
    receivingDeliveries(listDeliveriesForReceiving),
  ]);
  return (
    <ViewGoodsReceiving isAdmin={isAdminStaff(staff)}>
      <GrnTab initialReceipts={receivingData(receipts)} initialDeliveries={deliveries} />
    </ViewGoodsReceiving>
  );
}
