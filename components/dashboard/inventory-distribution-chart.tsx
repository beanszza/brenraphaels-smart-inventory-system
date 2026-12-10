"use client";

import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import type { CategorySlice } from "@/lib/dashboard/types";
import { EmptyChart } from "./EmptyChart";

// CREOMS-style violet ramp, darkest first.
const DONUT_PALETTE = [
  "var(--brand-primary)",
  "var(--brand-ai)",
  "var(--brand-border-selected)",
  "var(--brand-focus)",
  "var(--brand-bar-soft)",
  "var(--brand-tint-tab)",
];

function DonutTooltip({
  active,
  payload,
  total,
}: {
  active?: boolean;
  payload?: Array<{ payload: CategorySlice }>;
  total: number;
}) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  const pct = total > 0 ? Math.round((row.value / total) * 100) : 0;

  return (
    <div className="bg-surface border border-border rounded-inner px-3 py-2 shadow-modal min-w-36">
      <p className="type-caption font-semibold text-ink">{row.name}</p>
      <p className="type-caption text-ink-muted tabular-nums mt-0.5">
        {row.value.toLocaleString()} {row.value === 1 ? "item" : "items"} ·{" "}
        <span className="font-semibold text-ink">{pct}%</span>
      </p>
    </div>
  );
}

export default function InventoryDistributionChart({
  data: inventoryDistribution,
}: {
  data: CategorySlice[];
}) {
  const total = inventoryDistribution.reduce((s, d) => s + d.value, 0);
  if (!total) {
    return (
      <EmptyChart
        title="Inventory Distribution"
        subtitle="Active items grouped by category"
      />
    );
  }

  const sorted = [...inventoryDistribution].sort((a, b) => b.value - a.value);
  const top = sorted[0];
  const topPct = Math.round((top.value / total) * 100);

  return (
    <section className="rounded-card border border-border bg-surface p-5 flex min-w-0 flex-col justify-between h-full gap-4">
      <div>
        <p className="type-body-secondary font-medium text-ink-muted">
          Inventory Distribution
        </p>
        <h3 className="type-card-title text-ink mt-0.5 tracking-tight">
          {top.name} makes up {topPct}% of active stock.
        </h3>
      </div>

      <div className="flex flex-1 flex-col items-center justify-center gap-4">
        <div className="relative h-44 w-full max-w-[200px]">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={sorted}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="50%"
                innerRadius="56%"
                outerRadius="88%"
                paddingAngle={sorted.length > 1 ? 2 : 0}
                stroke="var(--bg-surface)"
                strokeWidth={2}
                isAnimationActive={false}
              >
                {sorted.map((entry, idx) => (
                  <Cell
                    key={entry.name}
                    fill={DONUT_PALETTE[idx % DONUT_PALETTE.length]}
                  />
                ))}
              </Pie>
              <Tooltip content={<DonutTooltip total={total} />} />
            </PieChart>
          </ResponsiveContainer>

          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="text-xl font-bold text-ink tabular-nums leading-none">
              {total.toLocaleString()}
            </span>
            <span className="type-caption text-ink-muted mt-1">
              {total === 1 ? "item" : "items"}
            </span>
          </div>
        </div>

        <ul className="w-full space-y-2">
          {sorted.map((entry, idx) => {
            const sharePct = Math.round((entry.value / total) * 100);
            const color = DONUT_PALETTE[idx % DONUT_PALETTE.length];
            return (
              <li
                key={entry.name}
                className="flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="size-2.5 rounded-pill shrink-0"
                    style={{ backgroundColor: color }}
                    aria-hidden="true"
                  />
                  <span
                    className="type-body-secondary font-medium text-ink truncate"
                    title={entry.name}
                  >
                    {entry.name}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0 tabular-nums">
                  <span className="type-caption text-ink-muted">
                    {entry.value.toLocaleString()}
                  </span>
                  <span className="type-caption font-semibold text-ink w-9 text-right">
                    {sharePct}%
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      <p className="type-caption font-medium text-ink-muted">
        {total.toLocaleString()} active items across {sorted.length}{" "}
        {sorted.length === 1 ? "category" : "categories"}.
      </p>
    </section>
  );
}
