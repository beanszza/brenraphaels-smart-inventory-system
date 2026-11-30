import { redirect } from "next/navigation";
import { NextResponse, type NextRequest } from "next/server";
import { isAdminStaff } from "@/lib/auth-roles";
import type { Staff } from "@/lib/portal/client";
import { requireModule, requireRouteModule } from "@/lib/portal/staff";

export const AI_INSIGHTS_CSRF_HEADER = "x-ims-ai-insight";

/** Server-component guard for `/ai-insights` (Admin only). */
export async function requireAiInsightsAdminPage(): Promise<Staff> {
  const staff = await requireModule("Dashboard");
  if (!isAdminStaff(staff)) {
    redirect("/no-access");
  }
  return staff;
}

/** Route-handler guard for `/api/ai-insights/*` (Admin only + optional CSRF header check). */
export async function requireAiInsightsAdminRoute(
  request: NextRequest,
  { requireCsrfHeader = false }: { requireCsrfHeader?: boolean } = {},
): Promise<{ ok: true; staff: Staff } | { ok: false; response: NextResponse }> {
  const auth = await requireRouteModule(request, "Dashboard");
  if (!auth.ok) return auth;
  if (!isAdminStaff(auth.staff)) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, reason: "Admin access is required for AI Insights." },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      ),
    };
  }
  if (requireCsrfHeader && request.headers.get(AI_INSIGHTS_CSRF_HEADER) !== "1") {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, reason: "Missing required request header." },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      ),
    };
  }
  return { ok: true, staff: auth.staff };
}
