"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface StatusTab<K extends string = string> {
  key: K;
  label: ReactNode;
  /** Left out, no count chip shows. */
  count?: ReactNode;
  disabled?: boolean;
  /** URL-driven tab: renders a prefetched Link with aria-current instead of a button. */
  href?: string;
}

const TAB =
  "-mb-px flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 py-3 type-tab outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";
const ON = "border-primary font-semibold text-primary";
const OFF = "border-transparent font-medium text-ink-secondary hover:text-ink cursor-pointer";

function Count({ value, active }: { value: ReactNode; active: boolean }) {
  return (
    <span
      className={cn(
        "rounded-pill px-1.5 type-tab-count",
        active ? "bg-primary text-primary-foreground" : "bg-accent text-ink-muted",
      )}
    >
      {value}
    </span>
  );
}

/**
 * The one tab strip for every screen (the Portal "Account requests" look): underline tabs in a white card,
 * with an optional filter row (children) under a divider. `plain` drops the card for module-level tabs.
 */
export function StatusTabs<K extends string>({
  label,
  tabs,
  active,
  onSelect,
  children,
  actions,
  plain = false,
  className,
}: {
  label: string;
  tabs: readonly StatusTab<K>[];
  active: K | undefined;
  onSelect?: (key: K) => void;
  children?: ReactNode;
  /** Shown at the right end of the tab strip, e.g. a "Transaction History" button. */
  actions?: ReactNode;
  plain?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("shrink-0", !plain && "rounded-card border border-border bg-surface", className)}>
      {tabs.length > 0 && (
        <div
          aria-label={label}
          role="tablist"
          className={cn(
            "flex gap-5 overflow-x-auto custom-scrollbar",
            plain ? "border-b border-border" : "px-4",
            !plain && children && "border-b border-border",
          )}
        >
          {tabs.map((tab) => {
            const on = tab.key === active;
            const body = (
              <>
                {tab.label}
                {tab.count !== undefined && <Count active={on} value={tab.count} />}
              </>
            );
            if (tab.href) {
              return (
                <Link
                  key={tab.key}
                  href={tab.href}
                  prefetch
                  aria-current={on ? "page" : undefined}
                  onClick={() => onSelect?.(tab.key)}
                  className={cn(TAB, on ? ON : OFF)}
                >
                  {body}
                </Link>
              );
            }
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={on}
                disabled={tab.disabled}
                onClick={() => onSelect?.(tab.key)}
                className={cn(TAB, on ? ON : OFF)}
              >
                {body}
              </button>
            );
          })}
          {actions && <div className="ml-auto flex shrink-0 items-center gap-2 py-1.5">{actions}</div>}
        </div>
      )}
      {children && <div className={plain ? "py-3" : "px-4 py-3"}>{children}</div>}
    </div>
  );
}

/** A filter card with no tabs: the same white card, holding only the filter row. */
export function FilterCard({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("rounded-card border border-border bg-surface px-4 py-3", className)}>{children}</div>;
}

/** The row inside a filter card: search first, dropdowns after, actions pushed right with `ml-auto`. */
export function FilterRow({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("flex flex-wrap items-center gap-3", className)}>{children}</div>;
}
