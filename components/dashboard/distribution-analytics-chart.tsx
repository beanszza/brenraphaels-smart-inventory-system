"use client";

import {
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
} from "recharts";
import type { BranchFlow } from "@/lib/dashboard/types";
import { EmptyChart } from "./EmptyChart";

function truncateLabel(name: string, max = 10): string {
  return name.length > max ? `${name.slice(0, max - 1)}…` : name;
}

function DistributionTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload: BranchFlow }>;
}) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  const rate =
    row.transfers > 0 ? Math.round((row.received / row.transfers) * 100) : 0;

  return (
    <div className="bg-surface border border-border rounded-inner px-3 py-2.5 shadow-modal min-w-44">
      <p className="type-caption font-semibold text-ink mb-1.5">{row.branch}</p>
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="type-caption text-ink-muted">Transfers sent</span>
          <span className="type-caption font-semibold tabular-nums text-ink">
            {row.transfers.toLocaleString()}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="type-caption text-ink-muted">Received</span>
          <span className="type-caption font-semibold tabular-nums text-primary">
            {row.received.toLocaleString()}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 pt-1 border-t border-divider">
          <span className="type-caption text-ink-muted">Receive rate</span>
          <span className="type-caption font-semibold tabular-nums text-ink">
            {rate}%
          </span>
        </div>
      </div>
    </div>
  );
}

export default function DistributionAnalyticsChart({
  data,
}: {
  data: BranchFlow[];
}) {
  const totalTransfers = data.reduce((sum, b) => sum + b.transfers, 0);
  const totalReceived = data.reduce((sum, b) => sum + b.received, 0);

  const sorted = [...data].sort((a, b) =>
    totalReceived > 0
      ? b.received - a.received || b.transfers - a.transfers
      : b.transfers - a.transfers,
  );

  const topBranch = sorted[0];
  if (!topBranch || totalTransfers === 0) {
    return (
      <EmptyChart
        title="Distribution Analytics"
        subtitle="Stock transfers sent and received by destination location"
      />
    );
  }

  const topSharePct = Math.round((topBranch.transfers / totalTransfers) * 100);
  const headline =
    totalReceived > 0
      ? `${topBranch.branch} received the most transfers.`
      : `${topBranch.branch} accounts for ${topSharePct}% of stock transfers.`;

  const chartData = sorted.slice(0, 6);

  return (
    <section className="rounded-card border border-border bg-surface p-5 flex min-w-0 flex-col justify-between h-full gap-4">
      <div className="space-y-2.5">
        <div>
          <p className="type-body-secondary font-medium text-ink-muted">
            Distribution Analytics
          </p>
          <h3 className="type-card-title text-ink mt-0.5 tracking-tight">
            {headline}
          </h3>
        </div>

        <div className="flex items-center gap-4 type-caption text-ink-muted">
          <span className="inline-flex items-center gap-1.5">
            <span
              className="size-2.5 rounded-xs bg-violet-bar-soft shrink-0"
              aria-hidden="true"
            />
            Transfers
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="size-2.5 rounded-xs bg-primary shrink-0"
              aria-hidden="true"
            />
            Received
          </span>
        </div>
      </div>

      <div className="h-52 w-full flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={chartData}
            margin={{ top: 10, right: 4, left: 4, bottom: 4 }}
            barGap={4}
            barCategoryGap="22%"
          >
            <XAxis
              dataKey="branch"
              axisLine={false}
              tickLine={false}
              interval={0}
              tickFormatter={(value: string) => truncateLabel(value)}
              tick={{ fontSize: 11, fill: "var(--ink-muted)" }}
            />
            <Tooltip
              content={<DistributionTooltip />}
              cursor={{ fill: "var(--brand-bar-track)", opacity: 0.6, radius: 6 }}
            />
            <Bar
              dataKey="transfers"
              name="Transfers"
              fill="var(--brand-bar-soft)"
              radius={[4, 4, 0, 0]}
              isAnimationActive={false}
            />
            <Bar
              dataKey="received"
              name="Received"
              fill="var(--brand-primary)"
              radius={[4, 4, 0, 0]}
              isAnimationActive={false}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>

      <p className="type-caption font-medium text-ink-muted">
        {totalReceived.toLocaleString()} received out of{" "}
        {totalTransfers.toLocaleString()} total transfers across {sorted.length}{" "}
        {sorted.length === 1 ? "location" : "locations"}.
      </p>
    </section>
  );
}
