import { StatusTabs } from "@/components/shared/StatusTabs";
import Link from "next/link";
import { History } from "lucide-react";
import type { ReactNode } from "react";
import { PageHeader } from "@/components/shared/PageHeader";
import { ReceivingFullPageProvider } from "@/components/receiving/ReceivingFullPageContext";

export type InboundTab = "stockin" | "discrepancies" | "rtv" | "loss";
export const INBOUND_TABS = ["stockin", "discrepancies", "rtv", "loss"] as const satisfies readonly InboundTab[];

const tabs = [
  ["stockin", "Stock In"],
  ["discrepancies", "Discrepancies"],
  ["rtv", "Supplier Returns"],
  ["loss", "Loss / Disposal"],
] as const;

/** Inbound Processing: everything after a GRN passes QA — stock-in, discrepancies, supplier returns and losses. */
export default function ViewInboundProcessing({
  activeTab,
  isAdmin = false,
  children,
}: {
  activeTab: InboundTab;
  isAdmin?: boolean;
  children: ReactNode;
}) {
  const header = (
    <>
      <PageHeader
        title="Inbound Processing"
        description="Review put-away stock, resolve delivery discrepancies, manage supplier returns, and handle inventory loss."
      />
      <StatusTabs
        plain
        label="Inbound Processing"
        active={activeTab}
        tabs={tabs.map(([id, label]) => ({ key: id, label, href: `/inbound-processing?tab=${id}` }))}
        actions={
          isAdmin && (
              <Link
                href="/inbound-processing/logs"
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
