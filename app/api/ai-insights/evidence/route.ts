import { NextResponse, type NextRequest } from "next/server";
import { requireAiInsightsAdminRoute } from "@/lib/ai-insights/auth";
import { loadEvidenceRecords } from "@/lib/ai-insights/facts";
import { getLatestRun } from "@/lib/ai-insights/run";
import type { PeriodDays } from "@/lib/ai-insights/types";

export async function GET(request: NextRequest) {
  const auth = await requireAiInsightsAdminRoute(request);
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const days: PeriodDays = searchParams.get("days") === "30" ? 30 : 7;
  const key = searchParams.get("key")?.trim();
  if (!key) {
    return NextResponse.json({ ok: false, reason: "Missing insight key." }, { status: 400 });
  }

  const run = await getLatestRun(days);
  const insight = run.insights.find((i) => i.key === key);
  if (!insight) {
    return NextResponse.json({ ok: false, reason: "Insight not found." }, { status: 404 });
  }

  const records = await loadEvidenceRecords(insight.records);
  return NextResponse.json(
    { ok: true, records },
    { headers: { "Cache-Control": "no-store" } },
  );
}
