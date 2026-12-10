/**
 * True for database/ORM failures whose message names tables, columns or constraints.
 * Those are logged on the server and replaced with a generic message for the caller.
 */
export function isInternalDbError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const name = String((error as { name?: unknown }).name ?? "");
  if (name.startsWith("PrismaClient")) return true;
  const message = String((error as { message?: unknown }).message ?? "").toLowerCase();
  return (
    message.includes("prisma") ||
    message.includes("invalid `") ||
    message.includes("transaction closed") ||
    message.includes("constraint failed") ||
    message.includes("relation \"") ||
    message.includes("column \"")
  );
}
