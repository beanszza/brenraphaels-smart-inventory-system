import type { Staff } from "@/lib/portal/client";

function normalizedRole(staff?: Staff | null): string {
  return typeof staff?.role === "string" ? staff.role.trim().toLowerCase() : "";
}

export function isAdminStaff(staff?: Staff | null): boolean {
  if (!staff?.username) return false;
  const role = normalizedRole(staff);
  if (role === "admin" || role === "administrator" || role === "system administrator") return true;
  return staff.username.trim().toUpperCase() === "2026-ADMIN-001";
}

export function isQaStaff(staff?: Staff | null): boolean {
  if (!staff?.username) return false;
  if (isAdminStaff(staff)) return false;
  const role = normalizedRole(staff);
  if (role === "quality assurance" || role === "qa" || role === "qa staff") return true;
  return staff.username.trim().toUpperCase() === "2026-JP-008";
}

export function isImsManager(staff?: Staff | null): boolean {
  if (!staff?.username) return false;
  if (isAdminStaff(staff)) return false;
  const role = normalizedRole(staff);
  if (role === "ims manager" || role === "inventory manager") return true;
  return staff.username.trim().toUpperCase() === "2026-VM-007";
}

export function isHeadCook(staff?: Staff | null): boolean {
  if (!staff?.username) return false;
  if (isAdminStaff(staff)) return false;
  const role = normalizedRole(staff);
  if (role === "head cook" || role === "headcook") return true;
  return staff.username.trim().toUpperCase() === "2026-BD-009";
}

export type ImsRoleLabel = "Admin" | "IMS Manager" | "Quality Assurance" | "Head Cook";

export function getStaffRoleLabel(staff?: Staff | null): string | null {
  if (!staff) return null;
  if (isAdminStaff(staff)) return "Admin";
  if (isImsManager(staff)) return "IMS Manager";
  if (isQaStaff(staff)) return "Quality Assurance";
  if (isHeadCook(staff)) return "Head Cook";
  if (typeof staff.role === "string" && staff.role.trim()) return staff.role.trim();
  return null;
}

