import type { Prisma } from "@prisma/client";

/**
 * Where clause for finding a transfer named by POS: TransferNumber, the parent
 * RequestNumber (STR-YYYY-XXXX) or a numeric TransferId. An empty `{}` inside OR
 * matches every row, so the TransferId branch is only added for a real id.
 */
export function posTransferWhere(transferId: string): Prisma.StockTransfersWhereInput {
  const or: Prisma.StockTransfersWhereInput[] = [
    { TransferNumber: transferId },
    { StockTransferRequests: { RequestNumber: transferId } },
  ];
  if (/^\d{1,9}$/.test(transferId) && Number(transferId) > 0) or.push({ TransferId: Number(transferId) });
  return { OR: or };
}

/** The status POS sent, "Completed" when absent; null when it is not a short string. */
export function posTransferStatus(body: unknown): string | null {
  const status = (body as { status?: unknown } | null)?.status;
  if (status === undefined || status === null || status === "") return "Completed";
  if (typeof status !== "string" || !status.trim() || status.length > 50) return null;
  return status;
}
