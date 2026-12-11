import { NextResponse, type NextRequest } from "next/server";
import { auditContext, auditVersion, recordAudit } from "@/lib/audit";
import { requireAiInsightsAdminRoute } from "@/lib/ai-insights/auth";
import { askAdvisor } from "@/lib/ai-insights/run";
import type { PeriodDays } from "@/lib/ai-insights/types";
import { parseAdvisorHistory, sanitizeAdminQuestion } from "@/lib/ai-insights/validate";

export async function POST(request: NextRequest) {
  const auth = await requireAiInsightsAdminRoute(request, { requireCsrfHeader: true });
  if (!auth.ok) return auth.response;
  const { staff } = auth;

  const body = (await request.json().catch(() => null)) as {
    days?: number;
    question?: string;
    history?: unknown;
  } | null;

  const days: PeriodDays = body?.days === 30 ? 30 : 7;
  const rawQuestion = typeof body?.question === "string" ? body.question : "";
  const history = parseAdvisorHistory(body?.history);
  const result = await askAdvisor(staff.username, days, rawQuestion, { history });

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, reason: result.reason },
      { status: result.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const ctx = await auditContext(request.headers);
    const preview = sanitizeAdminQuestion(rawQuestion).slice(0, 120);
    await recordAudit(staff, {
      module: "Dashboard",
      action: "ai_insight.advisor_asked",
      outcome: "success",
      target: { type: "ai_advisor", id: String(days), name: "Ask IMS Advisor" },
      description: `${staff.name} asked IMS Advisor: ${preview}`,
      version: auditVersion(ctx.request_id),
      context: ctx,
      metadata: { days, guardrail: result.guardrail, model: result.model ?? "rules" },
    });
  } catch {}

  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}
