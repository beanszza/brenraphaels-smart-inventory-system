"use client";

import type { BranchFlow } from "@/lib/dashboard/types";
import { EmptyChart } from "./EmptyChart";

export default function DistributionAnalyticsChart({
  data,
}: {
  data: BranchFlow[];
}) {
  const sorted = [...data].sort(
    (a, b) => b.received - a.received || b.transfers - a.transfers,
  );

  const topBranch = sorted[0];
  if (!topBranch) {
    return (
      <EmptyChart
        title="Distribution Analytics"
        subtitle="Stock transfers sent and received by destination location"
      />
    );
  }

  const maxTransfers = Math.max(1, ...sorted.map((b) => Math.max(b.transfers, b.received)));
  const totalTransfers = sorted.reduce((sum, b) => sum + b.transfers, 0);
  const totalReceived = sorted.reduce((sum, b) => sum + b.received, 0);

  return (
    <section className="rounded-card border border-border bg-surface p-5 flex min-w-0 flex-col justify-between h-full gap-4">
      <div>
        <p className="type-body-secondary font-medium text-ink-muted">
          Distribution Analytics
        </p>
        <h3 className="type-card-title text-ink mt-0.5 tracking-tight">
          {topBranch.branch} received the most transfers.
        </h3>
      </div>

      <ol className="flex flex-col gap-3.5 flex-1">
        {sorted.map((branch) => {
          const sharePct =
            branch.transfers > 0
              ? Math.round((branch.received / branch.transfers) * 100)
              : 0;
          const barPct = Math.max(
            branch.received > 0 ? 4 : 0,
            Math.round((branch.received / maxTransfers) * 100),
          );
          return (
            <li key={branch.branch} className="flex flex-col gap-1.5">
              <div className="flex items-baseline justify-between gap-3">
                <span
                  className="type-body-secondary font-medium text-ink truncate"
                  title={branch.branch}
                >
                  {branch.branch}
                </span>
                <span className="type-caption font-medium tabular-nums text-ink-muted shrink-0">
                  {sharePct}%
                </span>
              </div>
              <div className="h-2.5 w-full rounded-pill bg-violet-track overflow-hidden">
                <div
                  className="h-full rounded-pill bg-violet-progress transition-all duration-300"
                  style={{ width: `${barPct}%` }}
                />
              </div>
              <span className="type-caption tabular-nums text-ink-muted">
                {branch.received.toLocaleString()} received · {branch.transfers.toLocaleString()}{" "}
                {branch.transfers === 1 ? "transfer" : "transfers"}
              </span>
            </li>
          );
        })}
      </ol>

      <p className="type-caption font-medium text-ink-muted">
        {totalReceived.toLocaleString()} received out of{" "}
        {totalTransfers.toLocaleString()} total transfers across {sorted.length}{" "}
        {sorted.length === 1 ? "location" : "locations"}.
      </p>
    </section>
  );
}
