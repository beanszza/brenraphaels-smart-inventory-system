import { prisma } from "@/lib/prisma";

const EXPIRE_SWEEP_TTL_MS = 5 * 60 * 1000; // 5 minutes
let lastExpireSweepAt = 0;
let expireSweepInFlight: Promise<void> | null = null;

/**
 * Marks past-due Available/Active lots as Expired at most once every 5 minutes
 * per server instance, without blocking read requests with redundant DB writes.
 */
export function scheduleExpiredLotsSweep(): void {
  if (typeof (prisma as any)?.inventoryLots?.updateMany !== "function") return;
  const now = Date.now();
  if (expireSweepInFlight || now - lastExpireSweepAt < EXPIRE_SWEEP_TTL_MS) return;

  lastExpireSweepAt = now;
  expireSweepInFlight = prisma.inventoryLots
    .updateMany({
      where: {
        ExpiryDate: { lt: new Date(now) },
        Status: { in: ["Available", "Active"] },
      },
      data: {
        Status: "Expired",
      },
    })
    .then(() => {})
    .catch(() => {
      // Allow retry on next request if the sweep failed
      lastExpireSweepAt = 0;
    })
    .finally(() => {
      expireSweepInFlight = null;
    });
}
