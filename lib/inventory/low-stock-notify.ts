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
  itemCode: string;
  itemName: string;
  locationName: string;
  uom: string;
  previousStock: number;
  currentStock: number;
  minStockLevel: number;
};

type NotifyDeps = {
  gateway?: NotificationGatewayPort;
  knownStaff?: KnownStaffStore;
};

const link = () => `${appOrigin()}/inventory`;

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

/** Builds the title and body for one or more newly low-stock items. */
export function formatLowStockMessage(items: LowStockAlertItem[]): { title: string; body: string } {
  if (items.length === 1) {
    const item = items[0];
    const uom = item.uom ? ` ${item.uom}` : "";
    const code = item.itemCode ? ` (${item.itemCode})` : "";
    const out = item.currentStock <= 0;
    return {
      title: out ? `Out of stock: ${item.itemName}` : `Low stock alert: ${item.itemName}`,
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
    title: `Low stock alert (${items.length} items)`,
    body: `The following inventory items dropped to or below minimum stock: ${summary}${extra}`,
  };
}

const MAX_EMAIL_ITEMS = 15;

/** Builds the multi-line structured breakdown for low-stock alert emails. */
export function formatLowStockEmailBody(items: LowStockAlertItem[]): string {
  const header =
    items.length === 1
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

/** Sends the in-app Inventory notification and email to Admins + Inventory IMS Managers. */
export async function notifyLowStockItems(items: LowStockAlertItem[], deps: NotifyDeps = {}): Promise<void> {
  if (items.length === 0) return;
  const { title, body } = formatLowStockMessage(items);
  const emailBody = formatLowStockEmailBody(items);
  const url = link();
  await Promise.all([
    notifyModule("Inventory", { type: "low-stock", title, body, link: url }, deps),
    emailLowStockRecipients({ title, body: emailBody, button: { label: "Open in IMS", link: url } }, deps),
  ]);
}

/**
 * Checks stock deductions against each item's MinStockLevel and notifies when any item
 * crosses into low stock or out of stock. Best effort: never fails the caller.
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
        itemCode: item.ItemCode,
        itemName: item.ItemName,
        locationName: locById.get(drop.locationId) ?? `Location #${drop.locationId}`,
        uom: uomRow?.Abbreviation || uomRow?.Name || "",
        previousStock: drop.previousStock,
        currentStock: drop.currentStock,
        minStockLevel,
      });
    }

    await notifyLowStockItems(triggered, deps);
  } catch (error) {
    console.error("Low-stock alert could not be sent", error);
  }
}
