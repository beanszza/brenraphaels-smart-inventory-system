import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { AuditEventInput } from "@/lib/gateway/audit";
import {
  cleanSupplierRow,
  validateSupplierFields,
  cleanSupplyRow,
  validateSupplyImportFields,
} from "@/lib/resources/supplier-validation";
import {
  parseSupplierSpreadsheet,
  parseSupplySpreadsheet,
  buildSkippedRowsCsv,
} from "@/lib/resources/supplier-import-parser";
import {
  importSuppliersFromFile,
  importSuppliesFromFile,
} from "@/lib/resources-suppliers/import-actions";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-return-to": "/resources-suppliers" }),
  cookies: async () => ({ get: () => ({ value: "opaque-session" }) }),
}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const audit = vi.hoisted(() => ({ events: [] as AuditEventInput[] }));
vi.mock("@/lib/gateway/audit", () => ({
  WRITE_TIMEOUT_MS: 3000,
  gatewayPort: {
    writeAudit: async (event: AuditEventInput) => {
      audit.events.push(event);
    },
    listAudit: async () => [],
  },
}));

const db = vi.hoisted(() => ({
  $transaction: vi.fn(),
  suppliers: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn() },
  items: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn() },
  categories: { findMany: vi.fn() },
  unitOfMeasures: { findMany: vi.fn() },
  documentSequences: { upsert: vi.fn(), update: vi.fn() },
  supplierItems: { createMany: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

const FIXTURES = join(process.cwd(), "tests", "fixtures");

function loadFixtureFile(name: string): File {
  const buf = readFileSync(join(FIXTURES, name));
  const type = name.endsWith(".xlsx")
    ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    : "text/csv";
  return new File([buf], name, { type });
}

describe("Data cleaning & validation", () => {
  it("cleans spaces, casing, phone formatting, email domain typos, website protocol, and formula prefixes", () => {
    const { cleaned, changes } = cleanSupplierRow({
      companyName: "  =ACME   FOODS   CORP  ",
      contactPerson: "jOHN   sMITH",
      email: "  John.Smith@GMIAL.COM ",
      phone: "(0917) 555-1234",
      address: "  123  Main St ,  Makati ",
      website: "www.acmefoods.ph",
    });

    expect(cleaned).toEqual({
      companyName: "Acme Foods Corp",
      contactPerson: "John Smith",
      email: "john.smith@gmail.com",
      phone: "0917 555-1234",
      address: "123 Main St, Makati",
      website: "https://www.acmefoods.ph",
    });
    expect(changes.length).toBeGreaterThanOrEqual(5);
    expect(validateSupplierFields(cleaned).valid).toBe(true);
  });

  it("preserves leading zero in phone numbers", () => {
    const { cleaned } = cleanSupplierRow({
      companyName: "Zero Phone Co",
      contactPerson: "Ana Cruz",
      email: "ana@zerophone.ph",
      phone: "09171234567",
      address: "Manila",
    });
    expect(cleaned.phone).toBe("09171234567");
    expect(validateSupplierFields(cleaned).valid).toBe(true);
  });

  it("flags missing required supplier fields and invalid values", () => {
    const res = validateSupplierFields({
      companyName: "",
      contactPerson: "John123",
      email: "not-an-email",
      phone: "123",
      address: "",
    });
    expect(res.valid).toBe(false);
    expect(res.hasMissingRequired).toBe(true);
    expect(res.errors.length).toBe(5);
  });

  it("cleans and validates supply rows including comma-formatted stock numbers", () => {
    const { cleaned, changes } = cleanSupplyRow({
      itemName: "  organic   ube   powder ",
      category: "Ingredients",
      uom: "kg",
      minStock: "1,000",
      maxStock: "5,000",
      suppliers: "Baguio Harvest Farms; Cebu Sweet Mills",
    });
    expect(cleaned.itemName).toBe("Organic Ube Powder");
    expect(cleaned.minStock).toBe(1000);
    expect(cleaned.maxStock).toBe(5000);
    expect(cleaned.supplierNames).toEqual(["Baguio Harvest Farms", "Cebu Sweet Mills"]);
    expect(changes.length).toBeGreaterThan(0);
    expect(validateSupplyImportFields(cleaned).valid).toBe(true);
  });
});

describe("Spreadsheet parser security & edge cases", () => {
  it("parses valid XLSX and CSV fixtures with leading zeros preserved", async () => {
    const xlsxBytes = new Uint8Array(readFileSync(join(FIXTURES, "suppliers-valid.xlsx")));
    const xlsxParsed = await parseSupplierSpreadsheet(xlsxBytes, "suppliers-valid.xlsx");
    expect(xlsxParsed.ok).toBe(true);
    if (xlsxParsed.ok) {
      expect(xlsxParsed.rows).toHaveLength(5);
      expect(xlsxParsed.rows[0].fields.phone).toBe("09171234561");
    }

    const csvBytes = new Uint8Array(readFileSync(join(FIXTURES, "suppliers-valid.csv")));
    const csvParsed = await parseSupplierSpreadsheet(csvBytes, "suppliers-valid.csv");
    expect(csvParsed.ok).toBe(true);
    if (csvParsed.ok) {
      expect(csvParsed.rows).toHaveLength(5);
      expect(csvParsed.rows[0].fields.phone).toBe("09171234561");
    }
  });

  it("rejects a PDF renamed to .csv", async () => {
    const fakePdf = new TextEncoder().encode("%PDF-1.4\n%fake pdf content");
    const res = await parseSupplierSpreadsheet(fakePdf, "fake.csv");
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.message).toMatch(/Invalid CSV/i);
  });

  it("rejects an empty file and wrong headers", async () => {
    const empty = await parseSupplierSpreadsheet(new Uint8Array(0), "empty.csv");
    expect(empty.ok).toBe(false);

    const wrongHeaders = new TextEncoder().encode("Foo,Bar,Baz\n1,2,3");
    const bad = await parseSupplierSpreadsheet(wrongHeaders, "bad.csv");
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.message).toMatch(/No recognizable supplier columns/i);
  });

  it("neutralizes formula prefixes when exporting skipped rows CSV", () => {
    const csv = buildSkippedRowsCsv(["Company Name"], [
      {
        rowNumber: 2,
        label: "Bad",
        reason: "Invalid email",
        category: "invalid",
        raw: { "Company Name": "=CMD|'/C calc'!A0" },
      },
    ]);
    expect(csv).toContain("'=CMD");
  });
});

describe("Import server actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    audit.events.length = 0;
    vi.stubEnv("IMS_DEV_BYPASS", "false");
    vi.stubEnv("PORTAL_URL", "https://portal.test");
    vi.stubEnv("PORTAL_SYSTEM_SECRET", "test-secret");
    vi.stubGlobal("fetch", async () =>
      Response.json({
        active: true,
        user_id: "staff-1",
        system: "IMS",
        module: "Resources & Suppliers",
        staff: { name: "Ada Santos", username: "ada", email: "ada@example.com", role: "IMS Manager" },
      })
    );
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("imports mixed supplier XLSX: cleans valid rows, skips duplicates/missing/invalid, and logs audit", async () => {
    db.suppliers.findMany.mockResolvedValueOnce([
      { CompanyName: "Existing Corp", Email: "existing@corp.ph" },
    ]);

    const createdRecords: unknown[] = [];
    db.$transaction.mockImplementationOnce(async (cb) =>
      cb({
        suppliers: {
          findFirst: async () => ({ SupplierCode: "SUP-2026-0010" }),
          create: async ({ data }: { data: unknown }) => {
            createdRecords.push(data);
            return data;
          },
        },
        documentSequences: {
          upsert: async () => ({ LastNumber: 12 }),
          update: async () => ({ LastNumber: 12 }),
        },
      })
    );

    const formData = new FormData();
    formData.append("file", loadFixtureFile("suppliers-mixed.xlsx"));

    const result = await importSuppliersFromFile(formData);
    expect(result.success).toBe(true);
    expect(result.totalRows).toBe(5);
    expect(result.addedCount).toBe(2);
    expect(result.skippedCount).toBe(3);
    expect(result.cleanedCount).toBe(1);
    expect(result.duplicateCount).toBe(1);
    expect(createdRecords).toHaveLength(2);
    expect(createdRecords[0]).toMatchObject({
      CompanyName: "Northern Ube Farms",
      ContactPerson: "Ana Reyes",
      Email: "ana@gmail.com",
      Website: "https://northernube.ph",
    });
    expect(audit.events).toHaveLength(1);
    expect(result.skippedCsv).toContain("Row Number,Reason");
  });

  it("skips suppliers already in the database", async () => {
    db.suppliers.findMany.mockResolvedValueOnce([
      { CompanyName: "Baguio Harvest Farms", Email: "orders@baguioharvest.ph" },
      { CompanyName: "Cebu Sweet Mills", Email: "sales@cebusweet.ph" },
      { CompanyName: "Davao Cacao Traders", Email: "elena@davaocacao.ph" },
      { CompanyName: "Laguna Dairy Cooperative", Email: "info@lagunadairy.ph" },
      { CompanyName: "Pampanga Packaging Corp", Email: "liza@pampangapack.ph" },
    ]);

    const formData = new FormData();
    formData.append("file", loadFixtureFile("suppliers-valid.csv"));

    const result = await importSuppliersFromFile(formData);
    expect(result.success).toBe(true);
    expect(result.addedCount).toBe(0);
    expect(result.skippedCount).toBe(5);
    expect(result.duplicateCount).toBe(5);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("imports mixed supply XLSX: resolves categories/UOMs/suppliers, cleans data, skips bad rows", async () => {
    db.categories.findMany.mockResolvedValueOnce([
      { CategoryId: 1, CategoryName: "Ingredients", Description: "" },
      { CategoryId: 2, CategoryName: "Tools and Supplies", Description: "" },
    ]);
    db.unitOfMeasures.findMany.mockResolvedValueOnce([
      { UomId: 1, Name: "Kilogram", Abbreviation: "kg", Code: "kg" },
      { UomId: 2, Name: "Piece", Abbreviation: "pcs", Code: "pcs" },
    ]);
    db.suppliers.findMany.mockResolvedValueOnce([
      { SupplierId: 10, CompanyName: "Baguio Harvest Farms", SupplierCode: "SUP-2026-0001" },
      { SupplierId: 11, CompanyName: "Pampanga Packaging Corp", SupplierCode: "SUP-2026-0005" },
      { SupplierId: 12, CompanyName: "Cebu Sweet Mills", SupplierCode: "SUP-2026-0002" },
    ]);
    db.items.findMany.mockResolvedValueOnce([]);

    const createdItems: unknown[] = [];
    const createdLinks: unknown[] = [];
    db.$transaction.mockImplementationOnce(async (cb) =>
      cb({
        items: {
          findFirst: async () => null,
          create: async ({ data }: { data: { ItemName: string } }) => {
            createdItems.push(data);
            return { ItemId: createdItems.length, ...data };
          },
        },
        documentSequences: {
          upsert: async () => ({ LastNumber: 2 }),
          update: async () => ({ LastNumber: 2 }),
        },
        supplierItems: {
          createMany: async ({ data }: { data: unknown[] }) => {
            createdLinks.push(...data);
          },
        },
      })
    );

    const formData = new FormData();
    formData.append("file", loadFixtureFile("supplies-mixed.xlsx"));

    const result = await importSuppliesFromFile(formData);
    expect(result.success).toBe(true);
    expect(result.totalRows).toBe(6);
    expect(result.addedCount).toBe(2); // Organic Ube Powder + Glass Jar Lid
    expect(result.skippedCount).toBe(4); // duplicate + digits in name + missing supplier + inverted stock
    expect(result.duplicateCount).toBe(1);
    expect(createdItems).toHaveLength(2);
    expect(createdLinks).toHaveLength(2);
    expect(audit.events).toHaveLength(1);
  });
});
