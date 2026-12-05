"use client";

import React from "react";
import {
  Eye,
  MoreHorizontal,
  Ban,
  CheckCircle2,
  XCircle,
  PackageMinus,
  Download,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SWOStatusBadge } from "./SWOStatusBadge";
import { downloadStockWriteOffPdf } from "./downloadStockWriteOffPdf";
import type { StockWriteOffDto } from "./types";

interface ActionItem {
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  destructive?: boolean;
}

interface SWOTableProps {
  writeOffs: StockWriteOffDto[];
  isAdmin: boolean;
  isImsManager: boolean;
  isRequestsTab?: boolean;
  onView: (swo: StockWriteOffDto) => void;
  onApprove?: (swo: StockWriteOffDto) => void;
  onReject?: (swo: StockWriteOffDto) => void;
  onCancel?: (swo: StockWriteOffDto) => void;
  onRemoveFromInventory?: (swo: StockWriteOffDto) => void;
}

export function SWOTable({
  writeOffs,
  isAdmin,
  isImsManager,
  isRequestsTab = false,
  onView,
  onApprove,
  onReject,
  onCancel,
  onRemoveFromInventory,
}: SWOTableProps) {
  const fmtDate = (d?: string | null) =>
    d
      ? new Date(d).toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
          year: "numeric",
        })
      : "—";

  const fmtMoney = (n: number) =>
    `₱${Number(n || 0).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  return (
    <div className="overflow-x-auto custom-scrollbar">
      <table className="w-full min-w-[820px] border-collapse">
        <thead>
          <tr className="border-b border-divider">
            <th className="sticky left-0 z-20 bg-surface pb-3 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap min-w-[145px]">
              Write-Off No.
            </th>
            <th className="pb-3 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">
              Request date
            </th>
            <th className="pb-3 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">
              Requested by
            </th>
            <th className="pb-3 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap min-w-[180px]">
              Item
            </th>
            <th className="pb-3 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap min-w-[165px]">
              Batch / lot
            </th>
            <th className="pb-3 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">
              Reasons
            </th>
            <th className="pb-3 pt-1 pr-4 type-table-header text-ink-muted text-left whitespace-nowrap">
              Status
            </th>
            <th className="w-16 pb-3 pt-1 pl-4 type-table-header text-ink-muted text-center whitespace-nowrap">
              Actions
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-divider">
          {writeOffs.length === 0 ? (
            <tr>
              <td
                colSpan={8}
                className="py-12 text-center type-body text-ink-muted"
              >
                No stock write-off records found.
              </td>
            </tr>
          ) : (
            writeOffs.map((swo) => {
              const isPending = swo.status === "Pending Approval";
              const isApproved = swo.status === "Approved";
              const isRemoved = swo.status === "Removed";
              const distinctReasons = Array.from(
                new Set(
                  swo.items.flatMap((it) =>
                    it.lines.map((l) =>
                      l.reason === "Other" && l.reasonOther ? `Other (${l.reasonOther})` : l.reason
                    )
                  )
                )
              );

              const actions: ActionItem[] = [
                {
                  label: "View Details",
                  icon: <Eye className="w-4 h-4 text-ink" />,
                  onClick: () => onView(swo),
                },
              ];

              // Admin can ONLY approve/reject in the Requests tab (viewing only on all other tabs)
              if (isAdmin && isRequestsTab && isPending) {
                if (onApprove) {
                  actions.push({
                    label: "Approve",
                    icon: <CheckCircle2 className="w-4 h-4 text-ink" />,
                    onClick: () => onApprove(swo),
                  });
                }
                if (onReject) {
                  actions.push({
                    label: "Reject",
                    icon: <XCircle className="w-4 h-4 text-destructive" />,
                    onClick: () => onReject(swo),
                    destructive: true,
                  });
                }
              }

              // IMS Manager: Remove Items in Inventory on Approved SWO
              if (isImsManager && isApproved && onRemoveFromInventory) {
                actions.push({
                  label: "Remove Items in Inventory",
                  icon: <PackageMinus className="w-4 h-4 text-ink" />,
                  onClick: () => onRemoveFromInventory(swo),
                });
              }

              // IMS Manager: Cancel only while Pending Approval
              if (isImsManager && isPending && onCancel) {
                actions.push({
                  label: "Cancel Request",
                  icon: <Ban className="w-4 h-4 text-destructive" />,
                  onClick: () => onCancel(swo),
                  destructive: true,
                });
              }

              // Download PDF report strictly when completely removed in the Removed tab
              if (isRemoved) {
                actions.push({
                  label: "Download SWO Report (PDF)",
                  icon: <Download className="w-4 h-4 text-ink" />,
                  onClick: () => {
                    downloadStockWriteOffPdf(swo);
                  },
                });
              }

              const allItemNames = swo.items.map((it) => it.itemName);
              const primaryItemName = allItemNames[0] || "—";
              const extraItemsCount = Math.max(0, allItemNames.length - 1);

              const allLots = swo.items.flatMap((it) => it.lines.map((l) => l.lotCode));
              const primaryLotCode = allLots[0] || "—";
              const extraLotsCount = Math.max(0, allLots.length - 1);

              return (
                <tr key={swo.writeOffId} className="hover:bg-page transition-colors group">
                  {/* SWO Number */}
                  <td className="sticky left-0 z-10 bg-surface group-hover:bg-page transition-colors py-3.5 pr-4 type-body font-medium text-primary whitespace-nowrap tabular-nums min-w-[145px]">
                    <button
                      type="button"
                      onClick={() => onView(swo)}
                      className="hover:underline text-left font-medium text-primary cursor-pointer"
                    >
                      {swo.swoNumber}
                    </button>
                  </td>

                  {/* Request Date */}
                  <td className="py-3.5 pr-4 type-body text-ink whitespace-nowrap">
                    {fmtDate(swo.requestedAt)}
                  </td>

                  {/* Requested By */}
                  <td className="py-3.5 pr-4 type-body text-ink whitespace-nowrap">
                    {swo.requestedByName || swo.requestedBy}
                  </td>

                  {/* Item */}
                  <td className="py-3.5 pr-4 type-body text-ink max-w-[230px]">
                    <div
                      className="truncate text-ink"
                      title={allItemNames.join(", ")}
                    >
                      {primaryItemName}
                    </div>
                    {extraItemsCount > 0 && (
                      <div
                        className="mt-0.5 type-caption text-ink-muted whitespace-nowrap"
                        title={allItemNames.join(", ")}
                      >
                        +{extraItemsCount} more {extraItemsCount === 1 ? "item" : "items"}
                      </div>
                    )}
                  </td>

                  {/* Batch / Lot */}
                  <td className="py-3.5 pr-4 type-body text-ink max-w-[200px]">
                    <div
                      className="truncate text-ink tabular-nums"
                      title={allLots.join(", ")}
                    >
                      {primaryLotCode}
                    </div>
                    {extraLotsCount > 0 && (
                      <div
                        className="mt-0.5 type-caption text-ink-muted whitespace-nowrap"
                        title={allLots.join(", ")}
                      >
                        +{extraLotsCount} more {extraLotsCount === 1 ? "lot" : "lots"}
                      </div>
                    )}
                  </td>

                  {/* Reasons */}
                  <td className="py-3.5 pr-4 type-body text-ink-muted max-w-[150px]">
                    <span
                      className="block truncate"
                      title={distinctReasons.join(", ")}
                    >
                      {distinctReasons.join(", ") || "—"}
                    </span>
                  </td>

                  {/* Status */}
                  <td className="py-3.5 pr-4 whitespace-nowrap">
                    <SWOStatusBadge status={swo.status} />
                  </td>

                  {/* Actions */}
                  <td className="w-16 py-3.5 pl-4 text-center whitespace-nowrap">
                    {actions.length === 1 ? (
                      <button
                        type="button"
                        onClick={actions[0].onClick}
                        title="View Details"
                        className="p-1.5 rounded-control text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer"
                      >
                        <Eye size={18} />
                      </button>
                    ) : (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            aria-label={`Actions for ${swo.swoNumber}`}
                            className="p-1.5 rounded-control text-ink-muted hover:text-ink hover:bg-subtle transition-colors focus:outline-none cursor-pointer"
                          >
                            <MoreHorizontal size={18} />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                          align="end"
                          sideOffset={6}
                          className="w-max min-w-[220px] p-1.5 space-y-1"
                        >
                          {actions.map((act, idx) => (
                            <DropdownMenuItem
                              key={idx}
                              onClick={act.onClick}
                              className={`h-auto min-h-9 px-3 py-2 gap-2.5 whitespace-nowrap cursor-pointer type-body-secondary ${
                                act.destructive
                                  ? "text-destructive focus:text-destructive"
                                  : "text-ink"
                              }`}
                            >
                              {act.icon}
                              <span>{act.label}</span>
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}
