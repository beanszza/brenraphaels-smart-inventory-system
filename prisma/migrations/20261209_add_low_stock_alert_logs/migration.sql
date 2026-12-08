-- Additive migration: track daily low-stock email alerts to prevent duplicate spam per Manila day.

CREATE TABLE IF NOT EXISTS "LowStockAlertLogs" (
  "AlertKey" TEXT NOT NULL,
  "AlertDate" VARCHAR(10) NOT NULL,
  "Kind" VARCHAR(16) NOT NULL,
  "SentAt" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT "PK_LowStockAlertLogs" PRIMARY KEY ("AlertKey", "AlertDate")
);
