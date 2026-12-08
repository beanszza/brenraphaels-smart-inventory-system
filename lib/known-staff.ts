import { MODULES, type Module } from "@/lib/portal/config";
import type { Staff } from "@/lib/portal/client";

export type KnownStaffRecord = {
  staffId: string;
  name: string;
  username: string;
  email?: string;
  role?: string | null;
  modules: Module[];
};

/** Where Known Staff is kept; replaced with a fake in tests. */
export interface KnownStaffStore {
  upsert(record: KnownStaffRecord): Promise<void>;
  holding(module: Module): Promise<KnownStaffRecord[]>;
  all?(): Promise<KnownStaffRecord[]>;
}

const isModule = (value: string): value is Module => (MODULES as readonly string[]).includes(value);

/**
 * Records or refreshes a Staff member with the Modules they hold right now. Called at sign-in.
 * Known Staff only decides who to notify and never grants access.
 */
export async function recordKnownStaff(
  staff: Staff,
  modules: Module[],
  store: KnownStaffStore = prismaKnownStaff,
): Promise<void> {
  await store.upsert({
    staffId: staff.id,
    name: staff.name,
    username: staff.username,
    email: staff.email,
    ...(staff.role ? { role: staff.role } : {}),
    modules,
  });
}

/** Staff IMS has seen sign in who held the Module then; they may since have lost it. */
export async function knownStaffHolding(
  module: Module,
  store: KnownStaffStore = prismaKnownStaff,
): Promise<KnownStaffRecord[]> {
  return store.holding(module);
}

/** All Staff IMS has seen sign in. */
export async function allKnownStaff(
  store: KnownStaffStore = prismaKnownStaff,
): Promise<KnownStaffRecord[]> {
  if (store.all) return store.all();
  return store.holding("Dashboard");
}

function mapKnownStaffRow(row: {
  StaffId: string;
  Name: string;
  Username: string;
  Email: string;
  Role: string | null;
  Modules: string[];
}): KnownStaffRecord {
  return {
    staffId: row.StaffId,
    name: row.Name,
    username: row.Username,
    email: row.Email,
    ...(row.Role ? { role: row.Role } : {}),
    modules: row.Modules.filter(isModule),
  };
}

export const prismaKnownStaff: KnownStaffStore = {
  async upsert(record) {
    const { prisma } = await import("@/lib/prisma");
    const data = {
      Name: record.name,
      Username: record.username,
      Email: record.email ?? "",
      Role: record.role ?? null,
      Modules: record.modules,
      SeenAt: new Date(),
    };
    await prisma.knownStaff.upsert({
      where: { StaffId: record.staffId },
      create: { StaffId: record.staffId, ...data },
      update: data,
    });
  },

  async holding(module) {
    const { prisma } = await import("@/lib/prisma");
    const rows = await prisma.knownStaff.findMany({ where: { Modules: { has: module } } });
    return rows.map(mapKnownStaffRow);
  },

  async all() {
    const { prisma } = await import("@/lib/prisma");
    const rows = await prisma.knownStaff.findMany();
    return rows.map(mapKnownStaffRow);
  },
};
