import { emailAdmins, notifyModule, notifyStaff } from "@/lib/notifications";
import { formatRequestEmailBody, type RequestEmailDetails } from "@/lib/notifications/email-format";
import { prisma } from "@/lib/prisma";
import { appOrigin } from "@/lib/portal/config";
import type { Staff } from "@/lib/portal/client";

const link = () => `${appOrigin()}/stock-transfer`;
export async function notifyApprovalRequested(
  staff: Staff,
  record: string,
  details?: RequestEmailDetails,
) {
  const url = link();
  const emailBody = formatRequestEmailBody(`${record} was submitted for your approval.`, {
    fields: [{ label: "Requested by", value: staff.name }, ...(details?.fields ?? [])],
    items: details?.items,
  });
  await Promise.all([
    notifyModule(
      "Stock Transfer",
      { type: "approval-requested", title: "Approval needed", body: `${record} is waiting for approval.`, link: url },
      { except: staff.id },
    ),
    emailAdmins(
      {
        title: `Stock Transfer Request approval needed: ${record}`,
        body: emailBody,
        button: { label: "Open in IMS", link: url },
      },
      { except: staff.id },
    ),
  ]);
}
export async function notifyRequester(username: string, decision: "approved" | "rejected", record: string) {
  const requester = await prisma.knownStaff.findFirst({ where: { Username: username } });
  if (!requester) return;
  await notifyStaff(requester.StaffId, {
    type: `request-${decision}`, title: decision === "approved" ? "Request approved" : "Request rejected",
    body: `${record} was ${decision}.`, link: link(),
  });
}

export function notifyBranchStockRequestReceived(requestNumber: string, branchName: string, itemSummary: string) {
  return notifyModule("Stock Transfer", {
    type: "branch-stock-request",
    title: "New Branch Stock Request",
    body: `${branchName} requested ${itemSummary} (${requestNumber}).`,
    link: `${appOrigin()}/branch-requests`,
  });
}

export function notifyBranchStockRequestCancelled(requestNumber: string, branchName: string, reason?: string | null) {
  return notifyModule("Stock Transfer", {
    type: "branch-stock-request-cancelled",
    title: "Branch Stock Request Cancelled",
    body: `${branchName} cancelled ${requestNumber}${reason ? `: ${reason}` : "."}`,
    link: `${appOrigin()}/branch-requests`,
  });
}
