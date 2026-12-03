import { StatusTabs } from "@/components/shared/StatusTabs";
import Link from "next/link";
import { History } from "lucide-react";
import type { ReactNode } from "react";
import { PageHeader } from "@/components/shared/PageHeader";
import { ReceivingFullPageProvider } from "@/components/receiving/ReceivingFullPageContext";

/** Goods Receiving: receive deliveries into GRNs and run their QA inspection. */
export default function ViewGoodsReceiving({
  isAdmin = false,
  children,
}: {
  isAdmin?: boolean;
  children: ReactNode;
}) {
  const header = (
    <>
      <PageHeader
        title="Goods Receiving & Inbound Logistics"
        description="Receive inbound supplier deliveries, verify batch counts, and conduct Quality Assurance inspections."
      />
      <StatusTabs
        plain
        label="Goods Receiving"
        active="grn"
        tabs={[{ key: "grn", label: "Goods Receipt Notes / Receive", href: "/goods-receiving?tab=grn" }]}
        actions={
          isAdmin && (
              <Link
                href="/goods-receiving/logs"
                className="inline-flex items-center gap-1.5 h-9 rounded-control border border-border bg-surface px-3.5 type-label-button-sm text-ink hover:bg-subtle transition-colors cursor-pointer"
              >
                <History size={15} />
                <span>Transaction History</span>
              </Link>
          )
        }
      />
    </>
  );

  return <ReceivingFullPageProvider header={header}>{children}</ReceivingFullPageProvider>;
}
