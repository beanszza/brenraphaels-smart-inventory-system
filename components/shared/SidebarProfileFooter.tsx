"use client";

import React, { useState } from "react";
import { Loader2, LogOut } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getStaffRoleLabel } from "@/lib/auth-roles";
import { LOGOUT_PATH } from "@/lib/portal/config";
import type { Staff } from "@/lib/portal/client";

export function SidebarProfileFooter({ staff }: { staff: Staff }) {
  const [loggingOut, setLoggingOut] = useState(false);
  const role = getStaffRoleLabel(staff);
  const initials = staff.name
    .split(" ")
    .filter(Boolean)
    .map((n) => n[0])
    .join("")
    .substring(0, 2)
    .toUpperCase();

  return (
    <div className="w-full space-y-3">
      <div className="flex items-center gap-3 rounded-xl border border-sidebar-border bg-background p-3 shadow-xs">
        <Avatar className="size-12 shrink-0">
          <AvatarFallback className="bg-primary text-primary-foreground text-sm font-semibold">
            {initials}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="truncate text-sm font-bold leading-tight text-zinc-900 dark:text-ink">{staff.name}</p>
          <p className="truncate text-xs leading-tight text-zinc-500 dark:text-ink-muted">{staff.username}</p>
          <p className="truncate text-xs leading-tight text-zinc-500 dark:text-ink-muted">{staff.email || "No email"}</p>
          {role && (
            <Badge variant="secondary" className="mt-1 h-auto w-fit px-2 py-0 text-[11px] leading-4 font-semibold">
              {role}
            </Badge>
          )}
        </div>
      </div>
      <form action={LOGOUT_PATH} method="post" onSubmit={() => setLoggingOut(true)}>
        <Button type="submit" variant="outline" className="w-full h-9 rounded-md text-sm font-medium shadow-xs cursor-pointer" disabled={loggingOut}>
          {loggingOut ? <Loader2 aria-hidden className="animate-spin size-4" /> : <LogOut aria-hidden className="size-4" />}
          {loggingOut ? "Logging out…" : "Log out"}
        </Button>
      </form>
    </div>
  );
}
