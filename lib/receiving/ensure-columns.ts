import { prisma } from "@/lib/prisma";

let checked = false;
let pending: Promise<void> | null = null;

const DDL_STATEMENTS = [
  `ALTER TABLE "Discrepancies" ADD COLUMN IF NOT EXISTS "FulfilledByGrnId" integer;`,
  `ALTER TABLE "ReturnToVendors" ADD COLUMN IF NOT EXISTS "DriverName" varchar(256);`,
  `ALTER TABLE "ReturnToVendors" ADD COLUMN IF NOT EXISTS "DriverContact" varchar(64);`,
  `ALTER TABLE "ReturnToVendors" ADD COLUMN IF NOT EXISTS "VehiclePlateNumber" varchar(64);`,
  `ALTER TABLE "ReturnToVendors" ADD COLUMN IF NOT EXISTS "Carrier" varchar(128);`,
  `ALTER TABLE "ReturnToVendors" ADD COLUMN IF NOT EXISTS "TrackingNumber" varchar(128);`,
  `ALTER TABLE "ReturnToVendors" ADD COLUMN IF NOT EXISTS "ScheduledPickupDate" timestamptz(6);`,
  `ALTER TABLE "LossReports" ADD COLUMN IF NOT EXISTS "LossCategory" varchar(128);`,
  `ALTER TABLE "LossReports" ADD COLUMN IF NOT EXISTS "UnitCost" decimal(18, 4);`,
  `ALTER TABLE "LossReports" ADD COLUMN IF NOT EXISTS "TotalCost" decimal(18, 4);`,
  `ALTER TABLE "LossReports" ADD COLUMN IF NOT EXISTS "IncidentDate" timestamptz(6);`,
  `ALTER TABLE "LossReports" ADD COLUMN IF NOT EXISTS "DiscoveredBy" varchar(256);`,
];

export async function ensureInboundDetailColumns(): Promise<void> {
  if (checked) return;
  if (typeof (prisma as unknown as { $executeRawUnsafe?: unknown })?.$executeRawUnsafe !== "function") return;
  if (!pending) {
    pending = (async () => {
      try {
        for (const stmt of DDL_STATEMENTS) {
          await prisma.$executeRawUnsafe(stmt);
        }
      } catch (err) {
        console.warn("[INBOUND] Column ensure warning:", err);
      } finally {
        checked = true;
        pending = null;
      }
    })();
  }
  await pending;
}
