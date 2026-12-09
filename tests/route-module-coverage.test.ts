/// <reference types="vite/client" />
import { expect, it } from "vitest";

// Business Modules use guarded server actions. Only Portal session plumbing
// and authorized external inter-service integration routes (POS / SCMS)
// should expose HTTP handlers; each handler undergoes authorization review.
const routes = import.meta.glob("../app/**/route.{ts,tsx,js,jsx}");

it("only Portal plumbing remains as route handlers", () => {
  expect(Object.keys(routes).sort()).toEqual([
    "../app/api/StockTransfers/[transferId]/status/route.ts",
    "../app/api/ai-insights/chat/route.ts",
    "../app/api/ai-insights/cron/route.ts",
    "../app/api/ai-insights/evidence/route.ts",
    "../app/api/ai-insights/route.ts",
    "../app/api/health/route.ts",
    "../app/api/inventory/low-stock-digest/cron/route.ts",
    "../app/api/portal/callback/route.ts",
    "../app/api/portal/login/route.ts",
    "../app/api/portal/logout/route.ts",
    "../app/api/portal/systems/route.ts",
    "../app/api/pos/locations/sync/route.ts",
    "../app/api/pos/stock-requests/[requestId]/cancel/route.ts",
    "../app/api/pos/stock-requests/route.ts",
    "../app/api/scms/locations/sync/route.ts",
    "../app/api/scms/transfers/[transferId]/receive-confirmation/route.ts",
    "../app/api/shop/inventory/route.ts",
    "../app/api/shop/lots/route.ts",
    "../app/api/shop/products/route.ts",
    "../app/api/shop/stock/route.ts",
    "../app/api/shop/write-offs/route.ts",
  ]);
});
