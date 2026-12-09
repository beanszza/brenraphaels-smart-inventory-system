import { NextResponse, type NextRequest } from "next/server";
import { isValidCronRequest } from "@/lib/cron-auth";
import { generateAndStoreRun } from "@/lib/ai-insights/run";

async function handle(request: NextRequest) {
  if (!isValidCronRequest(request)) {
    return NextResponse.json({ ok: false, reason: "Unauthorized" }, { status: 401 });
  }

  try {
    const [run7, run30] = await Promise.all([generateAndStoreRun(7), generateAndStoreRun(30)]);
    return NextResponse.json({
      ok: true,
      runs: [
        { days: 7, id: run7.id, insights: run7.insights.length, model: run7.model },
        { days: 30, id: run30.id, insights: run30.insights.length, model: run30.model },
      ],
    });
  } catch (error) {
    console.error("[AI-INSIGHTS-CRON-ERROR]", error);
    return NextResponse.json({ ok: false, reason: "Internal server error" }, { status: 500 });
  }
}

/** Daily 6:00 AM Manila (22:00 UTC) scheduled run for both 7-day and 30-day snapshots (Vercel Cron uses GET). */
export async function GET(request: NextRequest) {
  return handle(request);
}

export async function POST(request: NextRequest) {
  return handle(request);
}
