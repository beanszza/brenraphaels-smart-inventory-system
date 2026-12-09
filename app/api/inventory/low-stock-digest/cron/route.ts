import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { sendDailyLowStockDigest } from "@/lib/inventory/low-stock-notify";

function validCronSecret(header: string | null, expected: string | undefined): boolean {
  if (!header || !expected) return false;
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : header.trim();
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function handle(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const provided = request.headers.get("authorization") ?? request.headers.get("x-cron-secret");
  if (!validCronSecret(provided, secret)) {
    return NextResponse.json({ ok: false, reason: "Unauthorized" }, { status: 401 });
  }

  const result = await sendDailyLowStockDigest();
  return NextResponse.json({ ok: true, ...result });
}

/** Daily 8:00 AM Manila (00:00 UTC) low-stock review digest (Vercel Cron uses GET). */
export async function GET(request: NextRequest) {
  return handle(request);
}

export async function POST(request: NextRequest) {
  return handle(request);
}
