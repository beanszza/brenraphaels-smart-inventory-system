-- Additive migration for IMS AI Insights (safe: never touches existing IMS tables)

CREATE TABLE IF NOT EXISTS "AiInsightRuns" (
  "RunId" SERIAL PRIMARY KEY,
  "CreatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  "PeriodDays" INTEGER NOT NULL,
  "EnoughData" BOOLEAN NOT NULL DEFAULT FALSE,
  "Summary" TEXT,
  "Confidence" VARCHAR(16),
  "Model" VARCHAR(128),
  "Stats" JSONB NOT NULL,
  "Insights" JSONB NOT NULL,
  "FactsJson" JSONB NOT NULL
);

CREATE INDEX IF NOT EXISTS "IX_AiInsightRuns_PeriodDays_CreatedAt"
  ON "AiInsightRuns" ("PeriodDays", "CreatedAt" DESC);

CREATE TABLE IF NOT EXISTS "AiInsightFeedback" (
  "FeedbackId" SERIAL PRIMARY KEY,
  "RunId" INTEGER NOT NULL,
  "InsightKey" VARCHAR(192) NOT NULL,
  "StaffId" VARCHAR(128) NOT NULL,
  "StaffName" VARCHAR(256) NOT NULL DEFAULT '',
  "Helpful" BOOLEAN,
  "Dismissed" BOOLEAN NOT NULL DEFAULT FALSE,
  "SeenNums" JSONB,
  "UpdatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS "UQ_AiInsightFeedback_StaffId_InsightKey"
  ON "AiInsightFeedback" ("StaffId", "InsightKey");

CREATE INDEX IF NOT EXISTS "IX_AiInsightFeedback_RunId"
  ON "AiInsightFeedback" ("RunId");

CREATE TABLE IF NOT EXISTS "AiAdvisorUsage" (
  "UsageId" SERIAL PRIMARY KEY,
  "StaffId" VARCHAR(128) NOT NULL,
  "DayKey" VARCHAR(16) NOT NULL,
  "Count" INTEGER NOT NULL DEFAULT 0,
  "UpdatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS "UQ_AiAdvisorUsage_StaffId_DayKey"
  ON "AiAdvisorUsage" ("StaffId", "DayKey");
