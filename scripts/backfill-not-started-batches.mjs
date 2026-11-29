// One-time fix for requests issued before batches were created at material issuance.
// Finds "Materials Issued" requests with no live batch and gives each a "Not Started" batch,
// so the Head Cook can start it from Production Tracking.
//
//   BACKFILL_DATABASE_URL=<url> node scripts/backfill-not-started-batches.mjs           (dry run: list only)
//   BACKFILL_DATABASE_URL=<url> node scripts/backfill-not-started-batches.mjs --apply   (create the batches)
//
// The URL is read only from BACKFILL_DATABASE_URL so the target database is always named explicitly.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";
import { PrismaClient } from "@prisma/client";

const root = fileURLToPath(new URL("..", import.meta.url));
const jiti = createJiti(import.meta.url, { alias: { "@": root } });
const { createBatchForRequest, BATCH_SOURCE_INCLUDE } = await jiti.import("../lib/production/production-batches.ts");

const url = process.env.BACKFILL_DATABASE_URL;
assert.ok(url, "Set BACKFILL_DATABASE_URL to the database to fix");
const apply = process.argv.includes("--apply");
const db = new PrismaClient({ datasources: { db: { url } } });

try {
  const waiting = await db.productionRequests.findMany({
    where: {
      Status: "Materials Issued",
      ProductionBatches: { none: { Status: { notIn: ["Cancelled", "Rejected"] } } },
    },
    select: { ProdReqId: true, ReqNumber: true },
    orderBy: { ProdReqId: "asc" },
  });
  console.log(`${waiting.length} issued request(s) without a batch${waiting.length ? ": " + waiting.map((r) => r.ReqNumber).join(", ") : ""}`);
  if (!apply) {
    if (waiting.length) console.log("Dry run only. Re-run with --apply to create their Not Started batches.");
  } else {
    for (const { ProdReqId, ReqNumber } of waiting) {
      const batch = await db.$transaction(async (tx) => {
        const prodReq = await tx.productionRequests.findUnique({ where: { ProdReqId }, include: BATCH_SOURCE_INCLUDE });
        return createBatchForRequest(tx, prodReq, { notes: `Created from Request ${ReqNumber}` });
      }, { isolationLevel: "Serializable" });
      console.log(`${ReqNumber} -> ${batch.BatchNumber} (Not Started)`);
    }
  }
} finally {
  await db.$disconnect();
}
