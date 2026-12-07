-- Additive migration for Production Retention Samples (safe: defaults to 0, never touches existing stock)

ALTER TABLE "ProductionBatches"
  ADD COLUMN IF NOT EXISTS "RetentionQuantity" DECIMAL(18, 3) NOT NULL DEFAULT 0;

ALTER TABLE "InventoryLots"
  ADD COLUMN IF NOT EXISTS "RetentionQuantity" DECIMAL(18, 3) NOT NULL DEFAULT 0;

ALTER TABLE "InventoryLots"
  ADD COLUMN IF NOT EXISTS "RetentionReservedQuantity" DECIMAL(18, 3) NOT NULL DEFAULT 0;

-- Partial index so the Retention inventory view only scans lots with retention > 0
CREATE INDEX IF NOT EXISTS "IX_InventoryLots_RetentionExpiry"
  ON "InventoryLots" ("ExpiryDate")
  WHERE "RetentionQuantity" > 0;
