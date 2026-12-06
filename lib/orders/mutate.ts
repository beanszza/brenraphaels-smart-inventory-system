import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { auditVersion, recordAudit, type AuditAction } from "@/lib/audit";
import type { Staff } from "@/lib/portal/client";
import { errorMessage, resourceResult, type ResourceResult } from "@/lib/resources/result";

export type Saved = { result: ResourceResult; audit?: AuditAction; after?: () => Promise<void> };

export const fail = (message: string): Saved => ({ result: resourceResult({ success: false, message }) });

export type MutateOptions = {
  /** Skip Next.js revalidatePath() when the caller stays in a multi-step wizard and refreshes on completion. */
  skipRevalidate?: boolean;
};

/**
 * Runs one state-changing action: the work commits first, then its audit event and any
 * notifications follow. Both are best effort and never reach the caller. Validation
 * refusals emit failure events; transaction errors never emit success events.
 */
export async function mutate(
  staff: Staff,
  work: (tx: Prisma.TransactionClient) => Promise<Saved>,
  attempt?: AuditAction,
  options?: MutateOptions,
): Promise<ResourceResult> {
  try {
    const saved = await prisma.$transaction(work, {
      maxWait: 15000,
      timeout: 30000,
    });
    if (!saved.result.success && attempt) await recordAudit(staff, { ...attempt, outcome: "failure" });
    if (saved.audit) {
      await Promise.all([
        recordAudit(staff, { ...saved.audit, version: saved.audit.version ?? auditVersion(saved.result) }),
        saved.after
          ? saved.after().catch((error) => console.error("Notification could not be sent", error))
          : Promise.resolve(),
      ]);
    }
    if (saved.result.success && !options?.skipRevalidate) {
      revalidatePath("/orders-procurement", "layout");
      revalidatePath("/mrp");
    }
    return saved.result;
  } catch (error) {
    console.error("Orders & Procurement action failed", error);
    return resourceResult({ success: false, message: `An error occurred: ${errorMessage(error)}` });
  }
}

/** Reads wrap their body the same way so every refusal is a result rather than a thrown error. */
export async function read(work: () => Promise<ResourceResult>): Promise<ResourceResult> {
  try {
    return await work();
  } catch (error) {
    console.error("Orders & Procurement read failed", error);
    return resourceResult({ success: false, message: `An error occurred: ${errorMessage(error)}` });
  }
}
