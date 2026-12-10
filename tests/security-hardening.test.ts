import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { posTransferStatus, posTransferWhere } from "@/lib/stock-transfer/pos-transfer-lookup";
import { isInternalDbError } from "@/lib/safe-error";

const db = vi.hoisted(() => ({
  findFirst: vi.fn(),
  update: vi.fn(),
  updateMany: vi.fn(),
  requestUpdate: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    stockTransfers: { findFirst: db.findFirst, update: db.update, updateMany: db.updateMany },
    stockTransferRequests: { update: db.requestUpdate },
  },
}));
vi.mock("@/lib/stock-transfer/ensure-branch-request-tables", () => ({
  ensureBranchRequestColumns: async () => {},
}));

const POS_KEY = "test-pos-service-key-00000000000000000000000000000000";

function statusRequest(id: string, body: unknown) {
  return new NextRequest(`https://localhost:3003/api/StockTransfers/${id}/status`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${POS_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POS transfer lookup", () => {
  it("never puts a match-everything {} into the OR list", () => {
    const where = posTransferWhere("UNKNOWN-XYZ");
    expect(where.OR).toHaveLength(2);
    expect(where.OR).not.toContainEqual({});
  });

  it("adds the numeric TransferId only for a real positive id", () => {
    expect(posTransferWhere("42").OR).toContainEqual({ TransferId: 42 });
    expect(posTransferWhere("0").OR).toHaveLength(2);
    expect(posTransferWhere("-3").OR).toHaveLength(2);
    expect(posTransferWhere("1e3").OR).toHaveLength(2);
  });

  it("defaults the status to Completed and refuses non-text or oversized statuses", () => {
    expect(posTransferStatus({})).toBe("Completed");
    expect(posTransferStatus(null)).toBe("Completed");
    expect(posTransferStatus({ status: "Received" })).toBe("Received");
    expect(posTransferStatus({ status: 5 })).toBeNull();
    expect(posTransferStatus({ status: "x".repeat(51) })).toBeNull();
  });
});

describe("PUT /api/StockTransfers/[transferId]/status", () => {
  beforeEach(() => {
    vi.stubEnv("SCMS_API_KEY", POS_KEY);
    vi.stubEnv("SCMS_SERVICE_KEY", "");
    vi.stubEnv("POS_API_KEY", "");
    Object.values(db).forEach((fn) => fn.mockReset());
  });
  afterEach(() => vi.unstubAllEnvs());

  it("returns 404 for an unknown transfer and updates nothing", async () => {
    db.findFirst.mockResolvedValue(null);
    const { PUT } = await import("@/app/api/StockTransfers/[transferId]/status/route");
    const res = await PUT(statusRequest("UNKNOWN-XYZ", { status: "Completed" }), {
      params: Promise.resolve({ transferId: "UNKNOWN-XYZ" }),
    });
    expect(res.status).toBe(404);
    expect(db.findFirst.mock.calls[0][0].where.OR).not.toContainEqual({});
    expect(db.update).not.toHaveBeenCalled();
  });

  it("refuses an invalid status with 400", async () => {
    const { PUT } = await import("@/app/api/StockTransfers/[transferId]/status/route");
    const res = await PUT(statusRequest("TR-1", { status: { evil: true } }), {
      params: Promise.resolve({ transferId: "TR-1" }),
    });
    expect(res.status).toBe(400);
    expect(db.update).not.toHaveBeenCalled();
  });

  it("hides internal database errors from POS", async () => {
    db.findFirst.mockRejectedValue(new Error("Invalid `prisma.stockTransfers.findFirst()` invocation: column \"Secret\""));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { PUT } = await import("@/app/api/StockTransfers/[transferId]/status/route");
    const res = await PUT(statusRequest("TR-1", {}), { params: Promise.resolve({ transferId: "TR-1" }) });
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.message).toBe("Internal server error.");
  });
});

describe("isInternalDbError", () => {
  it("flags Prisma and SQL errors", () => {
    const known = Object.assign(new Error("Unique constraint failed on the fields: (`TransferNumber`)"), {
      name: "PrismaClientKnownRequestError",
    });
    expect(isInternalDbError(known)).toBe(true);
    expect(isInternalDbError(new Error("Invalid `prisma.x.update()` invocation"))).toBe(true);
    expect(isInternalDbError(new Error("Transaction closed"))).toBe(true);
  });

  it("keeps friendly user-facing messages", () => {
    expect(isInternalDbError(new Error("Production data could not be loaded. Please retry."))).toBe(false);
    expect(isInternalDbError(new Error("Enter a valid date."))).toBe(false);
    expect(isInternalDbError(null)).toBe(false);
  });
});
