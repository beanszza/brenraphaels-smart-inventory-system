import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import ExcelJS from "exceljs";

const FIXTURES_DIR = join(process.cwd(), "tests", "fixtures");
mkdirSync(FIXTURES_DIR, { recursive: true });

async function writeXlsx(filename, headers, rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Sheet1");
  ws.addRow(headers);
  for (const row of rows) {
    const added = ws.addRow(row);
    // Keep text cells as strings so leading zeros in phones remain exact
    added.eachCell((cell) => {
      if (typeof cell.value === "string") {
        cell.numFmt = "@";
      }
    });
  }
  await wb.xlsx.writeFile(join(FIXTURES_DIR, filename));
}

function writeCsv(filename, headers, rows) {
  const escape = (val) => {
    const s = String(val ?? "");
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [headers.map(escape).join(","), ...rows.map((r) => r.map(escape).join(","))];
  writeFileSync(join(FIXTURES_DIR, filename), lines.join("\r\n"), "utf8");
}

const SUPPLIER_HEADERS = ["Company Name", "Contact Person", "Email", "Phone", "Address", "Website"];

const VALID_SUPPLIERS = [
  ["Baguio Harvest Farms", "Maria Santos", "orders@baguioharvest.ph", "09171234561", "12 Session Rd, Baguio City", "https://baguioharvest.ph"],
  ["Cebu Sweet Mills", "Jose Reyes", "sales@cebusweet.ph", "+639181234562", "45 Osmena Blvd, Cebu City", "https://cebusweet.ph"],
  ["Davao Cacao Traders", "Elena Cruz", "elena@davaocacao.ph", "09191234563", "88 Roxas Ave, Davao City", ""],
  ["Laguna Dairy Cooperative", "Ramon Bautista", "info@lagunadairy.ph", "09201234564", "15 National Hwy, Sta Rosa, Laguna", "https://lagunadairy.ph"],
  ["Pampanga Packaging Corp", "Liza Mendoza", "liza@pampangapack.ph", "+639211234565", "7 McArthur Hwy, San Fernando", "https://pampangapack.ph"],
];

await writeXlsx("suppliers-valid.xlsx", SUPPLIER_HEADERS, VALID_SUPPLIERS);
writeCsv("suppliers-valid.csv", SUPPLIER_HEADERS, VALID_SUPPLIERS);

// Missing required fields
writeCsv("suppliers-missing.csv", SUPPLIER_HEADERS, [
  ["", "Juan Dela Cruz", "juan@alpha.ph", "09171112222", "Makati City", ""],
  ["Beta Ingredients", "", "beta@beta.ph", "09171112223", "Pasig City", ""],
  ["Gamma Packaging", "Ana Lim", "", "09171112224", "Quezon City", ""],
  ["Delta Cold Chain", "Pedro Tan", "pedro@delta.ph", "", "Taguig City", ""],
  ["Epsilon Mills", "Rosa Go", "rosa@epsilon.ph", "09171112225", "", ""],
  ["Zeta Foods", "Marco Villa", "marco@zeta.ph", "09171112226", "Mandaluyong City", "https://zeta.ph"],
]);

// Dirty data that should be cleaned automatically and saved
await writeXlsx("suppliers-dirty.xlsx", SUPPLIER_HEADERS, [
  ["  ACME   FOODS   CORP  ", "jOHN   sMITH", "  John.Smith@GMIAL.COM ", "(0917) 555-1234", "  123  Main St ,  Makati ", "www.acmefoods.ph"],
  ["manila spice house", "MARIA CLARA", "maria@yaho.com", "0918.444.5678", "456 Taft Ave, Manila", "manilaspice.com"],
  ["=Summit Grains", "@Carlo Reyes", "carlo@outlok.com", "0919 333 9876", "789 Shaw Blvd, Pasig", ""],
]);

// Duplicates inside the file (company name + email)
writeCsv("suppliers-duplicates.csv", SUPPLIER_HEADERS, [
  ["Pacific Flour Co", "Luis Vega", "luis@pacificflour.ph", "09172223331", "10 Port Area, Manila", "https://pacificflour.ph"],
  ["pacific flour co", "Luis Vega", "sales@pacificflour.ph", "09172223332", "10 Port Area, Manila", ""],
  ["Island Sugar Co", "Nina Flores", "luis@pacificflour.ph", "09172223333", "20 Iloilo City", ""],
  ["Highland Salt Supply", "Marco Diaz", "marco@highlandsalt.ph", "09172223334", "30 Pangasinan", ""],
]);

// Mixed realistic file (valid + dirty + duplicates + missing + invalid)
await writeXlsx("suppliers-mixed.xlsx", SUPPLIER_HEADERS, [
  ["  NORTHERN   UBE   FARMS ", "ana   reyes", "ana@gamil.com", "(0917) 888-0001", "11 La Trinidad, Benguet", "northernube.ph"],
  ["Northern Ube Farms", "Ana Reyes", "ana2@gmail.com", "09178880002", "11 La Trinidad, Benguet", ""],
  ["Incomplete Supplier", "No Email Person", "", "09178880003", "Cavite City", ""],
  ["Bad Contact Co", "John123 Smith", "john@badcontact.ph", "09178880004", "Pasay City", ""],
  ["Clean Packaging Inc", "Grace Aquino", "grace@cleanpack.ph", "09178880005", "88 Ortigas Ave, Pasig", "https://cleanpack.ph"],
]);

// Supply fixtures
const SUPPLY_HEADERS = ["Supply Name", "Category", "Unit of Measurement", "Min Stock", "Max Stock", "Suppliers"];

await writeXlsx("supplies-mixed.xlsx", SUPPLY_HEADERS, [
  ["  organic   ube   powder ", "Ingredients", "kg", "10", "100", "Baguio Harvest Farms"],
  ["Organic Ube Powder", "Ingredients", "kg", "5", "50", "Baguio Harvest Farms"],
  ["Glass Jar Lid", "Tools & Supplies", "pcs", "1,000", "5,000", "Pampanga Packaging Corp"],
  ["Sugar123 Invalid", "Ingredients", "kg", "10", "50", "Cebu Sweet Mills"],
  ["Missing Supplier Item", "Ingredients", "kg", "10", "50", ""],
  ["Inverted Stock Item", "Ingredients", "kg", "200", "50", "Cebu Sweet Mills"],
]);

writeCsv("supplies-valid.csv", SUPPLY_HEADERS, [
  ["Purple Yam Puree", "Ingredients", "kg", "20", "200", "Baguio Harvest Farms"],
  ["Refined Cane Sugar", "Ingredients", "kg", "50", "500", "Cebu Sweet Mills"],
  ["Corrugated Shipping Box", "Tools & Supplies", "box", "30", "300", "Pampanga Packaging Corp"],
]);

console.log(`Generated fixtures in ${FIXTURES_DIR}`);
