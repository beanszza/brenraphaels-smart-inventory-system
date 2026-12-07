-- Additive nullable columns for Discrepancy auto-resolution, Return to Supplier logistics, and Loss Report details.
-- Safe to run multiple times.
ALTER TABLE "Discrepancies" ADD COLUMN IF NOT EXISTS "FulfilledByGrnId" integer;

ALTER TABLE "ReturnToVendors" ADD COLUMN IF NOT EXISTS "DriverName" varchar(256);
ALTER TABLE "ReturnToVendors" ADD COLUMN IF NOT EXISTS "DriverContact" varchar(64);
ALTER TABLE "ReturnToVendors" ADD COLUMN IF NOT EXISTS "VehiclePlateNumber" varchar(64);
ALTER TABLE "ReturnToVendors" ADD COLUMN IF NOT EXISTS "Carrier" varchar(128);
ALTER TABLE "ReturnToVendors" ADD COLUMN IF NOT EXISTS "TrackingNumber" varchar(128);
ALTER TABLE "ReturnToVendors" ADD COLUMN IF NOT EXISTS "ScheduledPickupDate" timestamptz(6);

ALTER TABLE "LossReports" ADD COLUMN IF NOT EXISTS "LossCategory" varchar(128);
ALTER TABLE "LossReports" ADD COLUMN IF NOT EXISTS "UnitCost" decimal(18, 4);
ALTER TABLE "LossReports" ADD COLUMN IF NOT EXISTS "TotalCost" decimal(18, 4);
ALTER TABLE "LossReports" ADD COLUMN IF NOT EXISTS "IncidentDate" timestamptz(6);
ALTER TABLE "LossReports" ADD COLUMN IF NOT EXISTS "DiscoveredBy" varchar(256);
