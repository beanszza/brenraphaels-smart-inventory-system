import { authorizedShop } from "@/lib/shop/auth";
import { stockError, stockResponse } from "@/lib/shop/http";
import { checkLot } from "@/lib/shop/return-lots";

/** Whether a lot code a shop Customer gave exists in the shop Warehouse, and holds that product Size. Read-only. */
export async function GET(request: Request) {
  if (!authorizedShop(request)) return stockResponse({ error: "unauthorized" }, 401);
  try {
    const params = new URL(request.url).searchParams;
    return stockResponse(await checkLot(params.get("code"), params.get("productId")));
  } catch (error) { return stockError(error); }
}
