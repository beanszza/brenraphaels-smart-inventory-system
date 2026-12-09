import type { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { withSerializableRetry, SerializationConflictError } from "@/lib/prisma-retry";
import { auditVersion, recordAudit, type AuditAction } from "@/lib/audit";
import type { Staff } from "@/lib/portal/client";
import { resourceResult, type ResourceResult } from "@/lib/resources/result";

type Saved = { result: ResourceResult; audit?: AuditAction; after?: () => Promise<void> };
class Refusal extends Error { name = "Refusal"; }
export function refuse(message: string): never { throw new Refusal(message); }
export function positiveId(input: string | number): number {
  if (typeof input !== "number" && typeof input !== "string") refuse("Select a valid record.");
  const id = Number(input);
  if (!Number.isSafeInteger(id) || id <= 0) refuse("Select a valid record.");
  return id;
}

function failed(error: unknown): ResourceResult {
  if (error instanceof Refusal || error instanceof SerializationConflictError) {
    return resourceResult({ success: false, message: error.message });
  }
  console.error("Inventory action failed", error);
  return resourceResult({ success: false, message: "Unable to complete the inventory action. Please try again." });
}

export async function read(work: () => Promise<ResourceResult>): Promise<ResourceResult> {
  try { return await work(); } catch (error) { return failed(error); }
}

export async function mutate(staff: Staff, work: (tx: Prisma.TransactionClient) => Promise<Saved>, attempt?: AuditAction): Promise<ResourceResult> {
  let saved: Saved;
  try {
    // Serialize state transitions so concurrent approvals/posts cannot both save.
    saved = await withSerializableRetry(work);
  } catch (error) {
    if (error instanceof Error && error.name === "Refusal" && attempt) await recordAudit(staff, { ...attempt, outcome: "failure" });
    return failed(error);
  }
  try {
    if (saved.audit) await recordAudit(staff, { ...saved.audit, version: saved.audit.version ?? auditVersion(saved.result) });
  } catch (auditErr) {
    console.error("Audit could not be recorded", auditErr);
  }
  try {
    if (saved.after) await saved.after().catch(error => console.error("Notification could not be sent", error));
  } catch (afterErr) {
    console.error("Post-action hook failed", afterErr);
  }
  try {
    revalidatePath("/cycle-counts");
    revalidatePath("/traceability");
    revalidatePath("/valuation");
    revalidatePath("/inventory");
  } catch (revalErr) {
    console.error("Path revalidation failed", revalErr);
  }
  return saved.result;
}

export function pageNumber(value: string | null, fallback: number, max: number): number {
  if (value === null) return fallback;
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number <= 0) refuse("Invalid pagination.");
  return Math.min(number, max);
}
