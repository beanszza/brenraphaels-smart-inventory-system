export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_IMPORT_ROWS = 1000;

export const SUPPLIER_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const SUPPLIER_PHONE_REGEX = /^[+\d\s-]{7,20}$/;
export const SUPPLIER_WEBSITE_REGEX = /^(https?:\/\/)?([\da-z.-]+)\.([a-z.]{2,12})([/\w .-]*)*\/?$/i;
export const SUPPLY_NAME_REGEX = /^[a-zA-Z\s]+$/;

const EMAIL_DOMAIN_TYPOS: Record<string, string> = {
  "gmial.com": "gmail.com",
  "gamil.com": "gmail.com",
  "gmal.com": "gmail.com",
  "gmaill.com": "gmail.com",
  "gnail.com": "gmail.com",
  "gmai.com": "gmail.com",
  "gmail.con": "gmail.com",
  "gmail.co": "gmail.com",
  "gmail.cm": "gmail.com",
  "gmail.om": "gmail.com",
  "yaho.com": "yahoo.com",
  "yahooo.com": "yahoo.com",
  "yhoo.com": "yahoo.com",
  "yahoo.con": "yahoo.com",
  "yahoo.cm": "yahoo.com",
  "outlok.com": "outlook.com",
  "outllok.com": "outlook.com",
  "outlook.con": "outlook.com",
  "hotmial.com": "hotmail.com",
  "hotmal.com": "hotmail.com",
  "hotmail.con": "hotmail.com",
  "iclod.com": "icloud.com",
  "icloud.con": "icloud.com",
};

const UOM_SPELLING_ALIASES: Record<string, string> = {
  liter: "litre",
  liters: "litre",
  litres: "litre",
  milliliter: "millilitre",
  milliliters: "millilitre",
  millilitres: "millilitre",
  kilograms: "kilogram",
  kilo: "kilogram",
  kilos: "kilogram",
  grams: "gram",
  pieces: "piece",
  pc: "pcs",
  boxes: "box",
  packs: "pack",
  bottles: "bottle",
  rolls: "roll",
  meters: "meter",
  metres: "meter",
  sacks: "sack",
};

export interface SupplierFieldsInput {
  companyName: string;
  contactPerson: string;
  email: string;
  phone: string;
  address: string;
  website?: string;
}

export interface CleanedResult<T> {
  cleaned: T;
  changes: string[];
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  hasMissingRequired: boolean;
}

/**
 * Removes invisible characters, normalizes whitespace, and strips leading spreadsheet formula triggers.
 */
export function sanitizeCellText(
  raw: string,
  options?: { allowLeadingPlus?: boolean }
): { value: string; strippedFormula: boolean } {
  const normalized = (raw ?? "")
    .replace(/[\uFEFF\u200B-\u200D]/g, "")
    .replace(/\u00A0/g, " ")
    .replace(/\r?\n/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!normalized) return { value: "", strippedFormula: false };

  let value = normalized;
  let strippedFormula = false;

  if (options?.allowLeadingPlus) {
    // Phone numbers may legitimately start with +63...; still strip =, @, and leading -
    const stripped = value.replace(/^[=@\t\r]+/, "").trim();
    if (stripped !== value) {
      value = stripped;
      strippedFormula = true;
    }
    // Strip + only if it looks like a formula (e.g. +cmd|... or +SUM(...)) rather than a phone number
    if (value.startsWith("+") && !/^\+[\d\s()-]+$/.test(value)) {
      value = value.replace(/^\++/, "").trim();
      strippedFormula = true;
    }
  } else {
    const stripped = value.replace(/^[=+\-@\t\r]+/, "").trim();
    if (stripped !== value) {
      value = stripped;
      strippedFormula = true;
    }
  }

  return { value, strippedFormula };
}

function toTitleCase(input: string): string {
  return input
    .toLowerCase()
    .replace(/(^|[\s,.'"-])([a-z])/g, (_, sep: string, char: string) => `${sep}${char.toUpperCase()}`);
}

function shouldNormalizeNameCasing(value: string): boolean {
  const letters = value.replace(/[^a-zA-Z]/g, "");
  if (letters.length < 2) return false;
  const isAllLower = letters === letters.toLowerCase();
  const isAllUpper = letters.length > 4 && letters === letters.toUpperCase();
  // Detect awkward casing like "jOHN sMITH" (word starts with lowercase then uppercase)
  const hasInvertedWord = /\b[a-z][A-Z]/.test(value);
  return isAllLower || isAllUpper || hasInvertedWord;
}

export function cleanPhone(raw: string): { value: string; changed: boolean; strippedFormula: boolean } {
  const { value: sanitized, strippedFormula } = sanitizeCellText(raw, { allowLeadingPlus: true });
  if (!sanitized) return { value: "", changed: false, strippedFormula };

  // Remove parentheses, dots, slashes; keep leading + and digits/spaces/hyphens
  const hasLeadingPlus = sanitized.startsWith("+");
  let cleaned = sanitized
    .replace(/[()./]/g, " ")
    .replace(/[^\d\s-]/g, "")
    .replace(/\s+/g, " ")
    .replace(/-+/g, "-")
    .replace(/\s*-\s*/g, "-")
    .replace(/^-+|-+$/g, "")
    .trim();

  if (hasLeadingPlus && cleaned) {
    cleaned = `+${cleaned}`;
  }

  return {
    value: cleaned,
    changed: cleaned !== raw.trim(),
    strippedFormula,
  };
}

export function cleanEmail(raw: string): { value: string; changed: boolean; fixedTypo?: string; strippedFormula: boolean } {
  const { value: sanitized, strippedFormula } = sanitizeCellText(raw);
  if (!sanitized) return { value: "", changed: false, strippedFormula };

  let email = sanitized.replace(/\s+/g, "").toLowerCase();
  let fixedTypo: string | undefined;

  const atIndex = email.lastIndexOf("@");
  if (atIndex > 0 && atIndex < email.length - 1) {
    const local = email.slice(0, atIndex);
    const domain = email.slice(atIndex + 1);
    const replacement = EMAIL_DOMAIN_TYPOS[domain];
    if (replacement) {
      email = `${local}@${replacement}`;
      fixedTypo = `${domain} -> ${replacement}`;
    }
  }

  return {
    value: email,
    changed: email !== raw.trim(),
    fixedTypo,
    strippedFormula,
  };
}

export function cleanWebsite(raw?: string): { value: string; changed: boolean; addedProtocol: boolean; strippedFormula: boolean } {
  if (!raw) return { value: "", changed: false, addedProtocol: false, strippedFormula: false };
  const { value: sanitized, strippedFormula } = sanitizeCellText(raw);
  if (!sanitized) return { value: "", changed: false, addedProtocol: false, strippedFormula };

  let site = sanitized.replace(/\s+/g, "");
  let addedProtocol = false;
  if (!/^https?:\/\//i.test(site)) {
    const withProto = `https://${site}`;
    if (withProto.length <= 50) {
      site = withProto;
      addedProtocol = true;
    }
  }
  // Lowercase scheme + host only
  site = site.replace(/^(https?:\/\/)([^/]+)/i, (_, proto: string, host: string) => `${proto.toLowerCase()}${host.toLowerCase()}`);

  return {
    value: site,
    changed: site !== raw.trim(),
    addedProtocol,
    strippedFormula,
  };
}

export function cleanSupplierRow(raw: SupplierFieldsInput): CleanedResult<SupplierFieldsInput> {
  const changes: string[] = [];

  // Company name
  const companySan = sanitizeCellText(raw.companyName);
  let companyName = companySan.value;
  if (companySan.strippedFormula) changes.push("Removed formula prefix from company name");
  if (shouldNormalizeNameCasing(companyName)) {
    const titled = toTitleCase(companyName);
    if (titled !== companyName) {
      companyName = titled;
      changes.push("Normalized company name casing");
    }
  } else if (companyName !== (raw.companyName ?? "") && !companySan.strippedFormula && companyName) {
    changes.push("Trimmed extra spaces in company name");
  }

  // Contact person
  const contactSan = sanitizeCellText(raw.contactPerson);
  let contactPerson = contactSan.value;
  if (contactSan.strippedFormula) changes.push("Removed formula prefix from contact person");
  if (shouldNormalizeNameCasing(contactPerson)) {
    const titled = toTitleCase(contactPerson);
    if (titled !== contactPerson) {
      contactPerson = titled;
      changes.push("Normalized contact person casing");
    }
  } else if (contactPerson !== (raw.contactPerson ?? "") && !contactSan.strippedFormula && contactPerson) {
    changes.push("Trimmed extra spaces in contact person");
  }

  // Email
  const emailRes = cleanEmail(raw.email);
  if (emailRes.strippedFormula) changes.push("Removed formula prefix from email");
  if (emailRes.fixedTypo) {
    changes.push(`Fixed email domain typo (${emailRes.fixedTypo})`);
  } else if (emailRes.changed && emailRes.value) {
    changes.push("Normalized email format");
  }

  // Phone
  const phoneRes = cleanPhone(raw.phone);
  if (phoneRes.strippedFormula) changes.push("Removed formula prefix from phone");
  if (phoneRes.changed && phoneRes.value) {
    changes.push("Normalized phone format");
  }

  // Address
  const addrSan = sanitizeCellText(raw.address);
  let address = addrSan.value.replace(/\s*,\s*/g, ", ").replace(/,{2,}/g, ",").replace(/^,\s*|,\s*$/g, "").trim();
  if (addrSan.strippedFormula) changes.push("Removed formula prefix from address");
  if (address !== (raw.address ?? "") && !addrSan.strippedFormula && address) {
    changes.push("Cleaned address spacing");
  }

  // Website
  const webRes = cleanWebsite(raw.website);
  if (webRes.strippedFormula) changes.push("Removed formula prefix from website");
  if (webRes.addedProtocol) {
    changes.push("Added https:// to website");
  } else if (webRes.changed && webRes.value) {
    changes.push("Normalized website URL");
  }

  return {
    cleaned: {
      companyName,
      contactPerson,
      email: emailRes.value,
      phone: phoneRes.value,
      address,
      website: webRes.value || undefined,
    },
    changes,
  };
}

/**
 * Shared supplier validation matching `saveSupplier` in `lib/resources-suppliers/actions.ts`.
 */
export function validateSupplierFields(input: SupplierFieldsInput): ValidationResult {
  const errors: string[] = [];
  let hasMissingRequired = false;

  const companyName = input.companyName?.trim() ?? "";
  if (!companyName) {
    errors.push("Supplier name is required");
    hasMissingRequired = true;
  } else if (companyName.length < 2) {
    errors.push("Supplier name must be at least 2 characters");
  } else if (companyName.length > 100) {
    errors.push("Supplier name cannot exceed 100 characters");
  }

  const contactPerson = input.contactPerson?.trim() ?? "";
  if (!contactPerson) {
    errors.push("Contact person is required");
    hasMissingRequired = true;
  } else if (contactPerson.length > 160) {
    errors.push("Contact person cannot exceed 160 characters");
  } else if (/\d/.test(contactPerson)) {
    errors.push("Contact person cannot contain numbers");
  }

  const email = input.email?.trim() ?? "";
  if (!email) {
    errors.push("Email is required");
    hasMissingRequired = true;
  } else if (email.length > 50 || !SUPPLIER_EMAIL_REGEX.test(email)) {
    errors.push("Invalid email address (max 50 characters)");
  }

  const phone = input.phone?.trim() ?? "";
  const phoneDigits = phone.replace(/\D/g, "");
  if (!phone) {
    errors.push("Phone number is required");
    hasMissingRequired = true;
  } else if (phone.length > 50 || !SUPPLIER_PHONE_REGEX.test(phone) || phoneDigits.length < 7) {
    errors.push("Invalid phone number format");
  }

  const address = input.address?.trim() ?? "";
  if (!address) {
    errors.push("Address is required");
    hasMissingRequired = true;
  } else if (address.length > 100) {
    errors.push("Address cannot exceed 100 characters");
  }

  const website = input.website?.trim() ?? "";
  if (website) {
    if (website.length > 50) {
      errors.push("Website cannot exceed 50 characters");
    } else if (!SUPPLIER_WEBSITE_REGEX.test(website)) {
      errors.push("Invalid website URL");
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    hasMissingRequired,
  };
}

export interface SupplyImportRawFields {
  itemName: string;
  category: string;
  uom: string;
  minStock: string;
  maxStock: string;
  suppliers: string;
}

export interface SupplyImportCleanedFields {
  itemName: string;
  category: string;
  uom: string;
  minStockRaw: string;
  maxStockRaw: string;
  minStock: number | null;
  maxStock: number | null;
  supplierNames: string[];
}

function parsePositiveNumber(raw: string): number | null {
  const cleaned = raw.replace(/,/g, "").trim();
  if (!cleaned) return null;
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

export function normalizeCategoryLookupKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/\s+/g, " ");
}

export function normalizeUomLookupKey(name: string): string {
  const key = name.trim().toLowerCase().replace(/\s+/g, " ");
  return UOM_SPELLING_ALIASES[key] ?? key;
}

export function cleanSupplyRow(raw: SupplyImportRawFields): CleanedResult<SupplyImportCleanedFields> {
  const changes: string[] = [];

  const nameSan = sanitizeCellText(raw.itemName);
  let itemName = nameSan.value;
  if (nameSan.strippedFormula) changes.push("Removed formula prefix from supply name");
  if (shouldNormalizeNameCasing(itemName)) {
    const titled = toTitleCase(itemName);
    if (titled !== itemName) {
      itemName = titled;
      changes.push("Normalized supply name casing");
    }
  } else if (itemName !== (raw.itemName ?? "") && !nameSan.strippedFormula && itemName) {
    changes.push("Trimmed extra spaces in supply name");
  }

  const catSan = sanitizeCellText(raw.category);
  const category = catSan.value;
  if (catSan.strippedFormula) changes.push("Removed formula prefix from category");
  if (category !== (raw.category ?? "") && !catSan.strippedFormula && category) {
    changes.push("Trimmed category spacing");
  }

  const uomSan = sanitizeCellText(raw.uom);
  const uom = uomSan.value;
  if (uomSan.strippedFormula) changes.push("Removed formula prefix from unit of measure");

  const minSan = sanitizeCellText(raw.minStock);
  const maxSan = sanitizeCellText(raw.maxStock);
  if (minSan.strippedFormula || maxSan.strippedFormula) {
    changes.push("Removed formula prefix from stock limits");
  }
  const minStock = parsePositiveNumber(minSan.value);
  const maxStock = parsePositiveNumber(maxSan.value);
  if (minSan.value.includes(",") || maxSan.value.includes(",")) {
    changes.push("Removed commas from stock numbers");
  }

  const supSan = sanitizeCellText(raw.suppliers);
  if (supSan.strippedFormula) changes.push("Removed formula prefix from suppliers");
  const supplierNames = supSan.value
    .split(/[;,]/)
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    cleaned: {
      itemName,
      category,
      uom,
      minStockRaw: minSan.value,
      maxStockRaw: maxSan.value,
      minStock,
      maxStock,
      supplierNames,
    },
    changes,
  };
}

export function validateSupplyImportFields(input: SupplyImportCleanedFields): ValidationResult {
  const errors: string[] = [];
  let hasMissingRequired = false;

  if (!input.itemName) {
    errors.push("Supply name is required");
    hasMissingRequired = true;
  } else if (input.itemName.length < 2) {
    errors.push("Supply name must be at least 2 characters");
  } else if (input.itemName.length > 50) {
    errors.push("Supply name cannot exceed 50 characters");
  } else if (!SUPPLY_NAME_REGEX.test(input.itemName)) {
    errors.push("Supply name can only contain letters and spaces");
  }

  if (!input.category) {
    errors.push("Category is required");
    hasMissingRequired = true;
  }

  if (!input.uom) {
    errors.push("Unit of measurement is required");
    hasMissingRequired = true;
  }

  if (!input.minStockRaw) {
    errors.push("Min stock level is required");
    hasMissingRequired = true;
  } else if (input.minStock === null || input.minStock <= 0) {
    errors.push("Min stock level must be a positive number");
  }

  if (!input.maxStockRaw) {
    errors.push("Max stock level is required");
    hasMissingRequired = true;
  } else if (input.maxStock === null || input.maxStock <= 0) {
    errors.push("Max stock level must be a positive number");
  } else if (input.minStock !== null && input.maxStock < input.minStock) {
    errors.push("Max stock level cannot be less than min stock level");
  }

  if (input.supplierNames.length === 0) {
    errors.push("At least one supplier is required");
    hasMissingRequired = true;
  }

  return {
    valid: errors.length === 0,
    errors,
    hasMissingRequired,
  };
}
