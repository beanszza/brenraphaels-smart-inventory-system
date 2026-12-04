import { requireModule } from "@/lib/portal/staff";
import { listFinishedProducts } from "@/app/actions/production/products";
import { listRecipes } from "@/app/actions/production/recipes";
import ProductionRequestPage, {
  type ProductionRequestPrefill,
  type ProductOption,
  type RecipeOption,
} from "@/components/production/ProductionRequestPage";

export default async function NewProductionRequestPage({
  searchParams,
}: {
  searchParams?: Promise<{
    productId?: string;
    productName?: string;
    variant?: string;
    quantity?: string;
    priority?: string;
    reason?: string;
  }>;
} = {}) {
  // Production Requests belong to the IMS Manager's Production Operations tab.
  await requireModule("Production Operations");
  const [params, prodRes, recRes] = await Promise.all([
    searchParams,
    listFinishedProducts().catch(() => null),
    listRecipes().catch(() => null),
  ]);

  const rawProducts = prodRes?.success && Array.isArray(prodRes.data) ? prodRes.data : null;
  const initialProducts: ProductOption[] | null = rawProducts
    ? rawProducts
        .filter((p: { isActive?: boolean }) => p.isActive !== false)
        .map((p: { productId: number; itemName?: string; productName?: string; sku?: string; variant?: string }) => ({
          productId: p.productId,
          productName: p.itemName || p.productName || "Product",
          sku: p.sku || "",
          variant: p.variant || "",
        }))
    : null;

  const rawRecipes = Array.isArray(recRes?.data) ? recRes.data : null;
  const initialRecipes: RecipeOption[] | null = rawRecipes
    ? rawRecipes.map(
        (r: {
          recipeId: number;
          recipeName: string;
          productId: number;
          outputQuantity?: number;
          yieldUom?: string;
          isActive?: boolean;
        }) => ({
          recipeId: r.recipeId,
          recipeName: r.recipeName,
          productId: r.productId,
          outputQuantity: Number(r.outputQuantity) > 0 ? Number(r.outputQuantity) : 100,
          yieldUom: r.yieldUom || "pcs",
          isActive: r.isActive !== false,
        })
      )
    : null;

  const hasPrefill = Boolean(params?.productId || params?.productName);
  const priorityParam =
    params?.priority === "Low" || params?.priority === "High" || params?.priority === "Medium"
      ? params.priority
      : undefined;

  const prefillData: ProductionRequestPrefill | null = hasPrefill
    ? {
        productId: params?.productId ? Number(params.productId) : undefined,
        productName: params?.productName || undefined,
        variant: params?.variant || undefined,
        quantity: params?.quantity ? Number(params.quantity) : undefined,
        priority: priorityParam,
        reason: params?.reason || undefined,
      }
    : null;

  return (
    <ProductionRequestPage
      mode="create"
      prefillData={prefillData}
      initialProducts={initialProducts}
      initialRecipes={initialRecipes}
    />
  );
}
