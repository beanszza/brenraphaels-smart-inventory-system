import { allKnownStaff, knownStaffHolding, type KnownStaffRecord, type KnownStaffStore, prismaKnownStaff } from "@/lib/known-staff";
import {
  notificationGateway,
  SEND_TIMEOUT_MS,
  type AppEmailInput,
  type NotificationGatewayPort,
  type NotificationInput,
  type NotificationRecord,
} from "@/lib/gateway/notifications";
import { isAdminStaff, isImsManager } from "@/lib/auth-roles";
import type { Module } from "@/lib/portal/config";
import type { Staff } from "@/lib/portal/client";

type Deps = { gateway?: NotificationGatewayPort; knownStaff?: KnownStaffStore };
export type EmailMessage = Omit<AppEmailInput, "to">;

const EMAIL_ENABLED_OFF = new Set(["0", "false", "no", "off"]);

function isEmailEnabled(): boolean {
  const raw = process.env.IMS_EMAIL_ENABLED?.trim().toLowerCase();
  return !raw || !EMAIL_ENABLED_OFF.has(raw);
}

function overrideEmailRecipients(): string[] {
  const raw = process.env.IMS_EMAIL_OVERRIDE_TO?.trim();
  if (!raw) return [];
  return dedupeEmails(raw.split(","));
}

function dedupeEmails(values: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const trimmed = value?.trim();
    if (!trimmed || !trimmed.includes("@")) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

function toStaffShape(member: KnownStaffRecord): Staff {
  return {
    id: member.staffId,
    name: member.name,
    username: member.username,
    email: member.email ?? "",
    ...(member.role ? { role: member.role } : {}),
  };
}

async function deliverEmails(
  recipients: string[],
  message: EmailMessage,
  gateway: NotificationGatewayPort,
): Promise<void> {
  if (recipients.length === 0 || !gateway.sendEmail) return;
  const results = await Promise.allSettled(
    recipients.map((to) =>
      gateway.sendEmail!({ ...message, to }, AbortSignal.timeout(SEND_TIMEOUT_MS)),
    ),
  );
  for (const result of results) {
    if (result.status === "rejected") {
      console.error("Notification email could not be sent", result.reason);
    }
  }
}

/**
 * Sends to one Staff member, addressed by their Portal user id. Best effort like audit:
 * a failing or slow gateway is logged on the server and never reaches the caller.
 */
export async function notifyStaff(
  staffId: string,
  input: NotificationInput,
  { gateway = notificationGateway }: Deps = {},
): Promise<void> {
  try {
    await gateway.send([staffId], input, AbortSignal.timeout(SEND_TIMEOUT_MS));
  } catch (error) {
    console.error("Notification could not be sent", error);
  }
}

/**
 * Sends to the Known Staff who held the Module when they last signed in, optionally leaving
 * out the Staff member whose action raised it. Staff IMS has not seen sign in are not reached.
 */
export async function notifyModule(
  module: Module,
  input: NotificationInput,
  { gateway = notificationGateway, knownStaff = prismaKnownStaff, except }: Deps & { except?: string } = {},
): Promise<void> {
  try {
    const recipients = (await knownStaffHolding(module, knownStaff))
      .map((member) => member.staffId)
      .filter((id) => id !== except);
    if (recipients.length === 0) return;
    await gateway.send(recipients, input, AbortSignal.timeout(SEND_TIMEOUT_MS));
  } catch (error) {
    console.error("Notification could not be sent", error);
  }
}

/**
 * Emails Known Staff who are Admins, optionally leaving out the Staff member whose action raised it.
 * Best effort: a failing gateway or database never fails the caller.
 */
export async function emailAdmins(
  message: EmailMessage,
  { gateway = notificationGateway, knownStaff = prismaKnownStaff, except }: Deps & { except?: string } = {},
): Promise<void> {
  if (!isEmailEnabled()) return;
  try {
    const override = overrideEmailRecipients();
    const recipients =
      override.length > 0
        ? override
        : dedupeEmails(
            (await allKnownStaff(knownStaff))
              .filter((member) => member.staffId !== except && isAdminStaff(toStaffShape(member)))
              .map((member) => member.email),
          );
    await deliverEmails(recipients, message, gateway);
  } catch (error) {
    console.error("Notification email could not be sent", error);
  }
}

/**
 * Emails Admins and Inventory IMS Managers for low-stock alerts.
 * Best effort: a failing gateway or database never fails the caller.
 */
export async function emailLowStockRecipients(
  message: EmailMessage,
  { gateway = notificationGateway, knownStaff = prismaKnownStaff }: Deps = {},
): Promise<void> {
  if (!isEmailEnabled()) return;
  try {
    const override = overrideEmailRecipients();
    const recipients =
      override.length > 0
        ? override
        : dedupeEmails(
            (await allKnownStaff(knownStaff))
              .filter((member) => {
                const staff = toStaffShape(member);
                if (isAdminStaff(staff)) return true;
                return isImsManager(staff) && member.modules.includes("Inventory");
              })
              .map((member) => member.email),
          );
    await deliverEmails(recipients, message, gateway);
  } catch (error) {
    console.error("Notification email could not be sent", error);
  }
}

/** The bell's reads and writes, for the signed-in Staff member only. */
export function listNotifications(staff: Staff, limit = 20, { gateway = notificationGateway }: Deps = {}): Promise<NotificationRecord[]> {
  return gateway.list(staff.id, { limit });
}

export function countUnreadNotifications(staff: Staff, { gateway = notificationGateway }: Deps = {}): Promise<number> {
  return gateway.countUnread(staff.id);
}

export function markNotificationRead(staff: Staff, id: string, { gateway = notificationGateway }: Deps = {}): Promise<void> {
  return gateway.markRead(staff.id, id);
}

export function markAllNotificationsRead(staff: Staff, { gateway = notificationGateway }: Deps = {}): Promise<void> {
  return gateway.markAllRead(staff.id);
}
