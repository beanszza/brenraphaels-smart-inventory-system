-- Write-offs opened by another system (CREOMS refunded Returns) carry the caller's reference,
-- so a repeated call returns the same Stock Write-Off. Additive; safe to run more than once.
ALTER TABLE "StockWriteOffs" ADD COLUMN IF NOT EXISTS "SourceRef" varchar(160);
CREATE UNIQUE INDEX IF NOT EXISTS "UX_StockWriteOffs_SourceRef" ON "StockWriteOffs"("SourceRef");
