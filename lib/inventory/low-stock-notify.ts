import { emailLowStockRecipients, notifyModule } from "@/lib/notifications";
import type { NotificationGatewayPort } from "@/lib/gateway/notifications";
import type { KnownStaffStore } from "@/lib/known-staff";
import { appOrigin } from "@/lib/portal/config";

export type StockDrop = {
  itemId: number;
  locationId: number;
  previousStock: number;
  currentStock: number;
};

export type LowStockAlertItem = {
  itemId: number;
  locationId?: number;
  itemCode: string;
  itemName: string;
  locationName: string;
  uom: string;
  previousStock: number;
  currentStock: number;
  minStockLevel: number;
};

/** Tracks which low-stock alerts were already sent on a given Manila date; replaced with a fake in tests. */
export interface LowStockAlertLogStore {
  /** Returns true if this key was newly claimed for the date; false if already sent today. */
  claim(alertKey: string, alertDate: string, kind: "instant" | "digest"): Promise<boolean>;
}

type NotifyDeps = {
  gateway?: NotificationGatewayPort;
  knownStaff?: KnownStaffStore;
  alertLog?: LowStockAlertLogStore;
  now?: Date;
};

const link = () => `${appOrigin()}/inventory`;
const MAX_EMAIL_ITEMS = 15;

/** Current YYYY-MM-DD date in Asia/Manila (UTC+8). */
export function manilaDateKey(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const year = parts.find((p) => p.type === "year")?.value ?? "0000";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

export const prismaLowStockAlertLog: LowStockAlertLogStore = {
  async claim(alertKey, alertDate, kind) {
    try {
      const { prisma } = await import("@/lib/prisma");
      await prisma.lowStockAlertLogs.create({
        data: { AlertKey: alertKey, AlertDate: alertDate, Kind: kind },
      });
      return true;
    } catch (error: unknown) {
      const code = typeof error === "object" && error !== null && "code" in error ? (error as { code?: string }).code : undefined;
      if (code === "P2002") return false;
      console.error("Low-stock alert log could not be recorded", error);
      // Fail open on unexpected DB error so a genuine low-stock alert isn't silently dropped.
      return true;
    }
  },
};

function formatQty(value: number): string {
  return Number.isInteger(value) ? String(value) : Number(value.toFixed(3)).toString();
}

/**
 * Returns true when a stock deduction just crossed at/below the item's MinStockLevel,
 * or just hit zero (out of stock). Avoids repeating alerts on every subsequent deduction
 * while the item is already low.
 */
export function crossedIntoLowStock(previousStock: number, currentStock: number, minStockLevel: number): boolean {
  if (currentStock >= previousStock) return false;
  const crossedMin = previousStock > minStockLevel && currentStock <= minStockLevel;
  const hitZero = previousStock > 0 && currentStock <= 0;
  return crossedMin || hitZero;
}

/** Builds the concise title and body for in-app notifications. */
export function formatLowStockMessage(items: LowStockAlertItem[], mode: "instant" | "digest" = "instant"): { title: string; body: string } {
  const prefix = mode === "digest" ? "Daily low-stock review" : "Low stock alert";
  if (items.length === 1) {
    const item = items[0];
    const uom = item.uom ? ` ${item.uom}` : "";
    const code = item.itemCode ? ` (${item.itemCode})` : "";
    const out = item.currentStock <= 0;
    const title = mode === "digest"
      ? `${prefix}: ${item.itemName}`
      : out
        ? `Out of stock: ${item.itemName}`
        : `${prefix}: ${item.itemName}`;
    return {
      title,
      body: `${item.itemName}${code} at ${item.locationName} is ${out ? "out of stock" : "low on stock"}: ${formatQty(item.currentStock)}${uom} remaining (minimum: ${formatQty(item.minStockLevel)}${uom}).`,
    };
  }
  const summary = items
    .slice(0, 5)
    .map((item) => {
      const uom = item.uom ? ` ${item.uom}` : "";
      return `${item.itemName} at ${item.locationName} (${formatQty(item.currentStock)}/${formatQty(item.minStockLevel)}${uom})`;
    })
    .join("; ");
  const extra = items.length > 5 ? ` and ${items.length - 5} more.` : ".";
  return {
    title: `${prefix} (${items.length} items)`,
    body: `The following inventory items are at or below minimum stock: ${summary}${extra}`,
  };
}

/** Builds the multi-line structured breakdown for low-stock alert emails. */
export function formatLowStockEmailBody(items: LowStockAlertItem[], mode: "instant" | "digest" = "instant"): string {
  const header =
    mode === "digest"
      ? items.length === 1
        ? "Daily inventory review — 1 item is currently at or below minimum stock:"
        : `Daily inventory review — ${items.length} items are currently at or below minimum stock:`
      : items.length === 1
        ? "An inventory item dropped to or below its minimum stock level:"
        : "The following inventory items dropped to or below minimum stock:";

  const blocks = items.slice(0, MAX_EMAIL_ITEMS).map((item) => {
    const uom = item.uom ? ` ${item.uom}` : "";
    const code = item.itemCode ? ` (${item.itemCode})` : "";
    const status = item.currentStock <= 0 ? "Out of Stock" : "Low Stock";
    return [
      `• ${item.itemName}${code} — ${item.locationName}`,
      `  Remaining: ${formatQty(item.currentStock)}${uom} | Minimum: ${formatQty(item.minStockLevel)}${uom} | Status: ${status}`,
    ].join("\n");
  });

  if (items.length > MAX_EMAIL_ITEMS) {
    blocks.push(`...and ${items.length - MAX_EMAIL_ITEMS} more item(s). Open IMS to view all.`);
  }

  return [header, ...blocks].join("\n\n");
}

/**
 * Filters out items that were already alerted earlier today (Manila time),
 * claiming each remaining item so it won't spam again on the same day.
 */
export async function claimDailyInstantAlerts(
  items: LowStockAlertItem[],
  { alertLog = prismaLowStockAlertLog, now = new Date() }: Pick<NotifyDeps, "alertLog" | "now"> = {},
): Promise<LowStockAlertItem[]> {
  if (items.length === 0) return [];
  const today = manilaDateKey(now);
  const fresh: LowStockAlertItem[] = [];
  for (const item of items) {
    const key = `item:${item.itemId}:${item.locationId ?? 0}`;
    if (await alertLog.claim(key, today, "instant")) {
      fresh.push(item);
    }
  }
  return fresh;
}

/** Sends the in-app Inventory notification and email to Admins + Inventory IMS Managers. */
export async function notifyLowStockItems(
  items: LowStockAlertItem[],
  deps: NotifyDeps = {},
  mode: "instant" | "digest" = "instant",
): Promise<void> {
  if (items.length === 0) return;
  const { title, body } = formatLowStockMessage(items, mode);
  const emailBody = formatLowStockEmailBody(items, mode);
  const url = link();
  await Promise.all([
    notifyModule("Inventory", { type: "low-stock", title, body, link: url }, deps),
    emailLowStockRecipients({ title, body: emailBody, button: { label: "Open in IMS", link: url } }, deps),
  ]);
}

/**
 * Checks stock deductions against each item's MinStockLevel and notifies when any item
 * crosses into low stock or out of stock, at most once per item per Manila day.
 * Best effort: never fails the caller.
 */
export async function checkAndNotifyLowStock(drops: StockDrop[], deps: NotifyDeps = {}): Promise<void> {
  try {
    const merged = new Map<string, StockDrop>();
    for (const drop of drops) {
      const key = `${drop.itemId}:${drop.locationId}`;
      const existing = merged.get(key);
      if (existing) {
        existing.currentStock = drop.currentStock;
      } else {
        merged.set(key, { ...drop });
      }
    }

    const reductions = [...merged.values()].filter((d) => d.currentStock < d.previousStock);
    if (reductions.length === 0) return;

    const { prisma } = await import("@/lib/prisma");
    const itemIds = [...new Set(reductions.map((d) => d.itemId))];
    const locationIds = [...new Set(reductions.map((d) => d.locationId))];

    const [items, locations] = await Promise.all([
      prisma.items.findMany({
        where: { ItemId: { in: itemIds } },
        select: {
          ItemId: true,
          ItemCode: true,
          ItemName: true,
          MinStockLevel: true,
          Uom: { select: { Abbreviation: true, Name: true } },
          UnitOfMeasures_Items_StockUomIdToUnitOfMeasures: { select: { Abbreviation: true, Name: true } },
        },
      }),
      prisma.locations.findMany({
        where: { LocationId: { in: locationIds } },
        select: { LocationId: true, LocationName: true },
      }),
    ]);

    const itemById = new Map(items.map((item) => [item.ItemId, item]));
    const locById = new Map(locations.map((loc) => [loc.LocationId, loc.LocationName]));

    const triggered: LowStockAlertItem[] = [];
    for (const drop of reductions) {
      const item = itemById.get(drop.itemId);
      if (!item) continue;
      const minStockLevel = Number(item.MinStockLevel ?? 0);
      if (!crossedIntoLowStock(drop.previousStock, drop.currentStock, minStockLevel)) continue;
      const uomRow = item.UnitOfMeasures_Items_StockUomIdToUnitOfMeasures ?? item.Uom;
      triggered.push({
        itemId: item.ItemId,
        locationId: drop.locationId,
        itemCode: item.ItemCode,
        itemName: item.ItemName,
        locationName: locById.get(drop.locationId) ?? `Location #${drop.locationId}`,
        uom: uomRow?.Abbreviation || uomRow?.Name || "",
        previousStock: drop.previousStock,
        currentStock: drop.currentStock,
        minStockLevel,
      });
    }

    const fresh = await claimDailyInstantAlerts(triggered, deps);
    await notifyLowStockItems(fresh, deps, "instant");
  } catch (error) {
    console.error("Low-stock alert could not be sent", error);
  }
}

export type DailyDigestResult = {
  sent: boolean;
  count: number;
  date: string;
  reason?: "no_low_stock" | "already_sent_today";
};

/**
 * Daily scheduled low-stock review: gathers all currently low/out-of-stock active items
 * and sends at most ONE combined review email per Manila day to Admins + Inventory IMS Managers.
 */
export async function sendDailyLowStockDigest(
  deps: NotifyDeps & { loadLowStock?: () => Promise<LowStockAlertItem[]> } = {},
): Promise<DailyDigestResult> {
  const today = manilaDateKey(deps.now);
  const alertLog = deps.alertLog ?? prismaLowStockAlertLog;

  const lowItems = deps.loadLowStock ? await deps.loadLowStock() : await loadCurrentLowStockItems();
  if (lowItems.length === 0) {
    return { sent: false, count: 0, date: today, reason: "no_low_stock" };
  }

  const claimed = await alertLog.claim("daily-digest", today, "digest");
  if (!claimed) {
    return { sent: false, count: lowItems.length, date: today, reason: "already_sent_today" };
  }

  await notifyLowStockItems(lowItems, deps, "digest");
  return { sent: true, count: lowItems.length, date: today };
}

async function loadCurrentLowStockItems(): Promise<LowStockAlertItem[]> {
  const { prisma } = await import("@/lib/prisma");
  const rows = await prisma.inventories.findMany({
    where: {
      Items: { IsActive: true },
      Locations: { IsActive: true },
    },
    include: {
      Items: {
        select: {
          ItemId: true,
          ItemCode: true,
          ItemName: true,
          MinStockLevel: true,
          Uom: { select: { Abbreviation: true, Name: true } },
          UnitOfMeasures_Items_StockUomIdToUnitOfMeasures: { select: { Abbreviation: true, Name: true } },
        },
      },
      Locations: {
        select: { LocationId: true, LocationName: true },
      },
    },
  });

  const low: LowStockAlertItem[] = [];
  for (const row of rows) {
    const currentStock = Number(row.CurrentStock ?? 0);
    const minStockLevel = Number(row.Items.MinStockLevel ?? 0);
    if (currentStock > minStockLevel) continue;
    const uomRow = row.Items.UnitOfMeasures_Items_StockUomIdToUnitOfMeasures ?? row.Items.Uom;
    low.push({
      itemId: row.Items.ItemId,
      locationId: row.Locations.LocationId,
      itemCode: row.Items.ItemCode,
      itemName: row.Items.ItemName,
      locationName: row.Locations.LocationName,
      uom: uomRow?.Abbreviation || uomRow?.Name || "",
      previousStock: currentStock,
      currentStock,
      minStockLevel,
    });
  }

  low.sort((a, b) => {
    const aOut = a.currentStock <= 0 ? 0 : 1;
    const bOut = b.currentStock <= 0 ? 0 : 1;
    if (aOut !== bOut) return aOut - bOut;
    return a.currentStock - b.currentStock;
  });

  return low;
}
