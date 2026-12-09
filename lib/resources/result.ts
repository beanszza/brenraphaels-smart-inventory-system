// Existing resource DTOs are kept stable during the per-Module migration.
// JSON conversion also removes Prisma Decimal instances at the action boundary.
/* eslint-disable @typescript-eslint/no-explicit-any */
export type ResourceResult = {
  success: boolean;
  pagination?: { page: number; pageSize: number; total: number; totalPages: number };
  message?: string;
  data?: any;
  nextCode?: string;
  verified?: boolean;
};

export function resourceResult(value: ResourceResult): ResourceResult {
  return JSON.parse(JSON.stringify(value));
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    const msg = error.message || "";
    const looksInternal =
      error.name.startsWith("Prisma") ||
      /prisma|postgres|sql|column|relation|constraint|econnrefused|etimedout|socket|stack/i.test(msg);
    if (!looksInternal && msg.length > 0 && msg.length <= 240) {
      return msg;
    }
    console.error("[ACTION-ERROR]", error);
  }
  return "An unexpected error occurred. Please try again.";
}
