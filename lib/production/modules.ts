import type { Module } from "@/lib/portal/config";

/**
 * Every Module that may use production actions. Before the split one Production & Quality grant
 * opened every action, and no action checks a role; the three tab Modules keep that same reach.
 * The legacy Module is first so the common case is a single Portal check.
 */
export const PRODUCTION_MODULES = [
  "Production & Quality",
  "Production Operations",
  "Kitchen Operations",
  "Quality Control",
] as const satisfies readonly Module[];
