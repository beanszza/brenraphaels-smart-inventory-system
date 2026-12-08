import ExcelJS from "exceljs";
import {
  MAX_IMPORT_FILE_BYTES,
  MAX_IMPORT_ROWS,
  type SupplierFieldsInput,
  type SupplyImportRawFields,
} from "./supplier-validation";
import type { ImportRowIssue } from "./import-types";

export interface ParsedSheetRow<T> {
  rowNumber: number;
  fields: T;
  raw: Record<string, string>;
}

export type ParseSheetResult<T> =
  | { ok: true; rows: ParsedSheetRow<T>[]; headers: string[] }
  | { ok: false; message: string };

const SUPPLIER_HEADER_ALIASES: Record<keyof SupplierFieldsInput, string[]> = {
  companyName: [
    "companyname",
    "company",
    "suppliername",
    "supplier",
    "vendorname",
    "vendor",
    "businessname",
    "name",
  ],
  contactPerson: [
    "contactperson",
    "contactname",
    "contact",
    "representative",
    "rep",
    "person",
  ],
  email: ["email", "emailaddress", "mail"],
  phone: [
    "phone",
    "phonenumber",
    "phoneno",
    "mobile",
    "mobilenumber",
    "mobileno",
    "contactnumber",
    "contactno",
    "tel",
    "telephone",
  ],
  address: ["address", "companyaddress", "businessaddress", "location"],
  website: ["website", "web", "url", "site", "homepage"],
};

const SUPPLY_HEADER_ALIASES: Record<keyof SupplyImportRawFields, string[]> = {
  itemName: [
    "supplyname",
    "itemname",
    "supply",
    "item",
    "name",
    "material",
    "materialname",
    "ingredient",
    "productname",
  ],
  category: ["category", "categoryname", "supplycategory", "type"],
  uom: ["uom", "unit", "unitofmeasurement", "unitofmeasure", "units", "measure"],
  minStock: [
    "minstock",
    "minstocklevel",
    "minimumstock",
    "minimumstocklevel",
    "min",
    "minlevel",
    "reorderlevel",
  ],
  maxStock: [
    "maxstock",
    "maxstocklevel",
    "maximumstock",
    "maximumstocklevel",
    "max",
    "maxlevel",
  ],
  suppliers: [
    "suppliers",
    "supplier",
    "linkedsuppliers",
    "linkedsupplier",
    "suppliername",
    "suppliernames",
    "vendor",
    "vendors",
  ],
};

function normalizeHeaderKey(header: string): string {
  return header
    .replace(/[\uFEFF\u200B-\u200D]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function getFileExtension(fileName: string): string {
  const lower = fileName.trim().toLowerCase();
  const dot = lower.lastIndexOf(".");
  return dot >= 0 ? lower.slice(dot) : "";
}

function hasPrefix(bytes: Uint8Array, prefix: number[]): boolean {
  if (bytes.length < prefix.length) return false;
  for (let i = 0; i < prefix.length; i++) {
    if (bytes[i] !== prefix[i]) return false;
  }
  return true;
}

function validateFileSignature(bytes: Uint8Array, ext: string): string | null {
  if (bytes.length === 0) {
    return "The uploaded file is empty.";
  }
  if (bytes.length > MAX_IMPORT_FILE_BYTES) {
    return "File exceeds the 5 MB size limit.";
  }

  const isZip = hasPrefix(bytes, [0x50, 0x4b, 0x03, 0x04]); // PK\x03\x04
  const isPdf = hasPrefix(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d]); // %PDF-
  const isPng = hasPrefix(bytes, [0x89, 0x50, 0x4e, 0x47]);
  const isJpg = hasPrefix(bytes, [0xff, 0xd8, 0xff]);

  if (ext === ".xlsx") {
    if (!isZip) {
      return "Invalid Excel file. Please upload a valid .xlsx spreadsheet.";
    }
    return null;
  }

  if (ext === ".csv") {
    if (isPdf || isZip || isPng || isJpg) {
      return "Invalid CSV file. The file contents do not match a plain CSV spreadsheet.";
    }
    // Check first 512 bytes for null bytes (binary file disguised as CSV)
    const probeLen = Math.min(bytes.length, 512);
    for (let i = 0; i < probeLen; i++) {
      if (bytes[i] === 0x00) {
        return "Invalid CSV file. Binary files cannot be imported as CSV.";
      }
    }
    return null;
  }

  return "Unsupported file type. Please upload an Excel (.xlsx) or CSV (.csv) file.";
}

/**
 * RFC-4180 compliant CSV parser that preserves all values as raw text (so leading zeros in phone numbers are never lost).
 */
export function parseCsvMatrix(text: string): string[][] {
  const input = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];

    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"' && field.length === 0) {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r") {
      if (input[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

function cellValueToString(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : "";
  }
  if (typeof value === "boolean") return value ? "true" : "false";
  if (value instanceof Date) return value.toISOString();

  if (typeof value === "object") {
    if ("richText" in value && Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text ?? "").join("");
    }
    if ("text" in value && typeof value.text === "string") {
      return value.text;
    }
    if ("hyperlink" in value && typeof value.hyperlink === "string") {
      return ("text" in value && typeof value.text === "string" && value.text) || value.hyperlink;
    }
    if ("result" in value) {
      const res = (value as { result?: ExcelJS.CellValue }).result;
      if (res !== undefined && res !== null) {
        return cellValueToString(res);
      }
    }
    if ("formula" in value && typeof value.formula === "string") {
      return `=${value.formula}`;
    }
  }

  return String(value);
}

async function parseXlsxMatrix(bytes: Uint8Array): Promise<string[][]> {
  const workbook = new ExcelJS.Workbook();
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);

  const sheet = workbook.worksheets.find((ws) => ws.rowCount > 0);
  if (!sheet) return [];

  const matrix: string[][] = [];
  const maxCol = Math.max(sheet.columnCount, 1);

  for (let r = 1; r <= sheet.rowCount; r++) {
    const excelRow = sheet.getRow(r);
    const values: string[] = [];
    for (let c = 1; c <= maxCol; c++) {
      const cell = excelRow.getCell(c);
      values.push(cellValueToString(cell.value));
    }
    matrix.push(values);
  }

  return matrix;
}

function resolveHeaderMap<K extends string>(
  headerRow: string[],
  aliases: Record<K, string[]>
): { map: Partial<Record<K, number>>; matchedCount: number; headerLabels: string[] } {
  const map: Partial<Record<K, number>> = {};
  const headerLabels = headerRow.map((h) => h.trim());
  let matchedCount = 0;

  for (let colIdx = 0; colIdx < headerLabels.length; colIdx++) {
    const key = normalizeHeaderKey(headerLabels[colIdx]);
    if (!key) continue;

    for (const field of Object.keys(aliases) as K[]) {
      if (map[field] !== undefined) continue;
      if (aliases[field].includes(key)) {
        map[field] = colIdx;
        matchedCount++;
        break;
      }
    }
  }

  return { map, matchedCount, headerLabels };
}

async function readSpreadsheetMatrix(
  bytes: Uint8Array,
  fileName: string
): Promise<{ ok: true; matrix: string[][] } | { ok: false; message: string }> {
  const ext = getFileExtension(fileName);
  const sigError = validateFileSignature(bytes, ext);
  if (sigError) return { ok: false, message: sigError };

  try {
    if (ext === ".csv") {
      const text = new TextDecoder("utf-8").decode(bytes);
      return { ok: true, matrix: parseCsvMatrix(text) };
    }
    const matrix = await parseXlsxMatrix(bytes);
    return { ok: true, matrix };
  } catch {
    return {
      ok: false,
      message: "Could not read the spreadsheet. Make sure the file is not corrupted or password-protected.",
    };
  }
}

export async function parseSupplierSpreadsheet(
  bytes: Uint8Array,
  fileName: string
): Promise<ParseSheetResult<SupplierFieldsInput>> {
  const read = await readSpreadsheetMatrix(bytes, fileName);
  if (!read.ok) return read;

  const { matrix } = read;
  const headerIdx = matrix.findIndex((r) => r.some((cell) => cell.trim() !== ""));
  if (headerIdx === -1) {
    return { ok: false, message: "The uploaded spreadsheet has no data." };
  }

  const { map, matchedCount, headerLabels } = resolveHeaderMap(matrix[headerIdx], SUPPLIER_HEADER_ALIASES);
  if (matchedCount === 0 || (map.companyName === undefined && map.email === undefined && map.contactPerson === undefined)) {
    return {
      ok: false,
      message:
        "No recognizable supplier columns found. Expected columns such as Company Name, Contact Person, Email, Phone, Address, and Website.",
    };
  }

  const rows: ParsedSheetRow<SupplierFieldsInput>[] = [];
  for (let i = headerIdx + 1; i < matrix.length; i++) {
    const cells = matrix[i];
    if (!cells || cells.every((c) => !c || c.trim() === "")) continue;

    const get = (k: keyof SupplierFieldsInput) => {
      const idx = map[k];
      return idx !== undefined ? (cells[idx] ?? "") : "";
    };

    const raw: Record<string, string> = {};
    for (let c = 0; c < headerLabels.length; c++) {
      const label = headerLabels[c] || `Column ${c + 1}`;
      raw[label] = cells[c] ?? "";
    }

    rows.push({
      rowNumber: i + 1,
      fields: {
        companyName: get("companyName"),
        contactPerson: get("contactPerson"),
        email: get("email"),
        phone: get("phone"),
        address: get("address"),
        website: get("website"),
      },
      raw,
    });

    if (rows.length > MAX_IMPORT_ROWS) {
      return {
        ok: false,
        message: `File exceeds the maximum limit of ${MAX_IMPORT_ROWS} rows per import.`,
      };
    }
  }

  if (rows.length === 0) {
    return { ok: false, message: "The spreadsheet only contains headers and no data rows." };
  }

  return { ok: true, rows, headers: headerLabels };
}

export async function parseSupplySpreadsheet(
  bytes: Uint8Array,
  fileName: string
): Promise<ParseSheetResult<SupplyImportRawFields>> {
  const read = await readSpreadsheetMatrix(bytes, fileName);
  if (!read.ok) return read;

  const { matrix } = read;
  const headerIdx = matrix.findIndex((r) => r.some((cell) => cell.trim() !== ""));
  if (headerIdx === -1) {
    return { ok: false, message: "The uploaded spreadsheet has no data." };
  }

  const { map, matchedCount, headerLabels } = resolveHeaderMap(matrix[headerIdx], SUPPLY_HEADER_ALIASES);
  if (matchedCount === 0 || (map.itemName === undefined && map.category === undefined && map.uom === undefined)) {
    return {
      ok: false,
      message:
        "No recognizable supply columns found. Expected columns such as Supply Name, Category, Unit of Measurement, Min Stock, Max Stock, and Suppliers.",
    };
  }

  const rows: ParsedSheetRow<SupplyImportRawFields>[] = [];
  for (let i = headerIdx + 1; i < matrix.length; i++) {
    const cells = matrix[i];
    if (!cells || cells.every((c) => !c || c.trim() === "")) continue;

    const get = (k: keyof SupplyImportRawFields) => {
      const idx = map[k];
      return idx !== undefined ? (cells[idx] ?? "") : "";
    };

    const raw: Record<string, string> = {};
    for (let c = 0; c < headerLabels.length; c++) {
      const label = headerLabels[c] || `Column ${c + 1}`;
      raw[label] = cells[c] ?? "";
    }

    rows.push({
      rowNumber: i + 1,
      fields: {
        itemName: get("itemName"),
        category: get("category"),
        uom: get("uom"),
        minStock: get("minStock"),
        maxStock: get("maxStock"),
        suppliers: get("suppliers"),
      },
      raw,
    });

    if (rows.length > MAX_IMPORT_ROWS) {
      return {
        ok: false,
        message: `File exceeds the maximum limit of ${MAX_IMPORT_ROWS} rows per import.`,
      };
    }
  }

  if (rows.length === 0) {
    return { ok: false, message: "The spreadsheet only contains headers and no data rows." };
  }

  return { ok: true, rows, headers: headerLabels };
}

function escapeCsvCell(value: string): string {
  // Neutralize formula prefixes on export too
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildSkippedRowsCsv(headers: string[], skippedRows: ImportRowIssue[]): string {
  if (skippedRows.length === 0) return "";
  const cleanHeaders = headers.filter(Boolean);
  const columns = ["Row Number", "Reason", ...cleanHeaders];
  const lines = [columns.map(escapeCsvCell).join(",")];

  for (const issue of skippedRows) {
    const line = [
      String(issue.rowNumber),
      issue.reason,
      ...cleanHeaders.map((h) => issue.raw[h] ?? ""),
    ];
    lines.push(line.map(escapeCsvCell).join(","));
  }

  return lines.join("\r\n");
}
