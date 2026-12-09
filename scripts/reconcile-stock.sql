-- ============================================================================
-- api-sims Stock Reconciliation & Invariant Verification Query
-- Run against PostgreSQL / Neon to verify inventory integrity before defense.
-- ============================================================================

-- 1. Check for any negative stock or invalid reservation state on InventoryLots
SELECT
  'NEGATIVE_OR_OVER_RESERVED_LOT' AS check_name,
  "LotId",
  "LotCode",
  "ItemId",
  "LocationId",
  "QuantityRemaining",
  "ReservedQuantity",
  "Status"
FROM "InventoryLots"
WHERE "QuantityRemaining" < 0
   OR "ReservedQuantity" < 0
   OR "ReservedQuantity" > "QuantityRemaining";

-- 2. Check for any negative CurrentStock on Inventories
SELECT
  'NEGATIVE_INVENTORY_BALANCE' AS check_name,
  "InventoryId",
  "ItemId",
  "LocationId",
  "CurrentStock"
FROM "Inventories"
WHERE "CurrentStock" < 0;

-- 3. Check for expired lots still marked Available / Active with positive remaining qty
SELECT
  'EXPIRED_LOT_STILL_AVAILABLE' AS check_name,
  "LotId",
  "LotCode",
  "ItemId",
  "LocationId",
  "ExpiryDate",
  "QuantityRemaining",
  "Status"
FROM "InventoryLots"
WHERE "ExpiryDate" IS NOT NULL
  AND "ExpiryDate" <= NOW()
  AND "QuantityRemaining" > 0
  AND "Status" IN ('Available', 'Active');

-- 4. Compare SUM(InventoryLots.QuantityRemaining) vs Inventories.CurrentStock per (ItemId, LocationId)
WITH lot_totals AS (
  SELECT
    "ItemId",
    "LocationId",
    COALESCE(SUM("QuantityRemaining"), 0) AS lot_sum
  FROM "InventoryLots"
  WHERE "Status" NOT IN ('Disposed', 'Cancelled')
  GROUP BY "ItemId", "LocationId"
),
inv_totals AS (
  SELECT
    "ItemId",
    "LocationId",
    COALESCE("CurrentStock", 0) AS balance_qty
  FROM "Inventories"
)
SELECT
  'LOT_VS_BALANCE_MISMATCH' AS check_name,
  COALESCE(l."ItemId", i."ItemId") AS "ItemId",
  COALESCE(l."LocationId", i."LocationId") AS "LocationId",
  COALESCE(l.lot_sum, 0) AS lot_sum,
  COALESCE(i.balance_qty, 0) AS balance_qty,
  COALESCE(l.lot_sum, 0) - COALESCE(i.balance_qty, 0) AS diff
FROM lot_totals l
FULL OUTER JOIN inv_totals i
  ON l."ItemId" = i."ItemId" AND l."LocationId" = i."LocationId"
WHERE ABS(COALESCE(l.lot_sum, 0) - COALESCE(i.balance_qty, 0)) > 0.001
ORDER BY ABS(COALESCE(l.lot_sum, 0) - COALESCE(i.balance_qty, 0)) DESC;

-- 5. Compare SUM(StockLedgers.Quantity) vs SUM(InventoryLots.QuantityRemaining) per (ItemId, LocationId)
WITH ledger_totals AS (
  SELECT
    "ItemId",
    "LocationId",
    COALESCE(SUM("Quantity"), 0) AS ledger_net
  FROM "StockLedgers"
  GROUP BY "ItemId", "LocationId"
),
lot_totals AS (
  SELECT
    "ItemId",
    "LocationId",
    COALESCE(SUM("QuantityRemaining"), 0) AS lot_sum
  FROM "InventoryLots"
  GROUP BY "ItemId", "LocationId"
)
SELECT
  'LEDGER_VS_LOT_MISMATCH' AS check_name,
  COALESCE(g."ItemId", l."ItemId") AS "ItemId",
  COALESCE(g."LocationId", l."LocationId") AS "LocationId",
  COALESCE(g.ledger_net, 0) AS ledger_net,
  COALESCE(l.lot_sum, 0) AS lot_sum,
  COALESCE(g.ledger_net, 0) - COALESCE(l.lot_sum, 0) AS diff
FROM ledger_totals g
FULL OUTER JOIN lot_totals l
  ON g."ItemId" = l."ItemId" AND g."LocationId" = l."LocationId"
WHERE ABS(COALESCE(g.ledger_net, 0) - COALESCE(l.lot_sum, 0)) > 0.001
ORDER BY ABS(COALESCE(g.ledger_net, 0) - COALESCE(l.lot_sum, 0)) DESC;
