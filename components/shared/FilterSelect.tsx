"use client";

import type { ReactNode } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

export interface FilterOption {
  value: string;
  label: ReactNode;
}

/** The compact filter/sort trigger every list uses ("All roles ▾"). Form selects keep the full-size SelectTrigger. */
export const FILTER_TRIGGER =
  "h-9 w-auto min-w-[120px] gap-2 rounded-control border-border bg-surface px-3 type-body text-ink shadow-none";

export function FilterSelect({
  label,
  value,
  onChange,
  options,
  prefix,
  placeholder,
  className,
  disabled,
}: {
  /** For screen readers. */
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly FilterOption[];
  /** Shown muted before the value, e.g. "Category:". */
  prefix?: ReactNode;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger aria-label={label} className={cn(FILTER_TRIGGER, className)}>
        <span className="flex items-center gap-1.5 truncate">
          {prefix && <span className="mr-1 text-ink-muted">{prefix}</span>}
          <SelectValue placeholder={placeholder} />
        </span>
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
