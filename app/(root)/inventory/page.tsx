import ViewInventory, { type InventorySection } from "@/components/pages/ViewInventory";
import { requireModule } from "@/lib/portal/staff";
import { isAdminStaff, isImsManager } from "@/lib/auth-roles";
import { listInventory } from "@/app/actions/inventory/balances";
import { listLots } from "@/app/actions/inventory/lots";
import { listWriteOffs } from "@/app/actions/inventory/write-offs";
import { queryRetentionInventory, type RetentionInventoryResponse } from "@/lib/inventory/retention";
import { ensureStockWriteOffTables } from "@/lib/inventory/ensure-tables";
import { inventoryPages } from "@/lib/inventory/screen-data";
import { prisma } from "@/lib/prisma";
import { decodeCategoryDescription } from "@/lib/resources-suppliers/category-status";
import type { InventoryItem } from "@/components/inventory/types";
import type { LotItem } from "@/components/lots/types";
import type { StockWriteOffDto } from "@/components/inventory/write-off/types";

type CategoryOption = { categoryId: number; categoryName: string; hasExpiry: boolean };

const FINISHED_GOODS_CATEGORY_OR = [
  { CategoryName: { contains: "finish", mode: "insensitive" as const } },
  { CategoryName: { contains: "prod", mode: "insensitive" as const } },
];

async function fetchCategoriesForSection(hasExpiry?: boolean): Promise<CategoryOption[]> {
  try {
    if (typeof prisma?.categories?.findMany !== "function") return [];
    const rows = await prisma.categories.findMany({
      where: {
        NOT: { CategoryName: { contains: "Finished", mode: "insensitive" } },
        ...(typeof hasExpiry === "boolean" ? { HasExpiry: hasExpiry } : {}),
      },
      select: { CategoryId: true, CategoryName: true, Description: true, HasExpiry: true },
      orderBy: { CategoryName: "asc" },
    });
    return rows
      .filter((c) => decodeCategoryDescription(c.Description, (c as any).IsActive).isActive)
      .map((c) => ({
        categoryId: c.CategoryId,
        categoryName: c.CategoryName,
        hasExpiry: (c as any).HasExpiry !== false,
      }));
  } catch {
    return [];
  }
}

async function countExpiringSoonLots(
  section: "raw-materials" | "finished-products",
  now: Date
): Promise<number> {
  try {
    if (typeof prisma?.inventoryLots?.count !== "function") return 0;
    const in30Days = new Date(now.getTime() + 30 * 86400000);
    const categoryWhere =
      section === "finished-products"
        ? { OR: FINISHED_GOODS_CATEGORY_OR }
        : { NOT: { OR: FINISHED_GOODS_CATEGORY_OR }, HasExpiry: true };

    return await prisma.inventoryLots.count({
      where: {
        Status: "Available",
        ExpiryDate: { gte: now, lte: in30Days },
        Items: {
          Category: categoryWhere,
          Inventories: { some: {} },
        },
      },
    });
  } catch {
    return 0;
  }
}

export async function fetchInventoryScreenData(
  staff: any,
  section: InventorySection = "raw-materials"
) {
  const now = new Date();

  if (section === "tools") {
    const [inventory, categories] = await Promise.all([
      inventoryPages<InventoryItem>(listInventory, "section=tools&pageSize=1000"),
      fetchCategoriesForSection(false),
    ]);
    return {
      inventory,
      lots: { items: [] as LotItem[], totalCount: 0 },
      categories,
      writeOffs: [] as StockWriteOffDto[],
      expiringSoonCount: 0,
      retention: null as RetentionInventoryResponse | null,
      asOf: now.toISOString(),
    };
  }

  if (section === "raw-materials") {
    const [inventory, categories, expiringSoonCount] = await Promise.all([
      inventoryPages<InventoryItem>(listInventory, "section=raw-materials&pageSize=1000"),
      fetchCategoriesForSection(true),
      countExpiringSoonLots("raw-materials", now),
    ]);
    return {
      inventory,
      lots: { items: [] as LotItem[], totalCount: 0 },
      categories,
      writeOffs: [] as StockWriteOffDto[],
      expiringSoonCount,
      retention: null as RetentionInventoryResponse | null,
      asOf: now.toISOString(),
    };
  }

  if (section === "finished-products") {
    const [inventory, expiringSoonCount, retention] = await Promise.all([
      inventoryPages<InventoryItem>(listInventory, "section=finished-products&pageSize=1000"),
      countExpiringSoonLots("finished-products", now),
      queryRetentionInventory().catch(() => null),
    ]);
    return {
      inventory,
      lots: { items: [] as LotItem[], totalCount: 0 },
      categories: [] as CategoryOption[],
      writeOffs: [] as StockWriteOffDto[],
      expiringSoonCount,
      retention,
      asOf: now.toISOString(),
    };
  }

  // Stock Write-Off needs write-off records plus full item/lot/category lists for creating requests
  await ensureStockWriteOffTables();
  const canViewWriteOff = isAdminStaff(staff) || isImsManager(staff);

  const [inventory, lots, categories, writeOffs] = await Promise.all([
    inventoryPages<InventoryItem>(listInventory, "pageSize=1000"),
    inventoryPages<LotItem>(listLots, "status=Available&pageSize=500"),
    fetchCategoriesForSection(),
    (async (): Promise<StockWriteOffDto[]> => {
      if (!canViewWriteOff) return [];
      try {
        const res = await listWriteOffs();
        if (res.success && Array.isArray(res.data)) {
          return res.data as StockWriteOffDto[];
        }
        return [];
      } catch {
        return [];
      }
    })(),
  ]);

  return {
    inventory,
    lots,
    categories,
    writeOffs,
    expiringSoonCount: undefined,
    retention: null as RetentionInventoryResponse | null,
    asOf: now.toISOString(),
  };
}

export default async function InventoryPage() {
  const staff = await requireModule("Inventory");
  const { inventory, lots, categories, writeOffs, expiringSoonCount, asOf } =
    await fetchInventoryScreenData(staff, "raw-materials");

  return (
    <ViewInventory
      initialInventories={inventory.items}
      initialLots={lots.items}
      initialTotal={inventory.totalCount}
      initialCategories={categories}
      initialWriteOffs={writeOffs}
      initialExpiringSoonCount={expiringSoonCount}
      asOf={asOf}
      section="raw-materials"
    />
  );
}
