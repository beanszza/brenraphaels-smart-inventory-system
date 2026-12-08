import { emailAdmins, notifyModule, notifyStaff } from "@/lib/notifications";
import { formatRequestEmailBody, type RequestEmailDetails } from "@/lib/notifications/email-format";
import { appOrigin } from "@/lib/portal/config";
import type { Staff } from "@/lib/portal/client";
import { prisma } from "@/lib/prisma";

const link = () => `${appOrigin()}/inventory`;

export async function notifyWriteOffApprovalRequested(
  staff: Staff,
  swoNumber: string,
  details?: RequestEmailDetails,
) {
  const url = link();
  const emailBody = formatRequestEmailBody(`${swoNumber} was submitted for your approval.`, {
    fields: [{ label: "Requested by", value: staff.name }, ...(details?.fields ?? [])],
    items: details?.items,
  });
  await Promise.all([
    notifyModule(
      "Inventory",
      {
        type: "approval-requested",
        title: "Stock Write-Off approval needed",
        body: `${swoNumber} is waiting for approval.`,
        link: url,
      },
      { except: staff.id },
    ),
    emailAdmins(
      {
        title: `Stock Write-Off approval needed: ${swoNumber}`,
        body: emailBody,
        button: { label: "Open in IMS", link: url },
      },
      { except: staff.id },
    ),
  ]);
}

export async function notifyWriteOffRequester(
  requestedBy: string,
  decision: "approved" | "rejected",
  swoNumber: string,
  actor?: Staff,
) {
  if (actor?.username === requestedBy) return;
  try {
    const requester = await prisma.knownStaff.findFirst({ where: { Username: requestedBy } });
    if (!requester) return;
    await notifyStaff(requester.StaffId, {
      type: `request-${decision}`,
      title: decision === "approved" ? "Stock Write-Off approved" : "Stock Write-Off rejected",
      body: `${swoNumber} was ${decision}.`,
      link: link(),
    });
  } catch (error) {
    console.error("Write-off notification could not be sent", error);
  }
}
