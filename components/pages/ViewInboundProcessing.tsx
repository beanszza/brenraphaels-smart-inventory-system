import Link from "next/link";
import { History } from "lucide-react";
import type { ReactNode } from "react";
import { PageHeader } from "@/components/shared/PageHeader";
import { ReceivingFullPageProvider } from "@/components/receiving/ReceivingFullPageContext";

export type InboundTab = "discrepancies" | "stockin" | "rtv" | "loss";
export const INBOUND_TABS = ["discrepancies", "stockin", "rtv", "loss"] as const satisfies readonly InboundTab[];

const tabs = [
  ["discrepancies", "Discrepancies"],
  ["stockin", "Stock in"],
  ["rtv", "Supplier returns"],
  ["loss", "Loss / Disposal"],
] as const;

/** Inbound Processing: everything after a GRN passes QA — discrepancies, stock-in, supplier returns and losses. */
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
      <div className="flex items-center justify-between border-b border-divider gap-2">
        <nav aria-label="Inbound Processing" className="min-w-0">
          <div className="flex items-center gap-2 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {tabs.map(([id, label]) => (
              <Link
                key={id}
                href={`/inbound-processing?tab=${id}`}
                prefetch={true}
                aria-current={activeTab === id ? "page" : undefined}
                className={`flex items-center gap-2 px-4 py-2.5 type-label-tab font-semibold uppercase border-b-2 transition-all cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-primary ${
                  activeTab === id
                    ? "border-primary text-primary"
                    : "border-transparent text-ink-muted hover:text-ink"
                }`}
              >
                <span>{label}</span>
              </Link>
            ))}
          </div>
        </nav>
        {isAdmin && (
          <div className="pb-1.5 shrink-0">
            <Link
              href="/inbound-processing/logs"
              className="inline-flex items-center gap-1.5 h-9 rounded-control border border-border bg-surface px-3.5 py-2 type-label-button text-ink hover:bg-subtle transition-colors cursor-pointer"
            >
              <History size={15} />
              <span>Transaction History</span>
            </Link>
          </div>
        )}
      </div>
    </>
  );

  return <ReceivingFullPageProvider header={header}>{children}</ReceivingFullPageProvider>;
}
