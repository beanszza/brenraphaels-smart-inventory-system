import { notifyModule, notifyStaff } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";
import { appOrigin } from "@/lib/portal/config";
import type { Staff } from "@/lib/portal/client";

/** GRNs and QA live in Goods Receiving; discrepancies, stock-ins, returns and losses in Inbound Processing. */
export type ReceivingModule = "Goods Receiving" | "Inbound Processing";

const link = (module: ReceivingModule) =>
  `${appOrigin()}/${module === "Goods Receiving" ? "goods-receiving" : "inbound-processing"}`;

export function notifyApprovalRequested(staff: Staff, record: string, module: ReceivingModule) {
  return notifyModule(module, {
    type: "approval-requested", title: "Approval needed", body: `${record} is waiting for approval.`, link: link(module),
  }, { except: staff.id });
}

export async function notifyRequester(username: string, decision: "approved" | "rejected", record: string, module: ReceivingModule) {
  // Historical free-text names have no reliable Portal id and must not be guessed.
  const requester = await prisma.knownStaff.findFirst({ where: { Username: username } });
  if (!requester) return;
  await notifyStaff(requester.StaffId, {
    type: `request-${decision}`, title: decision === "approved" ? "Request approved" : "Request rejected",
    body: `${record} was ${decision}.`, link: link(module),
  });
}
