"use client";
import { ProductionSkeleton } from "./ProductionSkeleton";
import { listProductionQa as productionListProductionQa } from "@/app/actions/production/quality";
import { reviewProductionQa as productionReviewProductionQa } from "@/app/actions/production/quality";
import { actionResponse } from "@/lib/resources/action-response";

import React, { useState, useCallback, useMemo } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { AlertTriangle, Check, Download, History, RotateCw, X } from "lucide-react";
import { downloadProductionQaPdf, type ProductionQaPdfInput } from "./downloadProductionQaPdf";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SearchInput } from "@/components/shared/SearchInput";
import { toast } from "sonner";
import { useIsAdmin } from "@/context/StaffContext";

interface QaBatchRow {
  batchId: number;
  fgLotCode?: string | null;
  batchNumber?: string | null;
  reqNumber?: string | null;
  productName?: string | null;
  variant?: string | null;
  mfgDate?: string | null;
  expiryDate?: string | null;
  requestQty?: number | null;
  packedQty?: number | null;
  yieldPercentage?: number | null;
  status: string;
  qualityStatus?: string | null;
  qaReport?: ProductionQaPdfInput["qaReport"];
}

interface ProductionQaTabProps {
  initialRows: QaBatchRow[];
  currentUser: string;
}

const CHECKLIST_ITEMS = [
  { key: "sealIntegrity", label: "Packaging seal integrity & tightness" },
  { key: "labelClarity", label: "Label accuracy & expiry date clarity" },
  { key: "colorConsistency", label: "Visual appearance & color consistency" },
  { key: "flavorProfile", label: "Aroma & sensory flavor profile" },
  { key: "fillWeightTolerance", label: "Fill weight within tolerance bounds" },
] as const;

function getStatusPillClasses(status: string): string {
  if (status === "For QA") return "bg-status-purple-bg text-status-purple-fg";
  if (status === "Rejected") return "bg-status-red-bg text-status-red-fg";
  if (status === "Partial Pass") return "bg-status-amber-bg text-status-amber-fg";
  return "bg-status-green-bg text-status-green-fg";
}

function formatLotCode(batch: QaBatchRow): string {
  return (batch.fgLotCode || "").replace(/^FG-/i, "") || batch.batchNumber || "—";
}

function formatShortDate(raw?: string | null): string {
  if (!raw) return "—";
  const d = new Date(raw);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export default function ProductionQaTab({ initialRows, currentUser }: ProductionQaTabProps) {
  const isAdmin = useIsAdmin();
  const [allBatches, setBatches] = useState<QaBatchRow[]>(initialRows);
  const [loading, setLoading] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selectedBatchId, setSelectedBatchId] = useState<number | null>(
    initialRows.find((b) => b.status === "For QA")?.batchId ?? null
  );
  const [subTab, setSubTab] = useState<"pending" | "completed">("pending");

  // QA Form fields
  const [acceptedQty, setAcceptedQty] = useState<number>(
    initialRows.find((b) => b.status === "For QA")?.packedQty ?? 0
  );
  const [acceptedReason, setAcceptedReason] = useState<string>(
    "Meets All Sensory & Packaging Standards"
  );
  const [rejectedQty, setRejectedQty] = useState<number>(0);
  const [rejectedReason, setRejectedReason] = useState<string>("");
  const [remarks, setRemarks] = useState<string>("");
  const [checklist, setChecklist] = useState<Record<string, boolean>>({
    sealIntegrity: true,
    labelClarity: true,
    colorConsistency: true,
    flavorProfile: true,
    fillWeightTolerance: true,
  });
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [downloadingReport, setDownloadingReport] = useState<boolean>(false);
  const [confirmModal, setConfirmModal] = useState<boolean>(false);

  const handleDownloadQaReport = async (batch: QaBatchRow) => {
    try {
      setDownloadingReport(true);
      await downloadProductionQaPdf({
        lotCode: formatLotCode(batch),
        batchNumber: batch.batchNumber || "",
        reqNumber: batch.reqNumber || "",
        productName: batch.productName || "",
        variant: batch.variant || "",
        mfgDate: batch.mfgDate,
        expiryDate: batch.expiryDate,
        requestQty: Number(batch.requestQty || 0),
        packedQty: Number(batch.packedQty || 0),
        yieldPercentage: Number(batch.yieldPercentage || 0),
        batchStatus: batch.status || "",
        qualityStatus: batch.qualityStatus || null,
        qaReport: batch.qaReport || null,
      });
    } catch (err) {
      console.error("Failed to download QA report PDF:", err);
      toast.error("Unable to generate QA report PDF.");
    } finally {
      setDownloadingReport(false);
    }
  };

  // Fetch batches
  const fetchBatches = useCallback(async () => {
    setLoading(true);
    try {
      const res = await actionResponse(productionListProductionQa("status=all"));
      if (res.data?.success && Array.isArray(res.data.data)) {
        setBatches(res.data.data);
        if (res.data.data.length > 0 && !selectedBatchId) {
          setSelectedBatchId(res.data.data[0].batchId);
          setAcceptedQty(res.data.data[0].packedQty);
          setRejectedQty(0);
        }
      }
    } catch (err: unknown) {
      console.error(err);
      toast.error("Failed to load QA batches.");
    } finally {
      setLoading(false);
    }
  }, [selectedBatchId]);

  const pendingCount = allBatches.filter((b) => b.status === "For QA").length;
  const completedCount = allBatches.filter((b) => b.status !== "For QA").length;

  const tabBatches = useMemo(
    () =>
      allBatches.filter((b) =>
        subTab === "pending" ? b.status === "For QA" : b.status !== "For QA"
      ),
    [allBatches, subTab]
  );

  const batches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return tabBatches;
    return tabBatches.filter((b) => {
      const lot = formatLotCode(b).toLowerCase();
      return (
        lot.includes(q) ||
        (b.batchNumber && String(b.batchNumber).toLowerCase().includes(q)) ||
        (b.productName && String(b.productName).toLowerCase().includes(q)) ||
        (b.variant && String(b.variant).toLowerCase().includes(q)) ||
        (b.qaReport?.pqaNumber && String(b.qaReport.pqaNumber).toLowerCase().includes(q))
      );
    });
  }, [tabBatches, searchQuery]);

  const selectedBatch =
    batches.find((b) => b.batchId === selectedBatchId) ||
    tabBatches.find((b) => b.batchId === selectedBatchId) ||
    null;

  const checkedCount = CHECKLIST_ITEMS.filter((item) => checklist[item.key] ?? true).length;

  // When changing batch selection
  const handleSelectBatch = (b: QaBatchRow) => {
    setSelectedBatchId(b.batchId);
    setAcceptedQty(b.packedQty || 0);
    setRejectedQty(0);
    setRejectedReason("");
    setRemarks("");
  };

  const handleSwitchSubTab = (key: "pending" | "completed") => {
    setSubTab(key);
    setSearchQuery("");
    const nextList = allBatches.filter((b) =>
      key === "pending" ? b.status === "For QA" : b.status !== "For QA"
    );
    if (nextList.length > 0) {
      handleSelectBatch(nextList[0]);
    } else {
      setSelectedBatchId(null);
    }
  };

  // Submit QA Inspection
  const handleSubmitQa = async () => {
    if (!selectedBatch) return;

    const totalPacked = Number(selectedBatch.packedQty || 0);
    if (acceptedQty + rejectedQty !== totalPacked) {
      toast.error(
        `Accepted (${acceptedQty}) + Rejected (${rejectedQty}) must equal total packed units (${totalPacked}).`
      );
      return;
    }

    if (acceptedQty > 0 && !acceptedReason) {
      toast.error("Please select an acceptance reason.");
      return;
    }

    if (rejectedQty > 0 && !rejectedReason) {
      toast.error("Please select a rejection reason for rejected units.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await actionResponse(
        productionReviewProductionQa({
          batchId: selectedBatch.batchId,
          acceptedQuantity: acceptedQty,
          acceptedReason,
          rejectedQuantity: rejectedQty,
          rejectedReason,
          remarks,
          checklist,
          inspectorName: currentUser,
        })
      );

      if (res.data?.success) {
        toast.success(
          `QA inspection completed under ${res.data.data.pqaNumber}! Status: ${res.data.data.status}`
        );
        if (res.data.data.lossReportNumber) {
          toast.warning(
            `Loss report ${res.data.data.lossReportNumber} generated for rejected units.`
          );
        }
        setConfirmModal(false);
        setSelectedBatchId(null);
        fetchBatches();
      } else {
        toast.error(res.data?.message || "Failed to submit QA inspection.");
      }
    } catch (err: unknown) {
      console.error(err);
      const errMsg =
        err && typeof err === "object" && "response" in err
          ? (err as { response?: { data?: { message?: string } } }).response?.data?.message
          : undefined;
      toast.error(errMsg || "An error occurred.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5 animate-page-in">
      {/* ── Page Header ── */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="type-page-title text-ink">Quality Control</h1>
          <p className="mt-1 type-body text-ink-muted">
            Inspect finished production lots, verify sensory and packaging parameters, and approve for stock-in.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {isAdmin && (
            <Button
              asChild
              variant="outline"
              size="sm"
              className="flex items-center gap-1.5 rounded-control bg-surface border border-border px-3.5 py-2 type-label-button text-ink hover:bg-subtle transition-colors h-9 cursor-pointer shadow-none"
            >
              <Link href="/production-quality/logs">
                <History className="w-4 h-4 text-ink-secondary" /> Transaction History
              </Link>
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={fetchBatches}
            className="h-9 px-3.5 py-2 rounded-control border border-border bg-surface hover:bg-subtle type-label-button cursor-pointer text-ink shadow-none inline-flex items-center gap-1.5"
          >
            <RotateCw className={`w-3.5 h-3.5 text-ink-secondary ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </Button>
        </div>
      </div>

      {/* ── Unified Tabs & Search Bar ── */}
      <div className="rounded-card border border-border bg-surface">
        <div
          aria-label="Inspection view"
          role="tablist"
          className="flex items-center gap-6 px-4 border-b border-divider"
        >
          {(
            [
              { key: "pending" as const, label: "Pending inspection", count: pendingCount },
              { key: "completed" as const, label: "Cleared / completed QA", count: completedCount },
            ] as const
          ).map((tab) => {
            const on = subTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => handleSwitchSubTab(tab.key)}
                className={`relative flex shrink-0 items-center gap-2 whitespace-nowrap py-3 type-tab outline-none transition-colors cursor-pointer ${
                  on
                    ? "font-semibold text-primary"
                    : "font-medium text-ink-secondary hover:text-ink"
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`rounded-pill px-1.5 type-tab-count tabular-nums ${
                    on ? "bg-primary text-primary-foreground" : "bg-accent text-ink-muted"
                  }`}
                >
                  {tab.count}
                </span>
                {on && (
                  <span className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-primary rounded-full" />
                )}
              </button>
            );
          })}
        </div>

        <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <SearchInput
            aria-label="Search production lots"
            placeholder="Search lot code, batch number, or product..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full sm:max-w-sm"
          />
          <span className="type-caption text-ink-muted tabular-nums shrink-0">
            {batches.length === tabBatches.length
              ? `${tabBatches.length} ${tabBatches.length === 1 ? "batch" : "batches"}`
              : `Showing ${batches.length} of ${tabBatches.length} batches`}
          </span>
        </div>
      </div>

      {/* ── Main Master-Detail Workspace ── */}
      <div className="grid grid-cols-1 lg:grid-cols-[300px_minmax(0,1fr)] gap-5 items-start">
        {/* Left Queue */}
        <div className="rounded-card border border-border bg-surface overflow-hidden">
          <div className="px-4 py-3 border-b border-divider flex items-center justify-between">
            <h2 className="type-subsection text-ink">
              {subTab === "pending" ? "Awaiting QA" : "Inspected lots"}
            </h2>
            <span className="type-caption text-ink-muted tabular-nums">
              {batches.length}
            </span>
          </div>

          <div className="divide-y divide-divider max-h-[calc(100vh-300px)] min-h-[240px] overflow-y-auto custom-scrollbar">
            {loading ? (
              <div className="p-4">
                <ProductionSkeleton />
              </div>
            ) : batches.length === 0 ? (
              <div className="px-5 py-10 text-center type-body-secondary text-ink-muted">
                {searchQuery.trim()
                  ? "No lots match your search."
                  : "No batches found in this view."}
              </div>
            ) : (
              batches.map((b) => {
                const isSelected = b.batchId === selectedBatch?.batchId;
                return (
                  <button
                    key={b.batchId}
                    type="button"
                    onClick={() => handleSelectBatch(b)}
                    className={`w-full text-left px-4 py-3 transition-colors cursor-pointer block border-l-[3px] ${
                      isSelected
                        ? "bg-tint-selected border-l-primary"
                        : "bg-surface border-l-transparent hover:bg-page"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`type-body-strong truncate block tabular-nums ${
                          isSelected ? "text-primary" : "text-ink"
                        }`}
                      >
                        {formatLotCode(b)}
                      </span>
                      <span
                        className={`shrink-0 px-2 py-0.5 rounded-pill type-badge-compact ${getStatusPillClasses(
                          b.status
                        )}`}
                      >
                        {b.status}
                      </span>
                    </div>
                    <p className="mt-1 type-body-secondary text-ink-secondary truncate">
                      {b.productName}
                    </p>
                    <div className="mt-1 flex items-center justify-between type-caption text-ink-muted tabular-nums">
                      <span>{Number(b.packedQty).toLocaleString()} packed</span>
                      <span>Yield {Number(b.yieldPercentage).toFixed(1)}%</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Inspection Sheet (Single Organized Card) */}
        <div className="min-w-0 w-full">
          {selectedBatch ? (
            <div className="rounded-card border border-border bg-surface overflow-hidden animate-in fade-in">
              {/* Section 1: Lot Header & Key Details */}
              <div className="px-6 py-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                    <h2 className="type-modal-title text-ink tabular-nums">
                      {formatLotCode(selectedBatch)}
                    </h2>
                    <span
                      className={`px-2.5 py-0.5 rounded-pill type-badge ${getStatusPillClasses(
                        selectedBatch.status
                      )}`}
                    >
                      {selectedBatch.status}
                    </span>
                  </div>
                  {subTab === "completed" && selectedBatch.qaReport?.pqaNumber && (
                    <span className="inline-flex items-center rounded-pill bg-subtle px-2.5 py-0.5 type-badge-compact text-ink-secondary tabular-nums">
                      {selectedBatch.qaReport.pqaNumber}
                    </span>
                  )}
                </div>

                <p className="mt-1 type-body-secondary text-ink-muted">
                  {selectedBatch.productName}
                  {selectedBatch.variant ? ` · ${selectedBatch.variant}` : ""}
                  {selectedBatch.batchNumber ? ` · Batch ${selectedBatch.batchNumber}` : ""}
                </p>

                {/* Clean 5-column metadata strip */}
                <dl className="mt-4 pt-4 border-t border-divider grid grid-cols-2 sm:grid-cols-5 gap-x-4 gap-y-3">
                  <div>
                    <dt className="type-caption text-ink-muted">Mfg date</dt>
                    <dd className="mt-0.5 type-body-secondary font-medium text-ink tabular-nums">
                      {formatShortDate(selectedBatch.mfgDate)}
                    </dd>
                  </div>
                  <div>
                    <dt className="type-caption text-ink-muted">Expiry date</dt>
                    <dd className="mt-0.5 type-body-secondary font-medium text-ink tabular-nums">
                      {formatShortDate(selectedBatch.expiryDate)}
                    </dd>
                  </div>
                  <div>
                    <dt className="type-caption text-ink-muted">Request qty</dt>
                    <dd className="mt-0.5 type-body-secondary font-medium text-ink tabular-nums">
                      {Number(selectedBatch.requestQty).toLocaleString()}
                    </dd>
                  </div>
                  <div>
                    <dt className="type-caption text-ink-muted">Packed qty</dt>
                    <dd className="mt-0.5 type-body-secondary font-medium text-ink tabular-nums">
                      {Number(selectedBatch.packedQty).toLocaleString()}
                    </dd>
                  </div>
                  <div>
                    <dt className="type-caption text-ink-muted">Yield</dt>
                    <dd className="mt-0.5 type-body-secondary font-medium text-ink tabular-nums">
                      {Number(selectedBatch.yieldPercentage).toFixed(1)}%
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Section 2+: Pending QA Form OR Completed QA Summary */}
              {subTab === "pending" ? (
                <>
                  {/* QA Review Quantities */}
                  <div className="px-6 py-5 border-t border-divider space-y-4">
                    <div>
                      <h3 className="type-subsection text-ink">QA review</h3>
                      <p className="mt-0.5 type-caption text-ink-muted">
                        Record passed and rejected counts. Passed units proceed to stock-in; rejected units are logged to loss &amp; disposal.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                      {/* Accepted Column */}
                      <div className="space-y-3">
                        <div className="space-y-1.5">
                          <Label className="type-label-field text-ink">
                            Accepted <span className="text-destructive">*</span>
                          </Label>
                          <div className="relative">
                            <Input
                              type="number"
                              min="0"
                              max={Number(selectedBatch.packedQty || 0)}
                              value={acceptedQty}
                              onChange={(e) => {
                                const val = Math.max(0, Number(e.target.value));
                                setAcceptedQty(val);
                                setRejectedQty(Math.max(0, Number(selectedBatch.packedQty || 0) - val));
                              }}
                              className="h-9 pr-14 rounded-control border-input bg-surface type-body-secondary font-semibold tabular-nums text-ink shadow-none"
                            />
                            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 type-caption text-ink-muted">
                              units
                            </span>
                          </div>
                        </div>

                        {acceptedQty > 0 && (
                          <div className="space-y-1.5">
                            <Label className="type-label-field text-ink">Acceptance reason</Label>
                            <Select value={acceptedReason} onValueChange={setAcceptedReason}>
                              <SelectTrigger className="h-9 w-full rounded-control border-input bg-surface type-body-secondary text-ink shadow-none">
                                <SelectValue placeholder="Select reason" />
                              </SelectTrigger>
                              <SelectContent className="bg-surface border-border text-ink type-body-secondary">
                                <SelectItem value="Meets All Sensory & Packaging Standards" className="type-body-secondary">
                                  Meets All Sensory &amp; Packaging Standards
                                </SelectItem>
                                <SelectItem value="Approved with Minor Packaging Tolerance" className="type-body-secondary">
                                  Approved with Minor Packaging Tolerance
                                </SelectItem>
                                <SelectItem value="Within Critical Chemical & Physical Limits" className="type-body-secondary">
                                  Within Critical Chemical &amp; Physical Limits
                                </SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        )}
                      </div>

                      {/* Rejected Column */}
                      <div className="space-y-3">
                        <div className="space-y-1.5">
                          <Label className="type-label-field text-ink">
                            Rejected <span className="text-destructive">*</span>
                          </Label>
                          <div className="relative">
                            <Input
                              type="number"
                              min="0"
                              max={Number(selectedBatch.packedQty || 0)}
                              value={rejectedQty}
                              onChange={(e) => {
                                const val = Math.max(0, Number(e.target.value));
                                setRejectedQty(val);
                                setAcceptedQty(Math.max(0, Number(selectedBatch.packedQty || 0) - val));
                              }}
                              className={`h-9 pr-14 rounded-control border-input bg-surface type-body-secondary font-semibold tabular-nums shadow-none ${
                                rejectedQty > 0 ? "text-destructive" : "text-ink"
                              }`}
                            />
                            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 type-caption text-ink-muted">
                              units
                            </span>
                          </div>
                        </div>

                        {rejectedQty > 0 && (
                          <div className="space-y-1.5">
                            <Label className="type-label-field text-ink">
                              Rejection reason <span className="text-destructive">*</span>
                            </Label>
                            <Select value={rejectedReason} onValueChange={setRejectedReason}>
                              <SelectTrigger className="h-9 w-full rounded-control border-input bg-surface type-body-secondary text-ink shadow-none">
                                <SelectValue placeholder="Select defect reason" />
                              </SelectTrigger>
                              <SelectContent className="bg-surface border-border text-ink type-body-secondary">
                                <SelectItem value="Improper Seal / Leakage" className="type-body-secondary">
                                  Improper Seal / Leakage
                                </SelectItem>
                                <SelectItem value="Off-Flavor / Color Discrepancy" className="type-body-secondary">
                                  Off-Flavor / Color Discrepancy
                                </SelectItem>
                                <SelectItem value="Contamination / Foreign Matter" className="type-body-secondary">
                                  Contamination / Foreign Matter
                                </SelectItem>
                                <SelectItem value="Incorrect Fill Weight / Volume" className="type-body-secondary">
                                  Incorrect Fill Weight / Volume
                                </SelectItem>
                                <SelectItem value="Damaged Jar / Cap / Label" className="type-body-secondary">
                                  Damaged Jar / Cap / Label
                                </SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        )}
                      </div>
                    </div>

                    {rejectedQty > 0 && (
                      <div className="rounded-inner border border-notice-warning-border bg-notice-warning-bg px-3.5 py-2.5 flex items-start gap-2.5 type-caption font-medium text-notice-warning-text">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-warning" />
                        <span>
                          {rejectedQty.toLocaleString()}{" "}
                          {rejectedQty === 1 ? "rejected unit" : "rejected units"} will automatically log a Loss Report in Loss &amp; Disposal.
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Checklist */}
                  <div className="px-6 py-5 border-t border-divider space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="type-subsection text-ink">Quality inspection checklist</h3>
                      <span className="type-caption text-ink-muted tabular-nums">
                        {checkedCount} of {CHECKLIST_ITEMS.length} checked
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5">
                      {CHECKLIST_ITEMS.map((item) => (
                        <label
                          key={item.key}
                          className="flex items-center gap-2.5 type-body-secondary text-ink cursor-pointer select-none"
                        >
                          <input
                            type="checkbox"
                            checked={checklist[item.key] ?? true}
                            onChange={(e) =>
                              setChecklist((prev) => ({
                                ...prev,
                                [item.key]: e.target.checked,
                              }))
                            }
                            className="h-4 w-4 rounded border-input accent-primary focus:ring-focus cursor-pointer"
                          />
                          <span>{item.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  {/* Remarks */}
                  <div className="px-6 py-5 border-t border-divider space-y-1.5">
                    <Label className="type-label-field text-ink">
                      Remarks <span className="type-caption font-normal text-ink-muted">(Optional)</span>
                    </Label>
                    <Textarea
                      placeholder="Add sensory findings, inspector observations..."
                      rows={2}
                      value={remarks}
                      onChange={(e) => setRemarks(e.target.value)}
                      className="rounded-control border-input bg-surface type-body-secondary text-ink placeholder:text-ink-muted shadow-none resize-none"
                    />
                  </div>

                  {/* Bottom Footer Bar */}
                  <div className="px-6 py-4 bg-page border-t border-divider flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <span className="type-caption text-ink-muted tabular-nums">
                      {rejectedQty > 0
                        ? `${acceptedQty.toLocaleString()} accepted for stock-in · ${rejectedQty.toLocaleString()} rejected to loss & disposal.`
                        : `Approving ${acceptedQty.toLocaleString()} of ${Number(
                            selectedBatch.packedQty
                          ).toLocaleString()} packed units for stock-in.`}
                    </span>

                    {!isAdmin ? (
                      <Button
                        type="button"
                        disabled={submitting}
                        onClick={() => {
                          const totalPacked = Number(selectedBatch.packedQty || 0);
                          if (acceptedQty + rejectedQty !== totalPacked) {
                            toast.error(
                              `Accepted (${acceptedQty}) + Rejected (${rejectedQty}) must equal total packed units (${totalPacked}).`
                            );
                            return;
                          }
                          if (acceptedQty > 0 && !acceptedReason) {
                            toast.error("Please select an acceptance reason.");
                            return;
                          }
                          if (rejectedQty > 0 && !rejectedReason) {
                            toast.error("Please select a rejection reason for rejected units.");
                            return;
                          }
                          setConfirmModal(true);
                        }}
                        className="h-9 px-4 rounded-control bg-primary hover:bg-primary-hover text-on-brand type-label-button transition-colors cursor-pointer disabled:opacity-50 shrink-0 shadow-none"
                      >
                        Confirm &amp; sign off QA review
                      </Button>
                    ) : (
                      <span className="type-caption text-ink-muted italic">
                        Admin view-only mode (Inspection operated by Quality Assurance Officer)
                      </span>
                    )}
                  </div>
                </>
              ) : (
                (() => {
                  const report = selectedBatch.qaReport;
                  const qaOutcome =
                    report?.status ||
                    selectedBatch.qualityStatus ||
                    (selectedBatch.status === "Rejected" ? "Rejected" : "Passed");
                  const totalPacked = report?.totalPacked ?? Number(selectedBatch.packedQty || 0);
                  const repAccepted =
                    report?.acceptedQty ?? (qaOutcome === "Rejected" ? 0 : totalPacked);
                  const repRejected =
                    report?.rejectedQty ?? Math.max(0, totalPacked - repAccepted);
                  const checklistObj = report?.checklist || {};
                  const hasChecklist = Object.keys(checklistObj).length > 0;
                  const passedChecksCount = CHECKLIST_ITEMS.filter((item) =>
                    hasChecklist ? Boolean(checklistObj[item.key]) : qaOutcome !== "Rejected"
                  ).length;
                  const inspectedDateDisplay = report?.inspectedAt
                    ? new Date(report.inspectedAt).toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })
                    : selectedBatch.mfgDate
                    ? new Date(selectedBatch.mfgDate).toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })
                    : "—";

                  return (
                    <>
                      {/* Flat 3-Column QA Inspection Summary (no nested cards) */}
                      <div className="px-6 py-5 border-t border-divider">
                        <h3 className="type-subsection text-ink mb-4">QA inspection summary</h3>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 sm:gap-0 sm:divide-x sm:divide-divider">
                          {/* Accepted */}
                          <div className="sm:pr-6 space-y-1">
                            <p className="type-caption text-ink-muted">Accepted (Stock-In)</p>
                            <p className="type-modal-title text-status-green-fg tabular-nums">
                              {Number(repAccepted).toLocaleString()}{" "}
                              <span className="type-caption font-normal text-ink-muted">
                                / {Number(totalPacked).toLocaleString()} units
                              </span>
                            </p>
                            <p className="type-caption text-ink-secondary">
                              {report?.acceptedReason ||
                                (repAccepted > 0
                                  ? "Meets All Sensory & Packaging Standards"
                                  : "No units accepted")}
                            </p>
                          </div>

                          {/* Rejected */}
                          <div className="sm:px-6 space-y-1">
                            <p className="type-caption text-ink-muted">Rejected (Loss &amp; Disposal)</p>
                            <p
                              className={`type-modal-title tabular-nums ${
                                repRejected > 0 ? "text-destructive" : "text-ink"
                              }`}
                            >
                              {Number(repRejected).toLocaleString()}{" "}
                              <span className="type-caption font-normal text-ink-muted">units</span>
                            </p>
                            <p className="type-caption text-ink-secondary">
                              {repRejected > 0
                                ? report?.rejectedReason || "Logged to Loss & Disposal"
                                : "No rejected units"}
                            </p>
                            {report?.lossReportNumber && (
                              <p className="type-caption font-medium text-destructive tabular-nums pt-0.5">
                                Loss Report: {report.lossReportNumber}
                              </p>
                            )}
                          </div>

                          {/* QA Outcome */}
                          <div className="sm:pl-6 space-y-1.5">
                            <p className="type-caption text-ink-muted">QA Outcome</p>
                            <div>
                              <span
                                className={`inline-flex items-center rounded-pill px-2.5 py-0.5 type-badge ${getStatusPillClasses(
                                  qaOutcome
                                )}`}
                              >
                                {qaOutcome}
                              </span>
                            </div>
                            <p className="type-caption text-ink-secondary">
                              {qaOutcome === "Rejected"
                                ? "Batch rejected and logged for disposal."
                                : "Cleared for inventory stock-in."}
                            </p>
                          </div>
                        </div>
                      </div>

                      {/* Quality Inspection Checklist */}
                      <div className="px-6 py-5 border-t border-divider space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="type-subsection text-ink">Quality inspection checklist</h3>
                          <span className="type-caption text-ink-muted tabular-nums">
                            {passedChecksCount} of {CHECKLIST_ITEMS.length} passed
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5">
                          {CHECKLIST_ITEMS.map((item) => {
                            const passed = hasChecklist
                              ? Boolean(checklistObj[item.key])
                              : qaOutcome !== "Rejected";
                            return (
                              <div
                                key={item.key}
                                className="flex items-center gap-2.5 type-body-secondary"
                              >
                                {passed ? (
                                  <Check className="w-4 h-4 shrink-0 text-status-green-fg" />
                                ) : (
                                  <X className="w-4 h-4 shrink-0 text-status-red-fg" />
                                )}
                                <span className={passed ? "text-ink" : "text-ink-muted line-through"}>
                                  {item.label}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Inspector Remarks */}
                      <div className="px-6 py-5 border-t border-divider space-y-1.5">
                        <h3 className="type-subsection text-ink">Inspector remarks</h3>
                        <p
                          className={`type-body-secondary leading-relaxed whitespace-pre-wrap ${
                            report?.remarks && report.remarks.trim()
                              ? "text-ink"
                              : "text-ink-muted"
                          }`}
                        >
                          {report?.remarks && report.remarks.trim()
                            ? report.remarks.trim()
                            : "No additional inspector remarks recorded."}
                        </p>
                      </div>

                      {/* Bottom Footer Bar with Download QA Report Button */}
                      <div className="px-6 py-4 bg-page border-t border-divider flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <p className="type-caption text-ink-muted">
                          Inspected by{" "}
                          <span className="font-medium text-ink">
                            {report?.inspectorName || "Quality Assurance"}
                          </span>{" "}
                          &middot; {inspectedDateDisplay}
                        </p>

                        <Button
                          type="button"
                          disabled={downloadingReport}
                          onClick={() => void handleDownloadQaReport(selectedBatch)}
                          className="h-9 px-4 rounded-control bg-primary hover:bg-primary-hover text-on-brand type-label-button transition-colors cursor-pointer disabled:opacity-50 shrink-0 shadow-none inline-flex items-center gap-2"
                        >
                          <Download className="w-4 h-4" />
                          <span>{downloadingReport ? "Generating PDF..." : "Download QA Report"}</span>
                        </Button>
                      </div>
                    </>
                  );
                })()
              )}
            </div>
          ) : (
            <div className="rounded-card border border-border bg-surface p-12 text-center">
              <p className="type-subsection text-ink">No batch selected</p>
              <p className="mt-1 type-body-secondary text-ink-muted">
                Select a batch from the list on the left to review its lot details and record inspection results.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* ── Confirmation Modal ── */}
      {confirmModal &&
        selectedBatch &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            onClick={() => !submitting && setConfirmModal(false)}
            className="pointer-events-auto font-sans fixed inset-0 z-[100002] flex items-center justify-center p-4 bg-scrim backdrop-blur-[2px] animate-in fade-in duration-150"
          >
            <div
              role="alertdialog"
              aria-modal="true"
              className="w-full max-w-[512px] bg-surface rounded-modal shadow-modal border border-border overflow-hidden flex flex-col text-ink shrink-0"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div className="px-6 pt-5 pb-4 border-b border-divider flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <h2 className="type-modal-title text-ink">
                    Confirm quality assurance review
                  </h2>
                  <p className="mt-0.5 type-body-secondary text-ink-muted truncate">
                    Lot {formatLotCode(selectedBatch)} · {selectedBatch.productName}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => !submitting && setConfirmModal(false)}
                  disabled={submitting}
                  aria-label="Close"
                  className="p-1 -mr-1 rounded-control text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer disabled:opacity-50"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="px-6 py-5 space-y-4">
                <div className="divide-y divide-divider border border-border rounded-inner bg-page px-4">
                  <div className="py-2.5 flex items-center justify-between gap-4 type-body-secondary">
                    <span className="text-ink-muted shrink-0">Accepted units</span>
                    <span className="text-right font-semibold tabular-nums text-status-green-fg">
                      {acceptedQty.toLocaleString()} units
                    </span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-4 type-body-secondary">
                    <span className="text-ink-muted shrink-0">Rejected units</span>
                    <span
                      className={`text-right font-semibold tabular-nums ${
                        rejectedQty > 0 ? "text-destructive" : "text-ink"
                      }`}
                    >
                      {rejectedQty.toLocaleString()} units
                    </span>
                  </div>
                  {acceptedQty > 0 && (
                    <div className="py-2.5 flex items-center justify-between gap-4 type-body-secondary">
                      <span className="text-ink-muted shrink-0">Acceptance reason</span>
                      <span className="text-right text-ink">{acceptedReason}</span>
                    </div>
                  )}
                  {rejectedQty > 0 && (
                    <div className="py-2.5 flex items-center justify-between gap-4 type-body-secondary">
                      <span className="text-ink-muted shrink-0">Rejection reason</span>
                      <span className="text-right text-ink">{rejectedReason}</span>
                    </div>
                  )}
                </div>

                <div className="rounded-inner border border-notice-warning-border bg-notice-warning-bg px-3.5 py-2.5 flex items-start gap-2.5 type-body-secondary text-notice-warning-text">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-warning" />
                  <span>
                    You are approving{" "}
                    <strong className="font-semibold">
                      {acceptedQty.toLocaleString()} units
                    </strong>{" "}
                    for stock-in
                    {rejectedQty > 0
                      ? ` and logging ${rejectedQty.toLocaleString()} rejected units to Loss & Disposal`
                      : ""}
                    .
                  </span>
                </div>
              </div>

              {/* Modal Footer */}
              <div className="px-6 py-3.5 bg-page border-t border-divider flex items-center justify-between gap-3">
                <span className="type-caption text-ink-muted">This action is permanent.</span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setConfirmModal(false)}
                    disabled={submitting}
                    className="h-9 px-3.5 rounded-control border border-border bg-surface hover:bg-subtle type-label-button text-ink transition-colors disabled:opacity-50 cursor-pointer shadow-none"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    onClick={handleSubmitQa}
                    disabled={submitting}
                    className="h-9 px-4 rounded-control bg-primary hover:bg-primary-hover text-on-brand type-label-button transition-colors disabled:opacity-50 cursor-pointer shadow-none"
                  >
                    {submitting ? "Signing off..." : "Sign off & complete"}
                  </Button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
