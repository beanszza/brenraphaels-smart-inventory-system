"use client";
import { ProductionSkeleton } from "./ProductionSkeleton";
import { getBatch as productionGetBatch } from "@/app/actions/production/batch-detail";
import { completeBatchStage as productionCompleteBatchStage } from "@/app/actions/production/batch-stages-complete";
import { advanceBatchStage as productionAdvanceBatchStage } from "@/app/actions/production/batch-stage";
import { rejectBatch as productionRejectBatch } from "@/app/actions/production/batch-reject";
import { packageBatch as productionPackageBatch } from "@/app/actions/production/batch-packaging";
import { startBatch as productionStartBatch } from "@/app/actions/production/batch-start";
import { pauseBatch as productionPauseBatch } from "@/app/actions/production/batch-pause";
import { resumeBatch as productionResumeBatch } from "@/app/actions/production/batch-resume";
import { undoStartBatch as productionUndoStartBatch } from "@/app/actions/production/batch-undo-start";
import { actionResponse } from "@/lib/resources/action-response";

import { StatusBadge } from "@/components/shared/StatusBadge";
import ActionConfirmModal from "@/components/shared/ActionConfirmModal";

import React, { useState, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { CheckCircle2, Package, AlertTriangle, ArrowLeft, Clock, Calendar, Play, Lock, Pause, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { useIsAdmin, useStaff } from "@/context/StaffContext";
import { ProductionBatchEntity } from "./types";

import { BatchProofField } from "./BatchProofField";
import { getMaxFutureDateString } from "@/lib/date-limits";
import { resolveStaffName } from "@/lib/orders/dto";
import { getLotItemAbbreviation } from "@/lib/inventory/lot-code";

export const COOKING_STAGES = [
  "Steaming",
  "Peeling",
  "Grinding",
  "Mixing",
  "Cooking",
  "Cooling",
] as const;

export const WORKFLOW_STEPS = [
  "Production",
  "Packaging",
] as const;

export function formatTo12Hour(timeStr?: string): string {
  if (!timeStr) return "";
  if (/am|pm/i.test(timeStr)) return timeStr.toUpperCase();
  const parts = timeStr.split(":");
  if (parts.length >= 2) {
    let hours = parseInt(parts[0], 10);
    const minutes = parts[1].slice(0, 2);
    if (isNaN(hours)) return timeStr;
    const period = hours >= 12 ? "PM" : "AM";
    hours = hours % 12 || 12;
    return `${hours.toString().padStart(2, "0")}:${minutes} ${period}`;
  }
  return timeStr;
}

export function getCurrent12HourTime(): { hour: string; minute: string; period: "AM" | "PM" } {
  const now = new Date();
  let hours = now.getHours();
  const period: "AM" | "PM" = hours >= 12 ? "PM" : "AM";
  hours = hours % 12 || 12;
  const minutes = now.getMinutes();
  return {
    hour: hours.toString().padStart(2, "0"),
    minute: minutes.toString().padStart(2, "0"),
    period,
  };
}

export function getTodayDateString(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function toTimestampFrom12H(dateStr: string, hour12: string, minStr: string, period: "AM" | "PM"): number {
  let h = parseInt(hour12, 10);
  if (isNaN(h)) h = 8;
  h = h % 12;
  if (period === "PM") h += 12;
  const m = parseInt(minStr, 10) || 0;

  const [yearStr, monthStr, dayStr] = (dateStr || getTodayDateString()).split("-");
  const y = parseInt(yearStr, 10);
  const mon = parseInt(monthStr, 10) - 1;
  const d = parseInt(dayStr, 10);
  const dt = new Date(y, mon, d, h, m, 0, 0);
  return dt.getTime();
}

export function parseStageLogToTimestamp(logTimeStr?: string, fallbackDateStr: string = getTodayDateString()): number | null {
  if (!logTimeStr) return null;
  const str = logTimeStr.trim();

  // 1. Match "YYYY-MM-DD HH:MM AM/PM" or "YYYY-MM-DD HH:MM"
  const fullMatch = str.match(/^(\d{4}-\d{2}-\d{2})\s+(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/i);
  if (fullMatch) {
    const [, datePart, hStr, mStr, period] = fullMatch;
    let h = parseInt(hStr, 10);
    const m = parseInt(mStr, 10);
    if (period) {
      h = (h % 12) + (period.toUpperCase() === "PM" ? 12 : 0);
    }
    const [y, mon, d] = datePart.split("-").map(Number);
    const dateObj = new Date(y, mon - 1, d, h, m, 0, 0);
    return isNaN(dateObj.getTime()) ? null : dateObj.getTime();
  }

  // 2. Match "HH:MM AM/PM" or "HH:MM"
  const timeMatch = str.match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/i);
  if (timeMatch) {
    const [, hStr, mStr, period] = timeMatch;
    let h = parseInt(hStr, 10);
    const m = parseInt(mStr, 10);
    if (period) {
      h = (h % 12) + (period.toUpperCase() === "PM" ? 12 : 0);
    }
    const [y, mon, d] = fallbackDateStr.split("-").map(Number);
    const dateObj = new Date(y, mon - 1, d, h, m, 0, 0);
    return isNaN(dateObj.getTime()) ? null : dateObj.getTime();
  }

  // 3. Fallback standard Date parse
  const parsed = new Date(str);
  return isNaN(parsed.getTime()) ? null : parsed.getTime();
}

interface ProductionBatchDetailViewProps {
  batchId: number;
  onBack: () => void;
  currentUser?: string;
  onRefreshList?: () => void;
}

export default function ProductionBatchDetailView({
  batchId,
  onBack,
  currentUser = "Head Cook",
  onRefreshList,
}: ProductionBatchDetailViewProps) {
  const isAdmin = useIsAdmin();
  const staff = useStaff();
  const packerDisplayName = staff?.name || currentUser || "Bianca Dela Peña";

  const [mounted, setMounted] = useState<boolean>(false);
  const [batch, setBatch] = useState<ProductionBatchEntity | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  // Active cooking stage inputs (date and 12-hour time)
  const [selectedWorkflowStep, setSelectedWorkflowStep] = useState<0 | 1>(0);
  const [stageDate, setStageDate] = useState<string>(getTodayDateString());
  const initialCurTime = getCurrent12HourTime();
  const [stageHour, setStageHour] = useState<string>(initialCurTime.hour);
  const [stageMinute, setStageMinute] = useState<string>(initialCurTime.minute);
  const [stagePeriod, setStagePeriod] = useState<"AM" | "PM">(initialCurTime.period);
  const [stageNotes, setStageNotes] = useState<string>("");
  const [stageLoading, setStageLoading] = useState<boolean>(false);
  const [confirmStageModal, setConfirmStageModal] = useState<boolean>(false);

  // Packaging form state
  const [pkgDate, setPkgDate] = useState<string>(getTodayDateString());
  const [pkgHour, setPkgHour] = useState<string>(initialCurTime.hour);
  const [pkgMinute, setPkgMinute] = useState<string>(initialCurTime.minute);
  const [pkgPeriod, setPkgPeriod] = useState<"AM" | "PM">(initialCurTime.period);
  const [pkgExpiryDate, setPkgExpiryDate] = useState<string>("");
  const [pkgProofUrl, setPkgProofUrl] = useState<string>("");
  const [pkgQuantity, setPkgQuantity] = useState<number>(0);
  const [pkgRetentionQty, setPkgRetentionQty] = useState<string>("");
  const [pkgNotes, setPkgNotes] = useState<string>("");
  const [pkgLoading, setPkgLoading] = useState<boolean>(false);
  const [confirmPackagingModal, setConfirmPackagingModal] = useState<boolean>(false);

  useEffect(() => {
    setMounted(true);
    setStageDate(getTodayDateString());
    setPkgDate(getTodayDateString());
    const cur = getCurrent12HourTime();
    setStageHour(cur.hour);
    setStageMinute(cur.minute);
    setStagePeriod(cur.period);
    setPkgHour(cur.hour);
    setPkgMinute(cur.minute);
    setPkgPeriod(cur.period);
  }, []);

  // Close confirmation modal state
  const [confirmCloseModal, setConfirmCloseModal] = useState<boolean>(false);

  // Reject Batch modal state (Kitchen production only)
  const [showRejectModal, setShowRejectModal] = useState<boolean>(false);
  const [rejectReason, setRejectReason] = useState<string>("");
  const [rejectCook, setRejectCook] = useState<string>(packerDisplayName);
  const [rejectProofUrl, setRejectProofUrl] = useState<string>("");
  const [rejectNotes, setRejectNotes] = useState<string>("");
  const [rejectLoading, setRejectLoading] = useState<boolean>(false);

  // Fetch single batch detail
  const fetchBatchDetail = async (isBackground = false) => {
    if (!isBackground && !batch) setLoading(true);
    try {
      const res = await actionResponse(productionGetBatch(batchId));
      if (res.data?.success && res.data.data) {
        const b = res.data.data;
        setBatch(b);

        // Prepopulate packaging defaults if empty
        if (!pkgQuantity && b.estimatedQuantity) {
          setPkgQuantity(b.estimatedQuantity);
        }
        if (!pkgExpiryDate) {
          const exp = new Date();
          exp.setFullYear(exp.getFullYear() + 1);
          setPkgExpiryDate(exp.toISOString().slice(0, 10));
        }
      } else {
        toast.error("Failed to load batch details.");
      }
    } catch (err: any) {
      console.error(err);
      toast.error("Error loading batch details.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setBatch(null);
    setLoading(true);
    fetchBatchDetail();
    const cur = getCurrent12HourTime();
    setStageDate(getTodayDateString());
    setStageHour(cur.hour);
    setStageMinute(cur.minute);
    setStagePeriod(cur.period);
  }, [batchId]);

  const status = batch?.status || "In Production";

  // A batch created at material issuance waits as "Not Started" until the Head Cook confirms the start.
  // Until then the workflow stays blurred and locked, so we know when production really began.
  const isNotStarted = batch?.status === "Not Started";
  const isPaused = batch?.status === "Paused";
  // The prompt opens by itself for a not-started batch; Cancel dismisses it for this batch only.
  const [startPromptDismissedFor, setStartPromptDismissedFor] = useState<number | null>(null);
  const startConfirmOpen = isNotStarted && startPromptDismissedFor !== batchId;
  const [starting, setStarting] = useState<boolean>(false);

  // Pause / Resume / Undo Start modal state
  const [showPauseModal, setShowPauseModal] = useState<boolean>(false);
  const [pauseReason, setPauseReason] = useState<string>("");
  const [pauseNotes, setPauseNotes] = useState<string>("");
  const [pauseLoading, setPauseLoading] = useState<boolean>(false);

  const [showResumeModal, setShowResumeModal] = useState<boolean>(false);
  const [resumeNotes, setResumeNotes] = useState<string>("");
  const [resumeLoading, setResumeLoading] = useState<boolean>(false);

  const [showUndoStartModal, setShowUndoStartModal] = useState<boolean>(false);
  const [undoStartReason, setUndoStartReason] = useState<string>("");
  const [undoStartLoading, setUndoStartLoading] = useState<boolean>(false);

  const handleStartBatch = async () => {
    setStarting(true);
    try {
      const res = await actionResponse(productionStartBatch(batchId));
      if (res.data?.success) {
        toast.success(res.data.message || "Production started.");
        await fetchBatchDetail(true);
        onRefreshList?.();
      } else {
        toast.error(res.data?.message || "Failed to start production.");
      }
    } catch (err: unknown) {
      console.error(err);
      toast.error(err instanceof Error ? err.message : "Failed to start production.");
    } finally {
      setStarting(false);
    }
  };

  const handlePauseBatch = async () => {
    if (!pauseReason.trim()) {
      toast.error("Please provide a reason for pausing production.");
      return;
    }
    setPauseLoading(true);
    try {
      const res = await actionResponse(
        productionPauseBatch(batchId, {
          reason: pauseReason.trim(),
          notes: pauseNotes.trim(),
        })
      );
      if (res.data?.success) {
        toast.success(res.data.message || "Production paused.");
        setShowPauseModal(false);
        setPauseReason("");
        setPauseNotes("");
        await fetchBatchDetail(true);
        onRefreshList?.();
      } else {
        toast.error(res.data?.message || "Failed to pause production.");
      }
    } catch (err: unknown) {
      console.error(err);
      toast.error(err instanceof Error ? err.message : "Failed to pause production.");
    } finally {
      setPauseLoading(false);
    }
  };

  const handleResumeBatch = async () => {
    setResumeLoading(true);
    try {
      const res = await actionResponse(
        productionResumeBatch(batchId, {
          notes: resumeNotes.trim(),
        })
      );
      if (res.data?.success) {
        toast.success(res.data.message || "Production resumed.");
        setShowResumeModal(false);
        setResumeNotes("");
        await fetchBatchDetail(true);
        onRefreshList?.();
      } else {
        toast.error(res.data?.message || "Failed to resume production.");
      }
    } catch (err: unknown) {
      console.error(err);
      toast.error(err instanceof Error ? err.message : "Failed to resume production.");
    } finally {
      setResumeLoading(false);
    }
  };

  const handleUndoStartBatch = async () => {
    setUndoStartLoading(true);
    try {
      const res = await actionResponse(
        productionUndoStartBatch(batchId, {
          reason: undoStartReason.trim() || "Started by mistake",
        })
      );
      if (res.data?.success) {
        toast.success(res.data.message || "Production start undone.");
        setShowUndoStartModal(false);
        setUndoStartReason("");
        setStartPromptDismissedFor(batchId);
        await fetchBatchDetail(true);
        onRefreshList?.();
      } else {
        toast.error(res.data?.message || "Failed to undo production start.");
      }
    } catch (err: unknown) {
      console.error(err);
      toast.error(err instanceof Error ? err.message : "Failed to undo production start.");
    } finally {
      setUndoStartLoading(false);
    }
  };

  // Dynamic stages configured on the recipe (falls back to standard 6 stages)
  const cookingStages: readonly string[] = useMemo(() => {
    return batch?.recipeStages && batch.recipeStages.length > 0
      ? batch.recipeStages
      : COOKING_STAGES;
  }, [batch?.recipeStages]);

  // Parse stage logs from batch.notes
  const stageLogs = useMemo(() => {
    const sLogs: Record<string, { endTime: string; by: string; notes?: string }> = {};
    const notesStr = batch?.notes || "";
    const lines = notesStr.split("\n");

    for (const line of lines) {
      const stageMatch = line.match(/\[STAGE:([^|]+)\|END:([^|]+)\|BY:([^\]|]+)(?:\|NOTES:([^\]]+))?\]/);
      if (stageMatch) {
        const stageName = stageMatch[1].trim();
        if (cookingStages.includes(stageName) || COOKING_STAGES.includes(stageName as any)) {
          sLogs[stageName] = {
            endTime: stageMatch[2].trim(),
            by: stageMatch[3].trim(),
            notes: stageMatch[4]?.trim(),
          };
        }
      }
    }
    return sLogs;
  }, [batch?.notes, cookingStages]);

  // True ONLY if all configured cooking stages have been recorded in stageLogs
  const allCookingStagesDone = useMemo(() => {
    return cookingStages.every((st) => Boolean(stageLogs[st]?.endTime));
  }, [cookingStages, stageLogs]);

  // Derive active cooking stage: sequentially find the FIRST cooking stage not yet logged
  const activeCookingStage = useMemo(() => {
    for (const st of cookingStages) {
      if (!stageLogs[st]?.endTime) {
        return st;
      }
    }
    return "Packaging";
  }, [cookingStages, stageLogs]);

  const currentStage = activeCookingStage;
  const currentCookingStageIndex = cookingStages.indexOf(activeCookingStage);

  // Determine if this batch has reached packaging lifecycle
  const isAtPackagingPhase = useMemo(() => {
    return (
      allCookingStagesDone ||
      batch?.currentStage === "Packaging" ||
      batch?.stage === "Packaging" ||
      status === "For QA" ||
      status === "For Stock-in" ||
      status === "Stocked In" ||
      status === "Completed"
    );
  }, [allCookingStagesDone, batch?.currentStage, batch?.stage, status]);

  // Synchronize default workflow tab with batch progression
  useEffect(() => {
    if (isAtPackagingPhase) {
      setSelectedWorkflowStep(1);
    } else {
      setSelectedWorkflowStep(0);
    }
  }, [isAtPackagingPhase]);

  const currentStepIndex = selectedWorkflowStep;
  const isCookingComplete = isAtPackagingPhase;

  const formattedStageEndTime = `${stageHour}:${stageMinute} ${stagePeriod}`;

    // Validate that completion date and time are not earlier than previous stage
  const validateStageDateTime = (): string | null => {
    const todayStr = getTodayDateString();
    if (!stageDate) {
      return "Please select a completion date.";
    }
    if (stageDate < todayStr) {
      return "Completion date cannot be in the past.";
    }

    const currentSelectedTimestamp = toTimestampFrom12H(stageDate, stageHour, stageMinute, stagePeriod);

    // Sequential stage check: completion cannot be earlier than previous stage!
    if (currentCookingStageIndex > 0) {
      const prevStageName = cookingStages[currentCookingStageIndex - 1];
      const prevLog = stageLogs[prevStageName];
      if (prevLog?.endTime) {
        const prevTimestamp = parseStageLogToTimestamp(prevLog.endTime, stageDate);
        if (prevTimestamp && currentSelectedTimestamp < prevTimestamp) {
          return `Completion time cannot be earlier than previous stage (${prevStageName} completed on ${formatTo12Hour(prevLog.endTime)}).`;
        }
      }
    }

    return null;
  };

  // Validate packaging date and time: cannot be earlier than latest completed stage nor in past
  const validatePackagingDateTime = (): string | null => {
    const todayStr = getTodayDateString();
    if (!pkgDate) {
      return "Please select a packaging date.";
    }
    if (pkgDate < todayStr) {
      return "Packaging date cannot be in the past.";
    }

    const pkgTimestamp = toTimestampFrom12H(pkgDate, pkgHour, pkgMinute, pkgPeriod);

    // Find the latest completed cooking stage
    for (let i = cookingStages.length - 1; i >= 0; i--) {
      const stName = cookingStages[i];
      const log = stageLogs[stName];
      if (log?.endTime) {
        const stageEndTs = parseStageLogToTimestamp(log.endTime, pkgDate);
        if (stageEndTs && pkgTimestamp < stageEndTs) {
          return `Packaging time cannot be earlier than ${stName} completion (${formatTo12Hour(log.endTime)}).`;
        }
        break;
      }
    }

    return null;
  };

  const handleOpenCompleteModal = () => {
    const errorMsg = validateStageDateTime();
    if (errorMsg) {
      toast.error(errorMsg);
      return;
    }
    setConfirmStageModal(true);
  };

  // Handle Complete Stage
  const handleCompleteCurrentStage = async () => {
    const stageToComplete =
      activeCookingStage && activeCookingStage !== "Packaging"
        ? activeCookingStage
        : cookingStages[0];

    const errorMsg = validateStageDateTime();
    if (errorMsg) {
      toast.error(errorMsg);
      setConfirmStageModal(false);
      return;
    }

    setStageLoading(true);
    try {
      const res = await actionResponse(productionCompleteBatchStage(batchId, {
        stage: stageToComplete,
        endDate: stageDate,
        endTime: formattedStageEndTime,
        notes: stageNotes,
        completedBy: packerDisplayName,
      }));

      if (res.data?.success) {
        toast.success(`Stage ${stageToComplete} completed successfully!`);
        setStageDate(getTodayDateString());
        const cur = getCurrent12HourTime();
        setStageHour(cur.hour);
        setStageMinute(cur.minute);
        setStagePeriod(cur.period);
        setStageNotes("");
        setConfirmStageModal(false);
        await fetchBatchDetail(true);
        if (onRefreshList) onRefreshList();
      } else {
        toast.error(res.data?.message || "Failed to complete stage.");
      }
    } catch (err: any) {
      console.error(err);
      toast.error(err.response?.data?.message || "An error occurred.");
    } finally {
      setStageLoading(false);
    }
  };

  // Handle Advance Stage (for non-cooking advance if needed)
  const handleAdvanceStage = async () => {
    setStageLoading(true);
    try {
      const res = await actionResponse(productionAdvanceBatchStage(batchId));
      if (res.data?.success) {
        toast.success(res.data.message || "Stage advanced successfully!");
        await fetchBatchDetail(true);
        if (onRefreshList) onRefreshList();
      } else {
        toast.error(res.data?.message || "Failed to advance stage.");
      }
    } catch (err: any) {
      console.error(err);
      toast.error(err.response?.data?.message || "An error occurred.");
    } finally {
      setStageLoading(false);
    }
  };

  // Handle Reject Batch (Kitchen production only)
  const handleRejectBatch = async () => {
    if (!rejectReason.trim()) {
      toast.error("Please provide a reason for rejecting this batch.");
      return;
    }

    setRejectLoading(true);
    try {
      const res = await actionResponse(productionRejectBatch(batchId, {
        reason: rejectReason.trim(),
        assignedCook: rejectCook.trim(),
        proofImageUrl: rejectProofUrl.trim(),
        notes: rejectNotes.trim(),
      }));

      if (res.data?.success) {
        toast.success(`Batch rejected. Loss Report ${res.data.data.lossReportNumber} generated.`);
        setShowRejectModal(false);
        setRejectReason("");
        setRejectNotes("");
        if (onRefreshList) onRefreshList();
        onBack();
      } else {
        toast.error(res.data?.message || "Failed to reject batch.");
      }
    } catch (err: any) {
      console.error(err);
      toast.error(err.response?.data?.message || "An error occurred.");
    } finally {
      setRejectLoading(false);
    }
  };

  // Handle Finish Packaging
  const handleFinishPackaging = async () => {
    const pkgError = validatePackagingDateTime();
    if (pkgError) {
      toast.error(pkgError);
      return;
    }
    if (!pkgProofUrl.trim()) {
      toast.error("Proof of packaging photo is required.");
      return;
    }
    if (pkgQuantity <= 0) {
      toast.error("Please enter a valid packed quantity greater than zero.");
      return;
    }
    const parsedRetention = pkgRetentionQty.trim() === "" ? 0 : Number(pkgRetentionQty);
    if (!Number.isFinite(parsedRetention) || parsedRetention < 0 || !Number.isInteger(parsedRetention)) {
      toast.error("Retention quantity must be a whole number (0 or greater).");
      return;
    }
    if (parsedRetention > pkgQuantity) {
      toast.error("Retention quantity cannot exceed the actual packed quantity.");
      return;
    }
    if (!pkgExpiryDate) {
      toast.error("Please enter the product expiry date.");
      return;
    }

    setPkgLoading(true);
    try {
      const pkgIsoDate = new Date(toTimestampFrom12H(pkgDate, pkgHour, pkgMinute, pkgPeriod)).toISOString();
      const res = await actionResponse(productionPackageBatch(batchId, {
        packageDate: pkgIsoDate,
        expiryDate: pkgExpiryDate,
        packedBy: packerDisplayName,
        proofImageUrl: pkgProofUrl.trim(),
        finalQuantity: pkgQuantity,
        retentionQuantity: parsedRetention,
        notes: pkgNotes.trim(),
      }));

      if (res.data?.success) {
        toast.success(`Packaging completed! Lot ${(res.data.data.fgLotCode || "").replace(/^FG-/i, "")} forwarded to QA.`);
        if (res.data.data.lossReportNumber) {
          toast.warning(
            `Loss report ${res.data.data.lossReportNumber} automatically generated for ${res.data.data.shortfallQuantity} unfulfilled units.`
          );
        }
        setConfirmPackagingModal(false);
        if (onRefreshList) onRefreshList();
        onBack();
      } else {
        toast.error(res.data?.message || "Failed to complete packaging.");
      }
    } catch (err: any) {
      console.error(err);
      toast.error(err.response?.data?.message || "An error occurred.");
    } finally {
      setPkgLoading(false);
    }
  };

  if (loading && !batch) {
    return <ProductionSkeleton />;
  }

  if (!batch) {
    return (
      <div className="p-8 text-center bg-surface rounded-card border border-border">
        <p className="type-body-strong text-semantic-danger">Batch not found or failed to load.</p>
        <Button
          variant="outline"
          size="sm"
          onClick={onBack}
          className="mt-4 h-9 px-3.5 rounded-control border border-input bg-surface hover:bg-subtle text-ink type-label-button-sm cursor-pointer shadow-none"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to active batches
        </Button>
      </div>
    );
  }

  const reqQty = batch.requestedQty || batch.estimatedQuantity || 0;
  const isRejected = batch.status === "Rejected";

  const isCookingPhase = currentStepIndex === 0 && !isRejected;
  const isPackagingActive =
    currentStepIndex === 1 &&
    isAtPackagingPhase &&
    status !== "For QA" &&
    status !== "For Stock-in" &&
    status !== "Stocked In" &&
    !isRejected;
  const isQaPhase = status === "For QA";
  const isPostQaPhase = status === "For Stock-in" || status === "Stocked In" || status === "Completed";
  const canReject = !isRejected && !isQaPhase && !isPostQaPhase;

  const completedStagesCount = cookingStages.filter((st) => Boolean(stageLogs[st]?.endTime)).length;

  const startDateTime = batch.startedAt ? new Date(batch.startedAt) : null;
  const startDateFormatted = startDateTime
    ? startDateTime.toLocaleDateString("en-US", { year: "numeric", month: "2-digit", day: "2-digit" })
    : "—";
  const startTimeFormatted = startDateTime
    ? startDateTime.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: true })
    : "—";
  const startedSummary = startDateTime ? `${startDateFormatted}, ${startTimeFormatted}` : "Not started";

  const itemAbbrev = getLotItemAbbreviation(batch.productName);
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  const previewFgLotCode = batch.fgLotCode ? batch.fgLotCode.replace(/^FG-/i, "") : `${itemAbbrev}-${yy}${mm}${dd}-01`;

  const subtitleParts = [
    batch.variant ? `${batch.productName} (${batch.variant})` : batch.productName,
    batch.recipeName && batch.recipeName !== batch.productName ? batch.recipeName : null,
    batch.reqNumber ? `Request ${batch.reqNumber}` : null,
  ].filter(Boolean);

  const materialsList =
    batch.reservations && batch.reservations.length > 0
      ? batch.reservations
      : batch.consumptions || [];

  const stageValidationError = isCookingPhase && !allCookingStagesDone ? validateStageDateTime() : null;
  const parsedPkgRetention = pkgRetentionQty.trim() === "" ? 0 : Number(pkgRetentionQty);
  const retentionValidationError =
    pkgRetentionQty.trim() !== "" &&
    (!Number.isFinite(parsedPkgRetention) ||
      parsedPkgRetention < 0 ||
      !Number.isInteger(parsedPkgRetention) ||
      parsedPkgRetention > pkgQuantity)
      ? parsedPkgRetention > pkgQuantity
        ? "Retention cannot exceed actual packed quantity."
        : "Enter a whole number (0 or greater)."
      : null;
  const sellablePreviewQty = Math.max(0, pkgQuantity - (retentionValidationError ? 0 : parsedPkgRetention));

  const packagingValidationError = isPackagingActive
    ? validatePackagingDateTime() || retentionValidationError
    : null;
  const isWorkflowLocked = isNotStarted || isPaused;
  const canPause =
    !isAdmin &&
    (status === "In Production" || status === "In Progress") &&
    !batch.fgLotId;
  const canUndoStart =
    !isAdmin &&
    (status === "In Production" || status === "In Progress" || isPaused) &&
    completedStagesCount === 0 &&
    !batch.fgLotId &&
    Number(batch.actualQuantity ?? 0) === 0;
  const shouldConfirmClose = !isAdmin && !isNotStarted && !isPaused && !isQaPhase && !isPostQaPhase;

  const handleRequestClose = () => {
    if (shouldConfirmClose) {
      setConfirmCloseModal(true);
      return;
    }
    onBack();
  };

  return (
    <div className="space-y-6 pb-12 min-w-0 animate-page-in">
      {/* Page Title, Status Badge & Top-Right Actions (Matching Create GRN / Production Request / Material Issuance) */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="type-page-title text-ink tabular-nums">{batch.batchNumber}</h1>
            {isNotStarted ? (
              <StatusBadge status="Not Yet Started" />
            ) : isPaused ? (
              <StatusBadge status="Paused" />
            ) : isPackagingActive ? (
              <StatusBadge status="For QA">Packaging</StatusBadge>
            ) : (
              <StatusBadge status={batch.status} />
            )}
          </div>

          {subtitleParts.length > 0 && (
            <p className="type-body text-ink-muted">{subtitleParts.join(" · ")}</p>
          )}
        </div>

        {/* Top-Right Action Buttons */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            onClick={handleRequestClose}
            className="h-9 px-4 rounded-control border border-border bg-surface hover:bg-subtle type-label-button-sm text-ink cursor-pointer shadow-none"
          >
            Close
          </Button>

          {!isAdmin && isNotStarted && (
            <Button
              type="button"
              onClick={() => setStartPromptDismissedFor(null)}
              className="h-9 px-4 rounded-control bg-primary text-on-brand hover:bg-primary-hover type-label-button-sm cursor-pointer shadow-none inline-flex items-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Start production</span>
            </Button>
          )}

          {canUndoStart && (
            <Button
              type="button"
              variant="outline"
              onClick={() => setShowUndoStartModal(true)}
              disabled={undoStartLoading || pauseLoading || resumeLoading || stageLoading || pkgLoading}
              className="h-9 px-3.5 rounded-control border border-border bg-surface hover:bg-subtle type-label-button-sm text-ink cursor-pointer shadow-none inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Undo start</span>
            </Button>
          )}

          {canPause && (
            <Button
              type="button"
              variant="outline"
              onClick={() => setShowPauseModal(true)}
              disabled={pauseLoading || stageLoading || pkgLoading}
              className="h-9 px-3.5 rounded-control border border-border bg-surface hover:bg-subtle type-label-button-sm text-status-amber-fg cursor-pointer shadow-none inline-flex items-center gap-1.5"
            >
              <Pause className="w-3.5 h-3.5" />
              <span>Pause</span>
            </Button>
          )}

          {!isAdmin && isPaused && (
            <Button
              type="button"
              onClick={() => setShowResumeModal(true)}
              disabled={resumeLoading}
              className="h-9 px-4 rounded-control bg-primary text-on-brand hover:bg-primary-hover type-label-button-sm cursor-pointer shadow-none inline-flex items-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Resume production</span>
            </Button>
          )}

          {!isAdmin && !isWorkflowLocked && isCookingPhase && !allCookingStagesDone && (
            <Button
              type="button"
              onClick={handleOpenCompleteModal}
              disabled={stageLoading || Boolean(stageValidationError)}
              className="h-9 px-4 rounded-control bg-primary text-on-brand hover:bg-primary-hover type-label-button-sm cursor-pointer shadow-none disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{stageLoading ? "Completing..." : `Complete ${activeCookingStage}`}</span>
            </Button>
          )}

          {!isWorkflowLocked && isCookingPhase && allCookingStagesDone && (
            <Button
              type="button"
              onClick={() => setSelectedWorkflowStep(1)}
              className="h-9 px-4 rounded-control bg-primary text-on-brand hover:bg-primary-hover type-label-button-sm cursor-pointer shadow-none"
            >
              Proceed to packaging
            </Button>
          )}

          {!isAdmin && !isWorkflowLocked && isPackagingActive && (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowRejectModal(true)}
                disabled={pkgLoading}
                className="h-9 px-3.5 rounded-control border border-border bg-surface text-destructive hover:bg-notice-danger-bg type-label-button-sm cursor-pointer shadow-none"
              >
                Reject batch
              </Button>
              <Button
                type="button"
                onClick={() => {
                  const err = validatePackagingDateTime();
                  if (err) {
                    toast.error(err);
                    return;
                  }
                  setConfirmPackagingModal(true);
                }}
                disabled={pkgLoading || Boolean(packagingValidationError) || !pkgProofUrl || pkgQuantity <= 0}
                className="h-9 px-4 rounded-control bg-primary text-on-brand hover:bg-primary-hover type-label-button-sm cursor-pointer shadow-none disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {pkgLoading ? "Submitting..." : "Finish packaging"}
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Locked (blurred) until the Head Cook starts or resumes production */}
      <div className="relative">
        {isNotStarted && (
          <div className="absolute inset-0 z-10 flex items-start justify-center pt-20 px-4">
            <div className="flex flex-col items-center gap-4 rounded-card border border-border bg-surface p-6 max-w-sm w-full text-center shadow-modal">
              <div className="w-11 h-11 rounded-pill bg-status-purple-bg text-primary flex items-center justify-center">
                <Lock className="h-5 w-5" />
              </div>
              <div>
                <p className="type-card-title text-ink">Production has not started yet</p>
                <p className="mt-1 type-body-secondary text-ink-secondary">
                  Start production to record the start time and unlock the kitchen stages.
                </p>
              </div>
              {!isAdmin && (
                <Button
                  type="button"
                  onClick={() => setStartPromptDismissedFor(null)}
                  className="w-full flex items-center justify-center gap-2 rounded-control bg-primary px-4 h-10 type-label-button text-on-brand hover:bg-primary-hover cursor-pointer shadow-none"
                >
                  <Play className="h-4 w-4" />
                  <span>Start production</span>
                </Button>
              )}
            </div>
          </div>
        )}

        {isPaused && (
          <div className="absolute inset-0 z-10 flex items-start justify-center pt-20 px-4">
            <div className="flex flex-col items-center gap-4 rounded-card border border-border bg-surface p-6 max-w-sm w-full text-center shadow-modal">
              <div className="w-11 h-11 rounded-pill bg-status-amber-bg text-status-amber-fg flex items-center justify-center">
                <Pause className="h-5 w-5" />
              </div>
              <div className="space-y-1.5">
                <p className="type-card-title text-ink">Production is paused</p>
                <p className="type-body-secondary text-ink-secondary">
                  {batch.pauseInfo?.reason
                    ? `Reason: ${batch.pauseInfo.reason}`
                    : "Stage progression and packaging are locked until production resumes."}
                </p>
                {batch.pauseInfo?.pausedAt && (
                  <p className="type-caption text-ink-muted">
                    Paused by {batch.pauseInfo.pausedBy || "Staff"} &middot;{" "}
                    {new Date(batch.pauseInfo.pausedAt).toLocaleString([], {
                      dateStyle: "short",
                      timeStyle: "short",
                    })}
                  </p>
                )}
                {batch.pauseInfo?.notes && (
                  <p className="type-caption text-ink-muted italic">&ldquo;{batch.pauseInfo.notes}&rdquo;</p>
                )}
              </div>
              {!isAdmin && (
                <div className="w-full space-y-2">
                  <Button
                    type="button"
                    onClick={() => setShowResumeModal(true)}
                    disabled={resumeLoading}
                    className="w-full flex items-center justify-center gap-2 rounded-control bg-primary px-4 h-10 type-label-button text-on-brand hover:bg-primary-hover cursor-pointer shadow-none"
                  >
                    <Play className="h-4 w-4" />
                    <span>Resume production</span>
                  </Button>
                  {canUndoStart && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setShowUndoStartModal(true)}
                      disabled={undoStartLoading}
                      className="w-full flex items-center justify-center gap-2 rounded-control border border-border bg-surface hover:bg-subtle px-4 h-10 type-label-button text-ink cursor-pointer shadow-none"
                    >
                      <RotateCcw className="h-4 w-4" />
                      <span>Undo start (reset to Not Started)</span>
                    </Button>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        <div
          className={isWorkflowLocked ? "space-y-5 blur-sm pointer-events-none select-none" : "space-y-5"}
          aria-hidden={isWorkflowLocked || undefined}
          inert={isWorkflowLocked || undefined}
        >
          {/* 2-Step Sequential Kitchen Workflow Stepper */}
          <div className="rounded-card border border-border bg-surface px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className="type-nav-group text-ink-muted">Workflow</span>
              <div className="h-4 w-px bg-border hidden sm:block" />
              <div className="flex items-center gap-2">
                {WORKFLOW_STEPS.map((step, idx) => {
                  const isPast = isAtPackagingPhase && idx === 0;
                  const isCurrentStep = selectedWorkflowStep === idx;
                  const canClick = idx === 0 || isAtPackagingPhase;

                  return (
                    <React.Fragment key={step}>
                      <button
                        type="button"
                        disabled={!canClick}
                        onClick={() => {
                          if (canClick) setSelectedWorkflowStep(idx as 0 | 1);
                        }}
                        className={`flex items-center gap-2 px-2.5 py-1 rounded-control transition-colors text-left ${
                          isCurrentStep
                            ? "bg-status-purple-bg text-primary cursor-pointer"
                            : canClick
                            ? "text-ink-secondary hover:bg-subtle cursor-pointer"
                            : "cursor-not-allowed opacity-50 text-ink-muted"
                        }`}
                        title={!canClick ? `Complete all ${cookingStages.length} kitchen production stages first` : undefined}
                      >
                        <span
                          className={`w-5 h-5 rounded-pill flex items-center justify-center text-[11px] font-semibold transition-colors shrink-0 ${
                            isPast
                              ? "bg-status-green-fg text-on-brand"
                              : isCurrentStep
                              ? "bg-primary text-on-brand"
                              : "bg-status-gray-bg text-ink-muted"
                          }`}
                        >
                          {isPast ? <CheckCircle2 className="w-3.5 h-3.5" /> : idx + 1}
                        </span>
                        <span className="type-label-button-sm">{step}</span>
                      </button>
                      {idx < WORKFLOW_STEPS.length - 1 && (
                        <div className="w-8 h-px bg-border" />
                      )}
                    </React.Fragment>
                  );
                })}
              </div>
            </div>

            <span className={`type-caption font-medium ${allCookingStagesDone ? "text-status-green-fg" : "text-ink-muted"}`}>
              {allCookingStagesDone
                ? `Ready for packaging (${cookingStages.length} of ${cookingStages.length} stages done)`
                : `Active stage: ${activeCookingStage} (${completedStagesCount} of ${cookingStages.length} done)`}
            </span>
          </div>

          {/* Main Execution View: 2 Columns (Matching Create GRN / Production Request / Material Issuance) */}
          <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_300px] 2xl:grid-cols-[minmax(0,1fr)_360px] gap-6 items-start">
            {/* Left Column: Interactive Stages / Packaging / QA Summary */}
            <div className="min-w-0 space-y-6">
              {/* ── PHASE 1: COOKING WATERFALL STAGES ── */}
              {isCookingPhase && (
                <div className="p-6 rounded-card border border-border bg-surface space-y-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-0.5">
                      <h2 className="type-subsection text-ink">Kitchen production stages</h2>
                      <p className="type-caption text-ink-muted">
                        Complete each stage in sequence before moving to packaging.
                      </p>
                    </div>
                    <span className="type-caption font-medium text-ink-muted tabular-nums shrink-0">
                      {completedStagesCount} of {cookingStages.length} done
                    </span>
                  </div>

                  {/* Waterfall Stages List */}
                  <div className="space-y-2.5">
                    {cookingStages.map((stName, idx) => {
                      const log = stageLogs[stName];
                      const isDone = Boolean(log?.endTime);
                      const isCurrent = !isDone && activeCookingStage === stName && currentStepIndex === 0;

                      if (isDone) {
                        return (
                          <div
                            key={stName}
                            className="px-4 py-3 rounded-inner border border-border bg-surface flex flex-wrap items-center justify-between gap-2"
                          >
                            <div className="flex items-start gap-3 min-w-0">
                              <div className="w-6 h-6 rounded-pill bg-status-green-bg text-status-green-fg flex items-center justify-center shrink-0 mt-0.5">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              </div>
                              <div className="min-w-0">
                                <div className="type-body-strong text-ink">
                                  {idx + 1}. {stName}
                                </div>
                                <div className="type-caption text-ink-muted mt-0.5">
                                  Completed {formatTo12Hour(log.endTime)}
                                  {log.by ? ` · ${log.by}` : ""}
                                  {log.notes ? ` — "${log.notes}"` : ""}
                                </div>
                              </div>
                            </div>
                            <StatusBadge status="Completed">Done</StatusBadge>
                          </div>
                        );
                      }

                      if (isCurrent) {
                        const stageValidationError = validateStageDateTime();
                        return (
                          <div
                            key={stName}
                            className="p-4 rounded-inner border border-border-selected bg-tint-selected/40 space-y-4 animate-in fade-in"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-3">
                                <div className="w-6 h-6 rounded-pill bg-primary text-on-brand text-[12px] font-semibold flex items-center justify-center shrink-0">
                                  {idx + 1}
                                </div>
                                <span className="type-body-strong text-ink">{stName}</span>
                              </div>
                              <StatusBadge status="In Progress">Current stage</StatusBadge>
                            </div>

                            <div className="pt-3 border-t border-border space-y-4">
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                {/* 1. Completion Date */}
                                <div className="space-y-1.5">
                                  <Label className="type-label-field text-ink-strong">
                                    Completion date <span className="text-semantic-danger">*</span>
                                  </Label>
                                  <div className="relative">
                                    <Input
                                      type="date"
                                      min={getTodayDateString()}
                                      max={getMaxFutureDateString()}
                                      value={stageDate}
                                      onChange={(e) => setStageDate(e.target.value)}
                                      className="h-10 w-full rounded-control border-input bg-surface px-3 pr-9 py-2 type-body text-ink [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:right-3 [&::-webkit-calendar-picker-indicator]:top-1/2 [&::-webkit-calendar-picker-indicator]:-translate-y-1/2 [&::-webkit-calendar-picker-indicator]:h-5 [&::-webkit-calendar-picker-indicator]:w-5 [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-0"
                                    />
                                    <Calendar className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
                                  </div>
                                </div>

                                {/* 2. Completion Time (12-Hour) */}
                                <div className="space-y-1.5">
                                  <div className="flex items-center justify-between">
                                    <Label className="type-label-field text-ink-strong">
                                      Completion time <span className="text-semantic-danger">*</span>
                                    </Label>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setStageDate(getTodayDateString());
                                        const cur = getCurrent12HourTime();
                                        setStageHour(cur.hour);
                                        setStageMinute(cur.minute);
                                        setStagePeriod(cur.period);
                                      }}
                                      className="type-caption font-medium text-primary hover:underline cursor-pointer"
                                    >
                                      Set to now
                                    </button>
                                  </div>
                                  <div className="flex items-center gap-1.5 h-10">
                                    <select
                                      value={stageHour}
                                      onChange={(e) => setStageHour(e.target.value)}
                                      className="h-10 flex-1 px-2.5 type-body border border-input rounded-control bg-surface text-ink font-medium tabular-nums focus:outline-none focus:border-primary focus:shadow-focus cursor-pointer"
                                    >
                                      {Array.from({ length: 12 }, (_, i) => (i + 1).toString().padStart(2, "0")).map((h) => (
                                        <option key={h} value={h}>{h}</option>
                                      ))}
                                    </select>

                                    <span className="font-semibold text-ink-muted type-body shrink-0">:</span>

                                    <select
                                      value={stageMinute}
                                      onChange={(e) => setStageMinute(e.target.value)}
                                      className="h-10 flex-1 px-2.5 type-body border border-input rounded-control bg-surface text-ink font-medium tabular-nums focus:outline-none focus:border-primary focus:shadow-focus cursor-pointer"
                                    >
                                      {Array.from({ length: 60 }, (_, i) => i.toString().padStart(2, "0")).map((m) => (
                                        <option key={m} value={m}>{m}</option>
                                      ))}
                                    </select>

                                    <div className="flex rounded-control border border-input p-1 bg-subtle h-10 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => setStagePeriod("AM")}
                                        className={`px-2.5 py-1 type-caption font-medium rounded-[6px] transition-colors cursor-pointer ${
                                          stagePeriod === "AM"
                                            ? "bg-surface text-ink shadow-card"
                                            : "text-ink-muted hover:text-ink"
                                        }`}
                                      >
                                        AM
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setStagePeriod("PM")}
                                        className={`px-2.5 py-1 type-caption font-medium rounded-[6px] transition-colors cursor-pointer ${
                                          stagePeriod === "PM"
                                            ? "bg-surface text-ink shadow-card"
                                            : "text-ink-muted hover:text-ink"
                                        }`}
                                      >
                                        PM
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              </div>

                              {/* 3. Stage Notes */}
                              <div className="space-y-1.5">
                                <Label className="type-label-field text-ink-strong">
                                  Stage notes / observations <span className="text-ink-muted font-normal">(Optional)</span>
                                </Label>
                                <Input
                                  placeholder="Chef observations, temperature, consistency..."
                                  value={stageNotes}
                                  onChange={(e) => setStageNotes(e.target.value)}
                                  className="h-10 type-body border-input bg-surface rounded-control px-3 text-ink placeholder:text-ink-muted"
                                />
                              </div>

                              {/* Live Validation Notice (Action button is now in top-right header) */}
                              {(stageValidationError || isAdmin) && (
                                <div className="pt-2 border-t border-divider">
                                  {stageValidationError ? (
                                    <span className="type-caption text-semantic-danger font-medium flex items-center gap-1.5">
                                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                      <span>{stageValidationError}</span>
                                    </span>
                                  ) : (
                                    <span className="type-caption text-ink-muted">
                                      Admin view-only mode (kitchen stages operated by Head Cook).
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      }

                      return (
                        <div
                          key={stName}
                          className="px-4 py-3 rounded-inner border border-divider bg-page flex items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-3">
                            <div className="w-6 h-6 rounded-pill bg-status-gray-bg text-ink-muted text-[12px] font-medium flex items-center justify-center shrink-0">
                              {idx + 1}
                            </div>
                            <span className="type-body font-medium text-ink-muted">{stName}</span>
                          </div>
                          <StatusBadge status="Pending">Waiting</StatusBadge>
                        </div>
                      );
                    })}
                  </div>

                  {allCookingStagesDone && (
                    <div className="px-4 py-3 rounded-inner bg-status-green-bg flex items-center gap-2 type-body-secondary font-medium text-status-green-fg animate-in fade-in">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>All {cookingStages.length} kitchen stages completed. Click Proceed to packaging above to continue.</span>
                    </div>
                  )}
                </div>
              )}

              {/* ── PHASE 2: PACKAGING STAGE FORM (Clean 2-Card Layout; Batch details live in right-hand Summary) ── */}
              {isPackagingActive && (
                <div className="space-y-6 animate-in fade-in">
                  {/* Card 1: Packaging Schedule & Results */}
                  <div className="p-6 rounded-card border border-border bg-surface space-y-5">
                    <div className="space-y-0.5">
                      <h2 className="type-subsection text-ink">Packaging schedule &amp; results</h2>
                      <p className="type-caption text-ink-muted">
                        Record packaging date, expiry, and actual packed quantity.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {/* Packaging Date */}
                      <div className="space-y-1.5">
                        <Label className="type-label-field text-ink-strong">
                          Packaging date <span className="text-semantic-danger">*</span>
                        </Label>
                        <div className="relative">
                          <Input
                            type="date"
                            min={getTodayDateString()}
                            max={getMaxFutureDateString()}
                            value={pkgDate}
                            onChange={(e) => setPkgDate(e.target.value)}
                            className="h-10 w-full rounded-control border-input bg-surface px-3 pr-9 py-2 type-body text-ink [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:right-3 [&::-webkit-calendar-picker-indicator]:top-1/2 [&::-webkit-calendar-picker-indicator]:-translate-y-1/2 [&::-webkit-calendar-picker-indicator]:h-5 [&::-webkit-calendar-picker-indicator]:w-5 [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-0"
                          />
                          <Calendar className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
                        </div>
                      </div>

                      {/* Packaging Time (12-Hour) */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <Label className="type-label-field text-ink-strong">
                            Packaging time (12-hour) <span className="text-semantic-danger">*</span>
                          </Label>
                          <button
                            type="button"
                            onClick={() => {
                              setPkgDate(getTodayDateString());
                              const cur = getCurrent12HourTime();
                              setPkgHour(cur.hour);
                              setPkgMinute(cur.minute);
                              setPkgPeriod(cur.period);
                            }}
                            className="type-caption font-medium text-primary hover:underline cursor-pointer"
                          >
                            Set to now
                          </button>
                        </div>
                        <div className="flex items-center gap-1.5 h-10">
                          <select
                            value={pkgHour}
                            onChange={(e) => setPkgHour(e.target.value)}
                            className="h-10 flex-1 px-2.5 type-body border border-input rounded-control bg-surface text-ink font-medium tabular-nums focus:outline-none focus:border-primary focus:shadow-focus cursor-pointer"
                          >
                            {Array.from({ length: 12 }, (_, i) => (i + 1).toString().padStart(2, "0")).map((h) => (
                              <option key={h} value={h}>{h}</option>
                            ))}
                          </select>

                          <span className="font-semibold text-ink-muted type-body shrink-0">:</span>

                          <select
                            value={pkgMinute}
                            onChange={(e) => setPkgMinute(e.target.value)}
                            className="h-10 flex-1 px-2.5 type-body border border-input rounded-control bg-surface text-ink font-medium tabular-nums focus:outline-none focus:border-primary focus:shadow-focus cursor-pointer"
                          >
                            {Array.from({ length: 60 }, (_, i) => i.toString().padStart(2, "0")).map((m) => (
                              <option key={m} value={m}>{m}</option>
                            ))}
                          </select>

                          <div className="flex rounded-control border border-input p-1 bg-subtle h-10 shrink-0">
                            <button
                              type="button"
                              onClick={() => setPkgPeriod("AM")}
                              className={`px-2.5 py-1 type-caption font-medium rounded-[6px] transition-colors cursor-pointer ${
                                pkgPeriod === "AM"
                                  ? "bg-surface text-ink shadow-card"
                                  : "text-ink-muted hover:text-ink"
                              }`}
                            >
                              AM
                            </button>
                            <button
                              type="button"
                              onClick={() => setPkgPeriod("PM")}
                              className={`px-2.5 py-1 type-caption font-medium rounded-[6px] transition-colors cursor-pointer ${
                                pkgPeriod === "PM"
                                  ? "bg-surface text-ink shadow-card"
                                  : "text-ink-muted hover:text-ink"
                              }`}
                            >
                              PM
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Product Expiry Date */}
                      <div className="space-y-1.5">
                        <Label className="type-label-field text-ink-strong">
                          Product expiry date <span className="text-semantic-danger">*</span>
                        </Label>
                        <div className="relative">
                          <Input
                            type="date"
                            min={pkgDate || getTodayDateString()}
                            max={getMaxFutureDateString()}
                            value={pkgExpiryDate}
                            onChange={(e) => setPkgExpiryDate(e.target.value)}
                            className="h-10 w-full rounded-control border-input bg-surface px-3 pr-9 py-2 type-body text-ink [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:right-3 [&::-webkit-calendar-picker-indicator]:top-1/2 [&::-webkit-calendar-picker-indicator]:-translate-y-1/2 [&::-webkit-calendar-picker-indicator]:h-5 [&::-webkit-calendar-picker-indicator]:w-5 [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-0"
                          />
                          <Calendar className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
                        </div>
                      </div>

                      {/* Assigned Packer */}
                      <div className="space-y-1.5">
                        <Label className="type-label-field text-ink-strong">
                          Assigned packer <span className="text-semantic-danger">*</span>
                        </Label>
                        <Input
                          readOnly
                          disabled
                          value={packerDisplayName}
                          className="h-10 type-body border-input bg-page text-ink-secondary font-medium rounded-control px-3 cursor-not-allowed"
                        />
                      </div>

                      {/* Actual Packed Quantity */}
                      <div className="space-y-1.5">
                        <Label className="type-label-field text-ink-strong">
                          Actual packed quantity ({batch.yieldUom || "pieces"}) <span className="text-semantic-danger">*</span>
                        </Label>
                        <Input
                          type="number"
                          min="1"
                          value={pkgQuantity || ""}
                          onChange={(e) => setPkgQuantity(Number(e.target.value))}
                          className="h-10 type-body border-input bg-surface rounded-control font-semibold tabular-nums px-3 text-ink"
                        />
                        {reqQty > 0 && pkgQuantity > 0 && (
                          <p className="type-caption text-ink-muted">
                            Yield: <span className="font-medium text-ink">{((pkgQuantity / reqQty) * 100).toFixed(1)}%</span> of requested ({reqQty} {batch.yieldUom || "pieces"})
                          </p>
                        )}
                      </div>

                      {/* Retention Quantity (Optional) */}
                      <div className="space-y-1.5">
                        <Label htmlFor="packaging-retention-qty" className="type-label-field text-ink-strong">
                          Retention quantity ({batch.yieldUom || "pieces"}){" "}
                          <span className="text-ink-muted font-normal">(Optional)</span>
                        </Label>
                        <Input
                          id="packaging-retention-qty"
                          type="number"
                          min="0"
                          max={pkgQuantity > 0 ? pkgQuantity : undefined}
                          step="1"
                          placeholder="0 (none)"
                          value={pkgRetentionQty}
                          onChange={(e) => setPkgRetentionQty(e.target.value)}
                          className={`h-10 type-body bg-surface rounded-control font-semibold tabular-nums px-3 text-ink ${
                            retentionValidationError ? "border-destructive" : "border-input"
                          }`}
                        />
                        {retentionValidationError ? (
                          <p className="type-caption text-destructive font-medium">
                            {retentionValidationError}
                          </p>
                        ) : parsedPkgRetention > 0 && pkgQuantity > 0 ? (
                          <p className="type-caption text-ink-muted tabular-nums">
                            To inventory: <span className="font-semibold text-ink">{sellablePreviewQty.toLocaleString()}</span> · Retention:{" "}
                            <span className="font-semibold text-primary">{parsedPkgRetention.toLocaleString()}</span> (not for sale)
                          </p>
                        ) : (
                          <p className="type-caption text-ink-muted">
                            QA keep-samples stored separately; leave blank or 0 if none.
                          </p>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Card 2: Proof of Packaging & Remarks */}
                  <div className="p-6 rounded-card border border-border bg-surface space-y-5">
                    <div className="space-y-0.5">
                      <h2 className="type-subsection text-ink">Proof of packaging &amp; remarks</h2>
                      <p className="type-caption text-ink-muted">
                        Upload photo verification before forwarding {previewFgLotCode} to Quality Assurance.
                      </p>
                    </div>

                    <BatchProofField
                      batchId={batchId}
                      label="Proof of packaging photo *"
                      onChange={setPkgProofUrl}
                    />

                    <div className="space-y-1.5">
                      <Label className="type-label-field text-ink-strong">Remarks / notes</Label>
                      <Textarea
                        placeholder="Additional observations, packaging issues, or inspection findings..."
                        rows={2}
                        value={pkgNotes}
                        onChange={(e) => setPkgNotes(e.target.value)}
                        className="type-body-secondary border-input bg-surface rounded-control text-ink placeholder:text-ink-muted"
                      />
                    </div>

                    {isAdmin && (
                      <p className="type-caption text-ink-muted pt-2 border-t border-divider">
                        Admin view-only mode (packaging operated by Head Cook).
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* ── PHASE 3: PACKAGING COMPLETED & SUBMITTED TO QA ── */}
              {(isQaPhase || isPostQaPhase) && (
                <div className="p-6 rounded-card border border-border bg-surface space-y-5 animate-in fade-in">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <div className="w-9 h-9 rounded-pill bg-status-green-bg text-status-green-fg flex items-center justify-center shrink-0 mt-0.5">
                        <CheckCircle2 className="w-5 h-5" />
                      </div>
                      <div>
                        <h2 className="type-card-title text-ink">
                          Packaging completed &amp; forwarded to QA
                        </h2>
                        <p className="type-body-secondary text-ink-secondary mt-0.5">
                          Finished goods lot registered. Batch is awaiting Quality Assurance inspection.
                        </p>
                      </div>
                    </div>
                    <StatusBadge status={batch.status} />
                  </div>

                  <div className="p-4 rounded-inner border border-divider bg-page grid grid-cols-2 sm:grid-cols-4 gap-4">
                    <div>
                      <p className="type-caption text-ink-muted">Finished lot</p>
                      <p className="type-body-strong text-ink mt-0.5">
                        {(batch.fgLotCode || "").replace(/^FG-/i, "") || "Pending"}
                      </p>
                    </div>
                    <div>
                      <p className="type-caption text-ink-muted">Packed quantity</p>
                      <p className="type-body-strong text-ink tabular-nums mt-0.5">
                        {(batch.finalQuantity ?? batch.actualQuantity ?? 0).toLocaleString()} {batch.yieldUom || "jars"}
                      </p>
                      {Number(batch.retentionQuantity ?? 0) > 0 && (
                        <p className="type-caption text-primary font-medium tabular-nums mt-0.5">
                          Retention: {Number(batch.retentionQuantity).toLocaleString()} {batch.yieldUom || "jars"}
                        </p>
                      )}
                    </div>
                    <div>
                      <p className="type-caption text-ink-muted">Packaged by</p>
                      <p className="type-body-strong text-ink mt-0.5">
                        {batch.packagedBy || "Head Cook"}
                      </p>
                    </div>
                    <div>
                      <p className="type-caption text-ink-muted">Expiry date</p>
                      <p className="type-body-strong text-ink mt-0.5">
                        {batch.expiryDate ? batch.expiryDate.slice(0, 10) : "—"}
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Right Rail: Batch Summary + Reserved Materials */}
            <div className="min-w-0 space-y-6">
              {/* Batch Summary Card (Single source of truth for batch metadata) */}
              <div className="p-6 rounded-card border border-border bg-surface space-y-4">
                <h2 className="type-subsection text-ink">Batch summary</h2>
                <dl className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <dt className="type-body-secondary text-ink-muted">Product</dt>
                    <dd className="type-body-secondary font-medium text-ink text-right">
                      {batch.productName}
                    </dd>
                  </div>
                  {batch.variant && (
                    <div className="flex items-start justify-between gap-3">
                      <dt className="type-body-secondary text-ink-muted">Variant</dt>
                      <dd className="type-body-secondary font-medium text-ink text-right">
                        {batch.variant}
                      </dd>
                    </div>
                  )}
                  <div className="flex items-start justify-between gap-3">
                    <dt className="type-body-secondary text-ink-muted">Output lot</dt>
                    <dd className="type-body-secondary font-medium text-ink text-right tabular-nums">
                      {previewFgLotCode}
                    </dd>
                  </div>
                  <div className="flex items-start justify-between gap-3">
                    <dt className="type-body-secondary text-ink-muted">Target output</dt>
                    <dd className="type-body-secondary font-medium text-ink text-right tabular-nums">
                      {reqQty.toLocaleString()} {batch.yieldUom || "jars"}
                    </dd>
                  </div>
                  <div className="flex items-start justify-between gap-3">
                    <dt className="type-body-secondary text-ink-muted">Started</dt>
                    <dd className="type-body-secondary font-medium text-ink text-right tabular-nums">
                      {startedSummary}
                    </dd>
                  </div>
                  <div className="flex items-start justify-between gap-3">
                    <dt className="type-body-secondary text-ink-muted">Assigned cook</dt>
                    <dd className="type-body-secondary font-medium text-ink text-right">
                      {resolveStaffName(batch.assignedCook) || batch.assignedCook || packerDisplayName}
                    </dd>
                  </div>
                  {batch.requestedBy && (
                    <div className="flex items-start justify-between gap-3">
                      <dt className="type-body-secondary text-ink-muted">Requested by</dt>
                      <dd className="type-body-secondary font-medium text-ink text-right">
                        {resolveStaffName(batch.requestedBy) || batch.requestedBy}
                      </dd>
                    </div>
                  )}
                  {batch.approvedBy && (
                    <div className="flex items-start justify-between gap-3">
                      <dt className="type-body-secondary text-ink-muted">Approved by</dt>
                      <dd className="type-body-secondary font-medium text-ink text-right">
                        {resolveStaffName(batch.approvedBy) || batch.approvedBy}
                      </dd>
                    </div>
                  )}
                </dl>

                <div className="pt-4 border-t border-divider flex items-baseline justify-between gap-3">
                  <span className="type-label-field text-ink">Progress</span>
                  <span className={`type-body-strong tabular-nums ${allCookingStagesDone ? "text-status-green-fg" : "text-primary"}`}>
                    {completedStagesCount} / {cookingStages.length} stages
                  </span>
                </div>
              </div>

              {/* Reserved Materials Card */}
              <div className="p-6 rounded-card border border-border bg-surface space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="type-subsection text-ink">Reserved materials</h2>
                  <span className="type-caption text-ink-muted">BOM verified</span>
                </div>

                {materialsList.length === 0 ? (
                  <p className="type-caption text-ink-muted py-2">No reserved materials recorded.</p>
                ) : (
                  <div className="divide-y divide-divider">
                    {materialsList.map((m: any, idx: number) => (
                      <div
                        key={m.reservationId || m.consumptionId || idx}
                        className="py-2.5 first:pt-1 last:pb-0 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="type-body-secondary font-medium text-ink truncate">{m.itemName}</p>
                          {m.lotCode && (
                            <p className="type-caption text-ink-muted tabular-nums">Lot: {m.lotCode}</p>
                          )}
                        </div>
                        <span className="type-body-secondary font-medium text-ink tabular-nums shrink-0">
                          {Number(m.reservedQuantity ?? m.quantityUsed ?? m.requiredQuantity)} {m.uomAbbr || "kg"}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ── Confirmation Modal: Start Production ── */}
      <ActionConfirmModal
        open={startConfirmOpen}
        title="Start production"
        subtitle={`Batch No: ${batch.batchNumber}`}
        description={`Start production for ${batch.productName || batch.recipeName} (${reqQty} ${batch.yieldUom || "units"})? The start time will be recorded now.`}
        confirmText="Start production"
        cancelText="Cancel"
        loading={starting}
        loadingText="Starting..."
        onConfirm={handleStartBatch}
        onClose={() => setStartPromptDismissedFor(batchId)}
      />

      {/* ── Confirmation Modal: Complete Stage ── */}
      {mounted && confirmStageModal && typeof document !== "undefined" && createPortal(
        <div
          className="font-sans fixed inset-0 z-[300] flex items-center justify-center p-4 bg-scrim animate-in fade-in duration-150"
          onClick={() => { if (!stageLoading) setConfirmStageModal(false); }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Confirm stage completion"
            style={{ width: "100%", maxWidth: "440px" }}
            className="w-full max-w-[440px] bg-surface rounded-modal shadow-modal border border-border overflow-hidden flex flex-col p-6 text-ink shrink-0 outline-none animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-col items-center justify-center text-center">
              <div className="w-11 h-11 rounded-pill bg-status-amber-bg text-status-amber-fg flex items-center justify-center mb-4">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <h2 className="type-modal-title text-ink mb-1">
                Confirm stage completion
              </h2>
              <p className="type-caption font-medium text-ink-muted mb-3">
                Batch No: {batch.batchNumber}
              </p>
              <p className="type-body text-ink-secondary mb-6 leading-relaxed">
                Are you sure you want to mark{" "}
                <strong className="text-ink font-semibold">
                  {activeCookingStage !== "Packaging" ? activeCookingStage : "Current Stage"}
                </strong>{" "}
                as complete on <strong className="text-ink font-semibold">{stageDate}</strong> at{" "}
                <strong className="text-ink font-semibold">{formattedStageEndTime}</strong>? This action cannot be reversed.
              </p>
              <div className="flex justify-center gap-3 w-full">
                <button
                  type="button"
                  onClick={() => setConfirmStageModal(false)}
                  disabled={stageLoading}
                  className="flex-1 h-10 px-4 type-label-button text-ink border border-input bg-surface hover:bg-subtle rounded-control transition-colors cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleCompleteCurrentStage}
                  disabled={stageLoading}
                  className="flex-1 h-10 px-4 type-label-button text-on-brand bg-primary hover:bg-primary-hover rounded-control transition-colors cursor-pointer disabled:opacity-50"
                >
                  {stageLoading ? "Confirming..." : "Confirm & proceed"}
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ── Confirmation Modal: Finish Packaging ── */}
      {mounted && confirmPackagingModal && typeof document !== "undefined" && createPortal(
        <div
          className="font-sans fixed inset-0 z-[300] flex items-center justify-center p-4 bg-scrim animate-in fade-in duration-150"
          onClick={() => { if (!pkgLoading) setConfirmPackagingModal(false); }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Confirm packaging finish"
            style={{ width: "100%", maxWidth: "440px" }}
            className="w-full max-w-[440px] bg-surface rounded-modal shadow-modal border border-border overflow-hidden flex flex-col p-6 text-ink shrink-0 outline-none animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-col items-center justify-center text-center">
              <div className="w-11 h-11 rounded-pill bg-status-green-bg text-status-green-fg flex items-center justify-center mb-4">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <h2 className="type-modal-title text-ink mb-1">
                Confirm packaging finish
              </h2>
              <p className="type-caption font-medium text-ink-muted mb-3">
                Batch No: {batch.batchNumber}
              </p>
              <p className="type-body text-ink-secondary mb-6 leading-relaxed">
                Are you sure you want to finalize packaging of{" "}
                <strong className="text-ink font-semibold">
                  {pkgQuantity.toLocaleString()} {batch?.yieldUom || "jars"}
                </strong>
                {parsedPkgRetention > 0 && (
                  <>
                    {" "}(<strong className="text-ink font-semibold">{sellablePreviewQty.toLocaleString()}</strong> to inventory,{" "}
                    <strong className="text-primary font-semibold">{parsedPkgRetention.toLocaleString()}</strong> retention)
                  </>
                )}
                ? This will register the Finished Goods lot and advance the batch to{" "}
                <strong className="text-ink font-semibold">Quality Assurance</strong>.
              </p>
              <div className="flex justify-center gap-3 w-full">
                <button
                  type="button"
                  onClick={() => setConfirmPackagingModal(false)}
                  disabled={pkgLoading}
                  className="flex-1 h-10 px-4 type-label-button text-ink border border-input bg-surface hover:bg-subtle rounded-control transition-colors cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleFinishPackaging}
                  disabled={pkgLoading}
                  className="flex-1 h-10 px-4 type-label-button text-on-brand bg-primary hover:bg-primary-hover rounded-control transition-colors cursor-pointer disabled:opacity-50"
                >
                  {pkgLoading ? "Submitting..." : "Confirm & send to QA"}
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ── Reject Batch Modal (Shared ActionConfirmModal with visible destructive confirm button) ── */}
      <ActionConfirmModal
        open={showRejectModal}
        title="Reject production batch"
        subtitle={`Batch No: ${batch.batchNumber}`}
        description="Record the reason for rejection. A loss report will be generated automatically."
        confirmText="Confirm rejection"
        cancelText="Cancel"
        loading={rejectLoading}
        loadingText="Rejecting..."
        confirmDisabled={!rejectReason.trim()}
        onConfirm={handleRejectBatch}
        onClose={() => {
          if (!rejectLoading) setShowRejectModal(false);
        }}
      >
        <div className="space-y-3 text-left">
          <div className="space-y-1.5">
            <Label className="type-label-field text-ink-strong">
              Reason for rejection <span className="text-destructive">*</span>
            </Label>
            <Input
              placeholder="e.g., Burned during cooking, foreign smell, broken seal"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              className="h-10 type-body-secondary border-input bg-surface rounded-control text-ink placeholder:text-ink-muted"
            />
          </div>

          <div className="space-y-1.5">
            <Label className="type-label-field text-ink-strong">
              Assigned cook / in-charge
            </Label>
            <Input
              readOnly
              disabled
              value={rejectCook}
              className="h-10 type-body-secondary border-input bg-page text-ink-secondary font-medium rounded-control cursor-not-allowed"
            />
          </div>

          <div className="space-y-1.5">
            <Label className="type-label-field text-ink-strong">Additional notes</Label>
            <Textarea
              placeholder="Detailed notes regarding incident..."
              rows={2}
              value={rejectNotes}
              onChange={(e) => setRejectNotes(e.target.value)}
              className="type-body-secondary border-input bg-surface rounded-control text-ink placeholder:text-ink-muted"
            />
          </div>
        </div>
      </ActionConfirmModal>

      {/* ── Pause Production Modal ── */}
      <ActionConfirmModal
        open={showPauseModal}
        title="Pause production"
        subtitle={`Batch No: ${batch.batchNumber}`}
        description="Pause this batch to temporarily halt stage updates and packaging. If production was started by mistake before any stage was completed, you can also use Undo start."
        confirmText="Pause production"
        cancelText="Cancel"
        loading={pauseLoading}
        loadingText="Pausing..."
        confirmDisabled={!pauseReason.trim()}
        onConfirm={handlePauseBatch}
        onClose={() => {
          if (!pauseLoading) setShowPauseModal(false);
        }}
      >
        <div className="space-y-3 text-left">
          <div className="space-y-1.5">
            <Label className="type-label-field text-ink-strong">
              Reason for pausing <span className="text-destructive">*</span>
            </Label>
            <div className="flex flex-wrap gap-1.5 pb-1">
              {[
                "Accidental start",
                "Equipment issue",
                "Shift break",
                "Prep / material delay",
              ].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setPauseReason(preset)}
                  className={`px-2.5 py-1 rounded-pill type-caption border transition-colors cursor-pointer ${
                    pauseReason === preset
                      ? "bg-status-amber-bg text-status-amber-fg border-status-amber-fg/30 font-medium"
                      : "bg-page text-ink-secondary border-border hover:bg-subtle"
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
            <Input
              placeholder="e.g., Accidental start, equipment maintenance, shift break"
              value={pauseReason}
              onChange={(e) => setPauseReason(e.target.value)}
              className="h-10 type-body-secondary border-input bg-surface rounded-control text-ink placeholder:text-ink-muted"
            />
          </div>

          <div className="space-y-1.5">
            <Label className="type-label-field text-ink-strong">Additional notes</Label>
            <Textarea
              placeholder="Optional context for when production resumes..."
              rows={2}
              value={pauseNotes}
              onChange={(e) => setPauseNotes(e.target.value)}
              className="type-body-secondary border-input bg-surface rounded-control text-ink placeholder:text-ink-muted"
            />
          </div>
        </div>
      </ActionConfirmModal>

      {/* ── Resume Production Modal ── */}
      <ActionConfirmModal
        open={showResumeModal}
        title="Resume production"
        subtitle={`Batch No: ${batch.batchNumber}`}
        description={`Resume production for ${batch.productName || batch.recipeName}? Cooking stages and packaging will be unlocked.`}
        confirmText="Resume production"
        cancelText="Cancel"
        loading={resumeLoading}
        loadingText="Resuming..."
        onConfirm={handleResumeBatch}
        onClose={() => {
          if (!resumeLoading) setShowResumeModal(false);
        }}
      >
        <div className="space-y-1.5 text-left">
          <Label className="type-label-field text-ink-strong">Resume notes (optional)</Label>
          <Textarea
            placeholder="Optional note when resuming..."
            rows={2}
            value={resumeNotes}
            onChange={(e) => setResumeNotes(e.target.value)}
            className="type-body-secondary border-input bg-surface rounded-control text-ink placeholder:text-ink-muted"
          />
        </div>
      </ActionConfirmModal>

      {/* ── Undo Start Production Modal ── */}
      <ActionConfirmModal
        open={showUndoStartModal}
        title="Undo production start"
        subtitle={`Batch No: ${batch.batchNumber}`}
        description="This reverts the batch back to Not Started and clears the recorded start time so it can be started accurately later. Issued raw materials stay allocated to this batch."
        confirmText="Undo start"
        cancelText="Keep started"
        loading={undoStartLoading}
        loadingText="Reverting..."
        onConfirm={handleUndoStartBatch}
        onClose={() => {
          if (!undoStartLoading) setShowUndoStartModal(false);
        }}
      >
        <div className="space-y-1.5 text-left">
          <Label className="type-label-field text-ink-strong">Reason (optional)</Label>
          <Input
            placeholder="e.g., Started by mistake"
            value={undoStartReason}
            onChange={(e) => setUndoStartReason(e.target.value)}
            className="h-10 type-body-secondary border-input bg-surface rounded-control text-ink placeholder:text-ink-muted"
          />
        </div>
      </ActionConfirmModal>

      {/* ── Close Confirmation Modal ── */}
      <ActionConfirmModal
        open={confirmCloseModal}
        title="Close batch view?"
        subtitle={`Batch No: ${batch.batchNumber}`}
        description="Completed kitchen stages are already saved, but any unsubmitted stage or packaging inputs will not be saved. Are you sure you want to leave?"
        confirmText="Close"
        cancelText="Stay"
        onConfirm={() => {
          setConfirmCloseModal(false);
          onBack();
        }}
        onClose={() => setConfirmCloseModal(false)}
      />
    </div>
  );
}
