import { authorizedShop } from "@/lib/shop/auth";
import { stockError, stockResponse } from "@/lib/shop/http";
import { writeOffInput, writeOffReturn } from "@/lib/shop/return-lots";

/** Opens a Pending Approval Stock Write-Off for a refunded shop Return. Repeat calls with the same sourceRef return it. */
export async function POST(request: Request) {
  if (!authorizedShop(request)) return stockResponse({ error: "unauthorized" }, 401);
  try {
    let body: unknown;
    try { body = await request.json(); } catch { return stockResponse({ error: "invalid_json" }, 400); }
    const result = await writeOffReturn(writeOffInput(body));
    return stockResponse(result, result.created ? 201 : 200);
  } catch (error) { return stockError(error); }
}
