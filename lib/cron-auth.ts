import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";

export const MIN_CRON_SECRET_LENGTH = 32;

export function validCronSecret(header: string | null, expected: string | undefined): boolean {
  const secret = expected?.trim();
  if (!header || !secret || secret.length < MIN_CRON_SECRET_LENGTH) return false;
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : header.trim();
  if (!token) return false;
  const a = Buffer.from(token);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function isValidCronRequest(request: NextRequest, expected = process.env.CRON_SECRET): boolean {
  const provided = request.headers.get("authorization") ?? request.headers.get("x-cron-secret");
  return validCronSecret(provided, expected);
}
