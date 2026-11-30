import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { generateAndStoreRun } from "@/lib/ai-insights/run";

function validCronSecret(header: string | null, expected: string | undefined): boolean {
  if (!header || !expected) return false;
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : header.trim();
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Daily 6:00 AM Manila scheduled run for both 7-day and 30-day snapshots. */
export async function POST(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const provided = request.headers.get("authorization") ?? request.headers.get("x-cron-secret");
  if (!validCronSecret(provided, secret)) {
    return NextResponse.json({ ok: false, reason: "Unauthorized" }, { status: 401 });
  }

  const [run7, run30] = await Promise.all([generateAndStoreRun(7), generateAndStoreRun(30)]);
  return NextResponse.json({
    ok: true,
    runs: [
      { days: 7, id: run7.id, insights: run7.insights.length, model: run7.model },
      { days: 30, id: run30.id, insights: run30.insights.length, model: run30.model },
    ],
  });
}
