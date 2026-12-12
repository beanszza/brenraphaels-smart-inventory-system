import Image from "next/image";

import { cn } from "@/lib/utils";

const SYSTEM_NAMES = {
  CREOMS: "Customer Relation & Ecommerce Ordering Management System",
  HRMS: "Human Resource Management System",
  IMS: "Inventory Management System",
  POS: "Point of Sale System",
  "Enterprise Suite": "Enterprise Suite",
} as const;

export type BrandSystem = keyof typeof SYSTEM_NAMES;

/** The short names the purple sidebar shows under "Bren Raphael's" (owner's design, 2026-12-12). */
export const SHORT_SYSTEM_NAMES: Record<BrandSystem, string> = {
  CREOMS: "CREO Management System",
  HRMS: "HR Management System",
  IMS: "Inventory Management System",
  POS: "Point of Sale System",
  "Enterprise Suite": "Enterprise Portal",
};

/**
 * The Figma "Logo/Lockup": chef tile, "Bren Raphael's" and the system name beside it.
 * Light is for white backgrounds, Dark for purple backgrounds. `short` shows the sidebar's short,
 * sentence-case system name instead of the full uppercase one.
 */
export function BrandLockup({
  system,
  tone = "Light",
  short = false,
  className,
}: {
  system: BrandSystem;
  tone?: "Light" | "Dark";
  short?: boolean;
  className?: string;
}) {
  const dark = tone === "Dark";

  return (
    <div className={cn("flex items-center gap-3 text-left", className)}>
      <div
        className={cn(
          "relative size-12 shrink-0 overflow-hidden rounded-[12px] bg-surface",
          !dark && "border border-brand-lockup-tile-border",
        )}
      >
        <Image
          src="/images/brand/logo-tile.png"
          alt=""
          fill
          sizes="48px"
          className="object-contain p-[3px]"
        />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-[3px] font-semibold">
        <p
          className={cn(
            "whitespace-nowrap font-brand type-wordmark leading-normal",
            dark ? "text-brand-lockup-wordmark-dark" : "text-brand-lockup-wordmark-light",
          )}
          style={{ fontVariationSettings: '"SOFT" 0, "WONK" 1' }}
        >
          Bren Raphael&apos;s
        </p>
        <p
          className={cn(
            short ? "truncate text-[13px] font-normal leading-tight" : "type-brand-caption",
            dark
              ? short
                ? "text-[#e5d8f3]"
                : "text-brand-lockup-caption-dark"
              : "text-brand-lockup-caption-light",
          )}
        >
          {short ? SHORT_SYSTEM_NAMES[system] : SYSTEM_NAMES[system]}
        </p>
      </div>
    </div>
  );
}
