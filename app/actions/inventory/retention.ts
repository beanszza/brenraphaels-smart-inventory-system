"use server";

import { requireModule } from "@/lib/portal/staff";
import { resourceResult } from "@/lib/resources/result";
import { read } from "@/lib/inventory/mutate";
import {
  queryRetentionInventory,
  type RetentionLotDto,
  type RetentionProductGroupDto,
  type RetentionInventoryResponse,
} from "@/lib/inventory/retention";

export type { RetentionLotDto, RetentionProductGroupDto, RetentionInventoryResponse };

export async function listRetentionInventory() {
  await requireModule("Inventory");
  return read(async () => {
    const payload = await queryRetentionInventory();
    return resourceResult({ success: true, data: payload });
  });
}
