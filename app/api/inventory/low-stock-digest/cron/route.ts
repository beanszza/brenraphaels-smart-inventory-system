import { NextResponse, type NextRequest } from "next/server";
import { isValidCronRequest } from "@/lib/cron-auth";
import { sendDailyLowStockDigest } from "@/lib/inventory/low-stock-notify";

async function handle(request: NextRequest) {
  if (!isValidCronRequest(request)) {
    return NextResponse.json({ ok: false, reason: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await sendDailyLowStockDigest();
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error("[LOW-STOCK-DIGEST-CRON-ERROR]", error);
    return NextResponse.json({ ok: false, reason: "Internal server error" }, { status: 500 });
  }
}

/** Daily 8:00 AM Manila (00:00 UTC) low-stock review digest (Vercel Cron uses GET). */
export async function GET(request: NextRequest) {
  return handle(request);
}

export async function POST(request: NextRequest) {
  return handle(request);
}
