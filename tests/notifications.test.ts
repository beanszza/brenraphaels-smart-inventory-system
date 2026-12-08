import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { recordKnownStaff, type KnownStaffRecord, type KnownStaffStore } from "@/lib/known-staff";
import {
  countUnreadNotifications,
  emailAdmins,
  emailLowStockRecipients,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  notifyModule,
  notifyStaff,
} from "@/lib/notifications";
import {
  claimDailyInstantAlerts,
  crossedIntoLowStock,
  formatLowStockEmailBody,
  formatLowStockMessage,
  manilaDateKey,
  notifyLowStockItems,
  sendDailyLowStockDigest,
  type LowStockAlertItem,
  type LowStockAlertLogStore,
} from "@/lib/inventory/low-stock-notify";
import { formatRequestEmailBody } from "@/lib/notifications/email-format";
import type { AppEmailInput, NotificationGatewayPort, NotificationInput, NotificationRecord } from "@/lib/gateway/notifications";
import type { Module } from "@/lib/portal/config";
import { callback, login } from "@/lib/portal/handoff";
import { HANDOFF_COOKIE } from "@/lib/portal/config";
import { FakePortal, portalFetch, FAKE_PORTAL_URL, FAKE_SECRET } from "./fake-portal";

const ada = { id: "u-ada", name: "Ada", username: "2026-AB-001", email: "ada@example.com" };
const ben = { id: "u-ben", name: "Ben", username: "2026-AB-002", email: "ben@example.com" };
const message: NotificationInput = { type: "approval", title: "Waiting", body: "PO-1 needs approval" };

function fakeStore(): KnownStaffStore & { rows: Map<string, KnownStaffRecord> } {
  const rows = new Map<string, KnownStaffRecord>();
  return {
    rows,
    upsert: async (record) => void rows.set(record.staffId, record),
    holding: async (module) => [...rows.values()].filter((r) => r.modules.includes(module)),
    all: async () => [...rows.values()],
  };
}

/** An in-memory notification service that, like the real one, keeps an inbox per user id. */
function fakeGateway() {
  const sent: { userIds: string[]; input: NotificationInput }[] = [];
  const emails: AppEmailInput[] = [];
  const inbox = new Map<string, NotificationRecord[]>();
  const gateway: NotificationGatewayPort = {
    issueLiveTicket: async () => ({ url: "wss://gateway.example/notifications/live", ticket: "ticket" }),
    async send(userIds, input) {
      sent.push({ userIds, input });
      for (const userId of userIds) {
        const list = inbox.get(userId) ?? [];
        list.unshift({ ...input, link: input.link ?? null, id: `${userId}-${list.length}`, sendingApp: "IMS", targetApp: "IMS", userId, createdAt: "2026-01-01T00:00:00Z", readAt: null });
        inbox.set(userId, list);
      }
    },
    async sendEmail(input) {
      emails.push(input);
    },
    list: async (userId, { limit }) => (inbox.get(userId) ?? []).slice(0, limit),
    countUnread: async (userId) => (inbox.get(userId) ?? []).filter((n) => !n.readAt).length,
    markRead: async (userId, id) => void (inbox.get(userId) ?? []).forEach((n) => n.id === id && (n.readAt = "now")),
    markAllRead: async (userId) => void (inbox.get(userId) ?? []).forEach((n) => (n.readAt = "now")),
  };
  return { gateway, sent, emails };
}

async function known(store: KnownStaffStore, staff: typeof ada, modules: Module[]) {
  await recordKnownStaff(staff, modules, store);
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Known Staff", () => {
  it("records a Staff member with their Modules and refreshes them on the next sign-in", async () => {
    const store = fakeStore();
    await known(store, ada, ["Dashboard", "Inventory"]);
    await known(store, ada, ["Dashboard", "Goods Receiving"]);
    expect([...store.rows.values()]).toEqual([
      { staffId: "u-ada", name: "Ada", username: "2026-AB-001", email: "ada@example.com", modules: ["Dashboard", "Goods Receiving"] },
    ]);
  });
});

describe("sending", () => {
  it("sends to one Staff member by Portal user id", async () => {
    const { gateway, sent } = fakeGateway();
    await notifyStaff("u-ada", message, { gateway });
    expect(sent).toEqual([{ userIds: ["u-ada"], input: message }]);
  });

  it("reaches only Known Staff who held the Module", async () => {
    const store = fakeStore();
    await known(store, ada, ["Dashboard", "Inventory"]);
    await known(store, ben, ["Dashboard", "Goods Receiving"]);
    const { gateway, sent } = fakeGateway();
    await notifyModule("Inventory", message, { gateway, knownStaff: store });
    expect(sent).toEqual([{ userIds: ["u-ada"], input: message }]);
  });

  it("can leave out the Staff member whose action raised it", async () => {
    const store = fakeStore();
    await known(store, ada, ["Inventory"]);
    await known(store, ben, ["Inventory"]);
    const { gateway, sent } = fakeGateway();
    await notifyModule("Inventory", message, { gateway, knownStaff: store, except: "u-ada" });
    expect(sent[0].userIds).toEqual(["u-ben"]);
  });

  it("sends nothing when nobody known holds the Module", async () => {
    const { gateway, sent } = fakeGateway();
    await notifyModule("Inventory", message, { gateway, knownStaff: fakeStore() });
    expect(sent).toEqual([]);
  });

  it("does not fail the caller when the gateway fails, and logs it", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { gateway } = fakeGateway();
    gateway.send = async () => {
      throw new Error("down");
    };
    await expect(notifyStaff("u-ada", message, { gateway })).resolves.toBeUndefined();
    expect(log).toHaveBeenCalled();
  });

  it("does not fail the caller when Known Staff cannot be read", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const store = fakeStore();
    store.holding = async () => {
      throw new Error("db down");
    };
    await expect(notifyModule("Inventory", message, { gateway: fakeGateway().gateway, knownStaff: store })).resolves.toBeUndefined();
    expect(log).toHaveBeenCalled();
  });
});

describe("the bell", () => {
  it("lists, counts, marks one read and marks all read for the signed-in Staff only", async () => {
    const { gateway } = fakeGateway();
    await notifyStaff("u-ada", message, { gateway });
    await notifyStaff("u-ada", { ...message, title: "Second" }, { gateway });
    await notifyStaff("u-ben", message, { gateway });

    expect((await listNotifications(ada, 20, { gateway })).map((n) => n.title)).toEqual(["Second", "Waiting"]);
    expect(await countUnreadNotifications(ada, { gateway })).toBe(2);

    const [first] = await listNotifications(ada, 20, { gateway });
    await markNotificationRead(ada, first.id, { gateway });
    expect(await countUnreadNotifications(ada, { gateway })).toBe(1);

    await markAllNotificationsRead(ada, { gateway });
    expect(await countUnreadNotifications(ada, { gateway })).toBe(0);
    expect(await countUnreadNotifications(ben, { gateway })).toBe(1);
  });
});

describe("Known Staff never grants access", () => {
  const requireModule = vi.fn();
  beforeEach(() => {
    vi.resetModules();
    requireModule.mockReset();
    vi.doMock("@/lib/portal/staff", () => ({ requireModule }));
    vi.doMock("@/lib/notifications", () => ({
      listNotifications: vi.fn(async () => []),
      countUnreadNotifications: vi.fn(async () => 0),
      markNotificationRead: vi.fn(async () => {}),
      markAllNotificationsRead: vi.fn(async () => {}),
    }));
  });
  afterEach(() => {
    vi.doUnmock("@/lib/portal/staff");
    vi.doUnmock("@/lib/notifications");
  });

  it.each(["listMyNotifications", "countMyUnreadNotifications", "markMyNotificationRead", "markAllMyNotificationsRead"] as const)(
    "%s re-checks access and stops when the Portal refuses",
    async (action) => {
      const actions = await import("@/app/actions/notifications");
      const core = await import("@/lib/notifications");
      requireModule.mockRejectedValue(new Error("NEXT_REDIRECT"));
      await expect(actions[action]("n1")).rejects.toThrow("NEXT_REDIRECT");
      expect(requireModule).toHaveBeenCalledWith("Dashboard");
      expect(Object.values(core).every((fn) => (fn as ReturnType<typeof vi.fn>).mock.calls.length === 0)).toBe(true);
    },
  );
});

describe("sign-in", () => {
  const origin = "https://localhost:3003";
  let portal: FakePortal;
  beforeEach(() => {
    vi.stubEnv("IMS_APP_URL", origin);
    vi.stubEnv("PORTAL_URL", FAKE_PORTAL_URL);
    vi.stubEnv("PORTAL_SYSTEM_SECRET", FAKE_SECRET);
    vi.stubEnv("IMS_DEV_BYPASS", "false");
    portal = new FakePortal();
    portal.addStaff(ada.id, ada, ["Inventory", "Goods Receiving"]);
    portal.signIn(ada.id);
    vi.stubGlobal("fetch", portalFetch(portal));
  });

  async function signIn(store: KnownStaffStore) {
    const started = login(new NextRequest(`${origin}/api/portal/login`));
    const authorized = await portal.handle(new Request(started.headers.get("location")!));
    const request = new NextRequest(authorized.headers.get("location")!);
    request.cookies.set(HANDOFF_COOKIE, started.cookies.get(HANDOFF_COOKIE)!.value);
    const { portalClient } = await import("@/lib/portal/client");
    return callback(request, portalClient, store);
  }

  it("records the Staff member with the Modules they hold", async () => {
    const store = fakeStore();
    await signIn(store);
    expect(store.rows.get("u-ada")).toMatchObject({ name: "Ada", modules: ["Dashboard", "Goods Receiving", "Inventory"] });
  });

  it("still signs in when Known Staff cannot be written", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const store = fakeStore();
    store.upsert = async () => {
      throw new Error("db down");
    };
    const response = await signIn(store);
    expect(response.headers.get("location")).toBe(`${origin}/`);
  });
});

describe("email notifications", () => {
  const admin = { id: "u-admin", name: "Jude Nitram", username: "2026-ADMIN-001", email: "admin@example.com" };
  const imsInvManager = { id: "u-ims", name: "Vince Neil", username: "2026-VM-007", email: "vince@example.com" };
  const imsNonInvManager = { id: "u-ims2", name: "Other IMS", username: "2026-IMS-002", email: "ims2@example.com" };
  const qa = { id: "u-qa", name: "Jo Ann", username: "2026-JP-008", email: "qa@example.com" };
  const emailMsg = {
    title: "Approval needed",
    body: "PR-2026-0001 is waiting for your approval.",
    button: { label: "Open in IMS", link: "https://br-sims.vercel.app/orders-procurement" },
  };

  it("emails only Admins for request approvals and excludes the sender", async () => {
    const store = fakeStore();
    await known(store, admin, ["Dashboard", "Orders & Procurement"]);
    await known(store, imsInvManager, ["Dashboard", "Inventory", "Orders & Procurement"]);
    await known(store, qa, ["Dashboard", "Production & Quality"]);
    const { gateway, emails } = fakeGateway();

    await emailAdmins(emailMsg, { gateway, knownStaff: store, except: imsInvManager.id });
    expect(emails.map((e) => e.to)).toEqual(["admin@example.com"]);

    emails.length = 0;
    await emailAdmins(emailMsg, { gateway, knownStaff: store, except: admin.id });
    expect(emails).toEqual([]);
  });

  it("emails Admins and Inventory IMS Managers for low-stock alerts", async () => {
    const store = fakeStore();
    await known(store, admin, ["Dashboard"]);
    await known(store, imsInvManager, ["Dashboard", "Inventory"]);
    await known(store, imsNonInvManager, ["Dashboard", "Orders & Procurement"]);
    await known(store, qa, ["Dashboard", "Inventory"]);
    const { gateway, emails } = fakeGateway();

    await emailLowStockRecipients(emailMsg, { gateway, knownStaff: store });
    expect(emails.map((e) => e.to)).toEqual(["admin@example.com", "vince@example.com"]);
  });

  it("respects IMS_EMAIL_ENABLED=false and IMS_EMAIL_OVERRIDE_TO", async () => {
    const store = fakeStore();
    await known(store, admin, ["Dashboard"]);
    const { gateway, emails } = fakeGateway();

    vi.stubEnv("IMS_EMAIL_ENABLED", "false");
    await emailAdmins(emailMsg, { gateway, knownStaff: store });
    expect(emails).toEqual([]);

    vi.stubEnv("IMS_EMAIL_ENABLED", "true");
    vi.stubEnv("IMS_EMAIL_OVERRIDE_TO", "madejavinceneil@gmail.com");
    await emailAdmins(emailMsg, { gateway, knownStaff: store });
    expect(emails.map((e) => e.to)).toEqual(["madejavinceneil@gmail.com"]);
  });

  it("logs and never throws when the email gateway fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const store = fakeStore();
    await known(store, admin, ["Dashboard"]);
    const { gateway } = fakeGateway();
    gateway.sendEmail = async () => {
      throw new Error("gateway down");
    };
    await expect(emailAdmins(emailMsg, { gateway, knownStaff: store })).resolves.toBeUndefined();
    expect(log).toHaveBeenCalled();
  });

  it("triggers low-stock alerts only when crossing minStockLevel or hitting zero", async () => {
    expect(crossedIntoLowStock(15, 10, 10)).toBe(true);
    expect(crossedIntoLowStock(10, 8, 10)).toBe(false);
    expect(crossedIntoLowStock(8, 0, 10)).toBe(true);
    expect(crossedIntoLowStock(5, 10, 10)).toBe(false);

    vi.stubEnv("IMS_APP_URL", "https://br-sims.vercel.app");
    const store = fakeStore();
    await known(store, admin, ["Dashboard", "Inventory"]);
    await known(store, imsInvManager, ["Dashboard", "Inventory"]);
    const { gateway, sent, emails } = fakeGateway();

    const formatted = formatLowStockMessage([
      {
        itemId: 1,
        itemCode: "RM-001",
        itemName: "Flour",
        locationName: "Main Warehouse",
        uom: "kg",
        previousStock: 12,
        currentStock: 8,
        minStockLevel: 10,
      },
    ]);
    expect(formatted.title).toBe("Low stock alert: Flour");
    expect(formatted.body).toContain("8 kg remaining");

    await notifyLowStockItems(
      [
        {
          itemId: 1,
          itemCode: "RM-001",
          itemName: "Flour",
          locationName: "Main Warehouse",
          uom: "kg",
          previousStock: 12,
          currentStock: 8,
          minStockLevel: 10,
        },
      ],
      { gateway, knownStaff: store },
    );
    expect(sent).toHaveLength(1);
    expect(emails.map((e) => e.to)).toEqual(["admin@example.com", "vince@example.com"]);
    expect(emails[0].button).toEqual({ label: "Open in IMS", link: "https://br-sims.vercel.app/inventory" });
    expect(emails[0].body).toContain("• Flour (RM-001) — Main Warehouse");
    expect(emails[0].body).toContain("Remaining: 8 kg | Minimum: 10 kg | Status: Low Stock");

    const multiBody = formatLowStockEmailBody([
      {
        itemId: 1,
        itemCode: "RM-001",
        itemName: "Flour",
        locationName: "Main Warehouse",
        uom: "kg",
        previousStock: 12,
        currentStock: 8,
        minStockLevel: 10,
      },
      {
        itemId: 2,
        itemCode: "RM-002",
        itemName: "Sugar",
        locationName: "Main Warehouse",
        uom: "kg",
        previousStock: 5,
        currentStock: 0,
        minStockLevel: 10,
      },
    ]);
    expect(multiBody).toContain("Status: Low Stock");
    expect(multiBody).toContain("Status: Out of Stock");

    const requestBody = formatRequestEmailBody("PR-2026-0001 was submitted for your approval.", {
      fields: [
        { label: "Requested by", value: "Vince Neil" },
        { label: "Department", value: "Kitchen" },
        { label: "Notes", value: "" },
      ],
      items: [{ name: "Flour", quantity: 50, uom: "kg" }],
    });
    expect(requestBody).toContain("Requested by: Vince Neil\nDepartment: Kitchen");
    expect(requestBody).not.toContain("Notes:");
    expect(requestBody).toContain("Items (1):\n• Flour — 50 kg");
  });

  it("limits instant low-stock alerts to once per item per Manila day and sends daily digest once per day", async () => {
    vi.stubEnv("IMS_APP_URL", "https://br-sims.vercel.app");
    const claimed = new Set<string>();
    const alertLog: LowStockAlertLogStore = {
      claim: async (key, date) => {
        const composite = `${key}@${date}`;
        if (claimed.has(composite)) return false;
        claimed.add(composite);
        return true;
      },
    };
    const day1 = new Date("2026-12-09T01:00:00Z"); // 09:00 AM Manila
    const day2 = new Date("2026-12-10T01:00:00Z"); // Next day Manila
    expect(manilaDateKey(day1)).toBe("2026-12-09");
    expect(manilaDateKey(day2)).toBe("2026-12-10");

    const flour: LowStockAlertItem = {
      itemId: 1,
      locationId: 10,
      itemCode: "RM-001",
      itemName: "Flour",
      locationName: "Main Warehouse",
      uom: "kg",
      previousStock: 12,
      currentStock: 8,
      minStockLevel: 10,
    };

    // Instant drop: first time today claims, second time same day is suppressed, next day claims again.
    expect(await claimDailyInstantAlerts([flour], { alertLog, now: day1 })).toHaveLength(1);
    expect(await claimDailyInstantAlerts([flour], { alertLog, now: day1 })).toHaveLength(0);
    expect(await claimDailyInstantAlerts([flour], { alertLog, now: day2 })).toHaveLength(1);

    // Daily digest: 0 items -> skipped; with items -> sent once per day; second run same day -> skipped.
    const store = fakeStore();
    await known(store, admin, ["Dashboard", "Inventory"]);
    await known(store, imsInvManager, ["Dashboard", "Inventory"]);
    const { gateway, emails } = fakeGateway();

    const empty = await sendDailyLowStockDigest({
      gateway,
      knownStaff: store,
      alertLog,
      now: day1,
      loadLowStock: async () => [],
    });
    expect(empty).toEqual({ sent: false, count: 0, date: "2026-12-09", reason: "no_low_stock" });
    expect(emails).toHaveLength(0);

    const first = await sendDailyLowStockDigest({
      gateway,
      knownStaff: store,
      alertLog,
      now: day1,
      loadLowStock: async () => [flour],
    });
    expect(first).toEqual({ sent: true, count: 1, date: "2026-12-09" });
    expect(emails.map((e) => e.to)).toEqual(["admin@example.com", "vince@example.com"]);
    expect(emails[0].title).toBe("Daily low-stock review: Flour");

    const second = await sendDailyLowStockDigest({
      gateway,
      knownStaff: store,
      alertLog,
      now: day1,
      loadLowStock: async () => [flour],
    });
    expect(second).toEqual({ sent: false, count: 1, date: "2026-12-09", reason: "already_sent_today" });
    expect(emails).toHaveLength(2);

    const nextDay = await sendDailyLowStockDigest({
      gateway,
      knownStaff: store,
      alertLog,
      now: day2,
      loadLowStock: async () => [flour],
    });
    expect(nextDay).toEqual({ sent: true, count: 1, date: "2026-12-10" });
    expect(emails).toHaveLength(4);
  });
});
