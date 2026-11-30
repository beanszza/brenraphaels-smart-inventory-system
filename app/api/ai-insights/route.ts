import { NextResponse, type NextRequest } from "next/server";
import { auditContext, auditVersion, recordAudit } from "@/lib/audit";
import { requireAiInsightsAdminRoute } from "@/lib/ai-insights/auth";
import {
  answerInsight,
  applyAdminFeedback,
  dismissInsight,
  generateAndStoreRun,
  getLatestRun,
} from "@/lib/ai-insights/run";
import type { PeriodDays } from "@/lib/ai-insights/types";

const REFRESH_COOLDOWN_MS = 15 * 60 * 1000;

function parseDays(v: unknown): PeriodDays {
  return v === 30 || v === "30" ? 30 : 7;
}

export async function POST(request: NextRequest) {
  const auth = await requireAiInsightsAdminRoute(request, { requireCsrfHeader: true });
  if (!auth.ok) return auth.response;
  const { staff } = auth;

  const body = (await request.json().catch(() => null)) as {
    action?: string;
    days?: number;
    key?: string;
    helpful?: boolean;
  } | null;

  if (!body?.action) {
    return NextResponse.json({ ok: false, reason: "Missing action." }, { status: 400 });
  }

  const days = parseDays(body.days);
  const ctx = await auditContext(request.headers);

  if (body.action === "refresh") {
    const latest = await getLatestRun(days);
    const ageMs = Date.now() - new Date(latest.createdAt).getTime();
    if (ageMs < REFRESH_COOLDOWN_MS) {
      const waitMins = Math.max(1, Math.ceil((REFRESH_COOLDOWN_MS - ageMs) / 60_000));
      return NextResponse.json(
        { ok: false, reason: `Insights were refreshed recently. Try again in ~${waitMins} min.` },
        { status: 429 },
      );
    }
    const run = await generateAndStoreRun(days);
    const { insights, answers } = await applyAdminFeedback(run, staff.username);
    try {
      await recordAudit(staff, {
        module: "Dashboard",
        action: "ai_insight.refreshed",
        outcome: "success",
        target: { type: "ai_insight_run", id: String(run.id), name: `AI Insights (${days}d)` },
        description: `${staff.name} manually refreshed AI Insights (${days} days)`,
        version: auditVersion(ctx.request_id),
        context: ctx,
      });
    } catch {
      // Never block UI if audit gateway is offline in local dev
    }
    return NextResponse.json({ ok: true, run: { ...run, insights }, answers });
  }

  if (body.action === "dismiss" && typeof body.key === "string") {
    const res = await dismissInsight(staff.username, staff.name, days, body.key);
    if (!res.ok) return NextResponse.json(res, { status: 404 });
    try {
      await recordAudit(staff, {
        module: "Dashboard",
        action: "ai_insight.dismissed",
        outcome: "success",
        target: { type: "ai_insight", id: body.key, name: res.headline.slice(0, 120) },
        description: `${staff.name} dismissed AI insight: ${res.headline}`,
        version: auditVersion(ctx.request_id),
        context: ctx,
      });
    } catch {}
    return NextResponse.json({ ok: true });
  }

  if (body.action === "feedback" && typeof body.key === "string" && typeof body.helpful === "boolean") {
    const res = await answerInsight(staff.username, staff.name, days, body.key, body.helpful);
    if (!res.ok) return NextResponse.json(res, { status: 404 });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ ok: false, reason: "Unsupported action." }, { status: 400 });
}
