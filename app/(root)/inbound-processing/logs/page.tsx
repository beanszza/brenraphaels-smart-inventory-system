import React, { Suspense } from "react";
import { redirect } from "next/navigation";
import { AuditLogsSkeleton } from "@/components/loading/audit-logs-skeleton";
import ViewTransactionalLogs from "@/components/pages/ViewTransactionalLogs";
import type { LogEntry } from "@/components/pages/AuditLogsTable";
import { auditActionLabel } from "@/lib/audit-actions";
import { readImsAuditEvents } from "@/lib/audit";
import { requireModule } from "@/lib/portal/staff";
import { isAdminStaff } from "@/lib/auth-roles";

const ENTITY_OPTIONS = ["All", "Stock In", "Discrepancies", "Returns", "Loss Reports"];
const INBOUND_TARGETS = new Set(["stock-in", "discrepancy", "supplier-return", "loss-report"]);
const INBOUND_OPERATIONS = /^(?:createStockIn|submitStockIn|approveStockIn|rejectStockIn|commitStockIn|resolveDiscrepancy|resolveAsLoss|resolveAsReturn|requestReturnApproval|approveReturn|rejectReturn|dispatchReturn|acknowledgeLoss)$/;

/** Pre-split Goods Receiving events that belong to Inbound Processing's records. */
function isInboundRecord(target: { type: string; display_name: string }) {
  return INBOUND_TARGETS.has(target.type) || (target.type === "operation" && INBOUND_OPERATIONS.test(target.display_name));
}

export default async function Page() {
  const staff = await requireModule("Inbound Processing");
  if (!isAdminStaff(staff)) {
    redirect("/no-access");
  }

  let logs: LogEntry[] = [];
  let unavailable = false;
  try {
    // Records written before the split were logged under Goods Receiving; keep them visible here.
    const events = await readImsAuditEvents({ modules: ["Inbound Processing", "Goods Receiving"] });
    logs = events
      .filter((event) => event.module === "Inbound Processing" || isInboundRecord(event.target))
      .map((event) => ({
        id: event.id,
        activity: `${event.outcome === "failure" ? "Failed: " : ""}${auditActionLabel(event.action)}: ${event.description}`,
        entityName: event.target.display_name,
        timestamp: event.occurred_at,
        user: event.actor.display_name,
      }));
  } catch (error) {
    console.error("Audit events could not be read", error);
    unavailable = true;
  }

  return (
    <Suspense fallback={<AuditLogsSkeleton />}>
      <ViewTransactionalLogs
        initialLogs={logs}
        unavailable={unavailable}
        entityOptions={ENTITY_OPTIONS}
        moduleTitle="Inbound Processing"
      />
    </Suspense>
  );
}
