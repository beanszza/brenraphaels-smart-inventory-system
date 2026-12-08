"use server";

import { requireModule } from "@/lib/portal/staff";
import { resourceResult } from "@/lib/resources/result";
import { read } from "@/lib/inventory/mutate";
import { queryRetentionInventory } from "@/lib/inventory/retention";

export async function listRetentionInventory() {
  await requireModule("Inventory");
  return read(async () => {
    const payload = await queryRetentionInventory();
    return resourceResult({ success: true, data: payload });
  });
}
