export type RequestEmailDetailField = {
  label: string;
  value?: string | number | null;
};

export type RequestEmailDetailItem = {
  name: string;
  quantity?: number | string | null;
  uom?: string | null;
  extra?: string | null;
};

export type RequestEmailDetails = {
  fields?: RequestEmailDetailField[];
  items?: RequestEmailDetailItem[];
};

const MAX_ITEMS_SHOWN = 10;

export function formatEmailDate(value?: Date | string | null): string | undefined {
  if (!value) return undefined;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function formatEmailCurrency(value?: number | { toNumber(): number } | string | null): string | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  const num = typeof value === "object" && "toNumber" in value ? value.toNumber() : Number(value);
  if (!Number.isFinite(num) || num <= 0) return undefined;
  return `PHP ${num.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatEmailQty(value?: number | { toNumber(): number } | string | null): string {
  if (value === null || value === undefined || value === "") return "";
  const num = typeof value === "object" && "toNumber" in value ? value.toNumber() : Number(value);
  if (!Number.isFinite(num)) return String(value);
  return Number.isInteger(num) ? String(num) : Number(num.toFixed(3)).toString();
}

/**
 * Formats a clean multi-line App email body for request approval notifications.
 * Plain text only (the gateway escapes HTML), preserving blank lines and bullet items.
 */
export function formatRequestEmailBody(intro: string, details?: RequestEmailDetails): string {
  const sections: string[] = [intro];

  const fieldLines = (details?.fields ?? [])
    .map((f) => ({ label: f.label.trim(), value: f.value === null || f.value === undefined ? "" : String(f.value).trim() }))
    .filter((f) => f.label && f.value)
    .map((f) => `${f.label}: ${f.value}`);

  if (fieldLines.length > 0) {
    sections.push(fieldLines.join("\n"));
  }

  const items = (details?.items ?? []).filter((item) => item.name.trim().length > 0);
  if (items.length > 0) {
    const shown = items.slice(0, MAX_ITEMS_SHOWN).map((item) => {
      const qty = formatEmailQty(item.quantity);
      const uom = item.uom?.trim() ? ` ${item.uom.trim()}` : "";
      const qtyPart = qty ? ` — ${qty}${uom}` : "";
      const extraPart = item.extra?.trim() ? ` (${item.extra.trim()})` : "";
      return `• ${item.name.trim()}${qtyPart}${extraPart}`;
    });
    if (items.length > MAX_ITEMS_SHOWN) {
      shown.push(`• ...and ${items.length - MAX_ITEMS_SHOWN} more item(s)`);
    }
    sections.push(`Items (${items.length}):\n${shown.join("\n")}`);
  }

  return sections.join("\n\n");
}
