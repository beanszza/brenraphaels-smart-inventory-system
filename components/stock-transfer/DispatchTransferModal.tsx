"use client";

import React, { useState, useEffect, useRef } from "react";
import { Calendar, Clock, Upload, AlertCircle, FileText, Trash2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { actionResponse } from "@/lib/resources/action-response";
import { dispatchTransfer } from "@/app/actions/stock-transfer/dispatch";
import { uploadTransferAttachmentFast } from "@/lib/stock-transfer/upload-attachment";
import { StockTransfer, StockTransferRequest } from "./types";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import ModalWrapper from "@/components/resources-suppliers/ModalWrapper";
import { ModalCloseButton } from "@/components/shared/ModalCloseContext";
import { ActionConfirmModal } from "@/components/shared/ActionConfirmModal";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { useOptionalStaff } from "@/context/StaffContext";
import { StockTransferConfirmModal } from "./StockTransferConfirmModal";

export interface DispatchTransferFormProps {
  transfer: StockTransfer | null;
  request?: StockTransferRequest | null;
  onClose: () => void;
  onSuccess: () => void;
  embedded?: boolean;
}

export interface DispatchTransferModalProps extends DispatchTransferFormProps {
  open: boolean;
}

const ALLOWED_FILE_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp", ".pdf"];
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDateDisplay(dateStr: string | null | undefined) {
  if (!dateStr) return "—";
  const d = new Date(dateStr);
  return isNaN(d.getTime())
    ? dateStr
    : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

interface DispatchTransferBodyProps extends DispatchTransferFormProps {
  active: boolean;
  variant: "page" | "modal";
}

function DispatchTransferBody({
  transfer,
  request,
  active,
  variant,
  embedded = false,
  onClose,
  onSuccess,
}: DispatchTransferBodyProps) {
  const staff = useOptionalStaff();
  const currentStaffName = staff?.name?.trim() || staff?.username?.trim() || "";

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showConfirm, setShowConfirm] = useState(false);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);

  // Form states
  const [actualDispatchDate, setActualDispatchDate] = useState<string>("");
  const [actualDispatchTime, setActualDispatchTime] = useState<string>("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>("");
  const [uploadedProofId, setUploadedProofId] = useState<string | null>(null);
  const [uploadStatus, setUploadStatus] = useState<"idle" | "uploading" | "uploaded" | "error">("idle");
  const [dispatchRemarks, setDispatchRemarks] = useState<string>("");

  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadSeqRef = useRef(0);
  const uploadPromiseRef = useRef<Promise<string> | null>(null);
  const previewUrlRef = useRef<string>("");

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = "";
      }
    };
  }, []);

  const today = new Date();
  const todayStr = today.toISOString().split("T")[0];
  const maxDate = new Date(today);
  maxDate.setDate(maxDate.getDate() + 30);
  const maxDateStr = maxDate.toISOString().split("T")[0];

  useEffect(() => {
    if (active && transfer) {
      const now = new Date();
      const currentToday = now.toISOString().split("T")[0];
      const hours = String(now.getHours()).padStart(2, "0");
      const minutes = String(now.getMinutes()).padStart(2, "0");
      const timeStr = `${hours}:${minutes}`;

      // eslint-disable-next-line react-hooks/set-state-in-effect
      setActualDispatchDate(currentToday);
      setActualDispatchTime(timeStr);
      uploadSeqRef.current += 1;
      uploadPromiseRef.current = null;
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = "";
      }
      setSelectedFile(null);
      setPreviewUrl("");
      setUploadedProofId(null);
      setUploadStatus("idle");
      setDispatchRemarks("");
      setError(null);
      setShowConfirm(false);
      setShowCancelConfirm(false);
    }
  }, [active, transfer, currentStaffName]);

  if (!active || !transfer) return null;

  // Extract scheduled information from transfer.notes or fields
  const scheduledInfo = {
    transportProvider: transfer.courierName || "—",
    vehicleType: "—",
    plateNumber: transfer.vehiclePlate || "—",
    bookingReference: "—",
    transferFee: "—",
    driverName: transfer.driverName || "—",
    driverContact: "—",
  };

  try {
    if (transfer.notes) {
      const parsed = JSON.parse(transfer.notes);
      if (parsed && typeof parsed === "object") {
        if (parsed.transportProvider) scheduledInfo.transportProvider = parsed.transportProvider;
        if (parsed.vehicleType) scheduledInfo.vehicleType = parsed.vehicleType;
        if (parsed.plateNumber) scheduledInfo.plateNumber = parsed.plateNumber;
        if (parsed.bookingReference) scheduledInfo.bookingReference = parsed.bookingReference;
        if (parsed.transferFee) scheduledInfo.transferFee = `₱${Number(parsed.transferFee).toLocaleString()}`;
        if (parsed.driverName) scheduledInfo.driverName = parsed.driverName;
        if (parsed.driverContact) scheduledInfo.driverContact = parsed.driverContact;
      }
    }
  } catch {
    // If not JSON, use raw values
  }

  const handleDateChange = (val: string) => {
    if (val) {
      const parts = val.split("-");
      if (parts[0] && parts[0].length > 4) {
        parts[0] = parts[0].slice(0, 4);
        val = parts.join("-");
      }
    }
    setActualDispatchDate(val);
    setError(null);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const lowerName = file.name.toLowerCase();
    const validExt = ALLOWED_FILE_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
    if (!validExt) {
      setError("Invalid file format. Please upload a JPG, PNG, WebP, or PDF file.");
      e.target.value = "";
      return;
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      setError("File size exceeds the 10MB limit.");
      e.target.value = "";
      return;
    }

    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = "";
    }
    const nextPreview = file.type.startsWith("image/") ? URL.createObjectURL(file) : "";
    previewUrlRef.current = nextPreview;

    setSelectedFile(file);
    setPreviewUrl(nextPreview);
    setUploadedProofId(null);
    setUploadStatus("uploading");
    setError(null);

    const seq = ++uploadSeqRef.current;
    const promise = uploadTransferAttachmentFast(file).then(
      (res) => {
        if (uploadSeqRef.current === seq) {
          setUploadedProofId(res.fileId);
          setUploadStatus("uploaded");
        }
        return res.fileId;
      },
      (err) => {
        if (uploadSeqRef.current === seq) {
          setUploadStatus("error");
          uploadPromiseRef.current = null;
        }
        throw err;
      }
    );
    promise.catch(() => {});
    uploadPromiseRef.current = promise;
  };

  const handleRemoveFile = () => {
    uploadSeqRef.current += 1;
    uploadPromiseRef.current = null;
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = "";
    }
    setSelectedFile(null);
    setPreviewUrl("");
    setUploadedProofId(null);
    setUploadStatus("idle");
  };

  const handlePreSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || !transfer) return;
    setError(null);

    if (!actualDispatchDate) {
      setError("Actual dispatch date is required.");
      return;
    }

    if (actualDispatchDate < todayStr) {
      setError("Actual dispatch date cannot be in the past.");
      return;
    }

    const yearParts = actualDispatchDate.split("-");
    const year = parseInt(yearParts[0], 10);
    const currentYear = new Date().getFullYear();
    if (year < currentYear || year > currentYear + 1) {
      setError(`Please enter a valid dispatch date between ${currentYear} and ${currentYear + 1}.`);
      return;
    }

    if (!actualDispatchTime) {
      setError("Actual dispatch time is required.");
      return;
    }

    if (actualDispatchDate === todayStr) {
      const now = new Date();
      const nowHours = String(now.getHours()).padStart(2, "0");
      const nowMinutes = String(now.getMinutes()).padStart(2, "0");
      const nowTimeStr = `${nowHours}:${nowMinutes}`;
      if (actualDispatchTime < nowTimeStr) {
        setError("Actual dispatch time cannot be earlier than the current time today.");
        return;
      }
    }

    if (!selectedFile) {
      setError("Dispatch proof document or photo is required.");
      return;
    }

    setShowConfirm(true);
  };

  const handleExecuteDispatch = async () => {
    if (loading || !transfer) return;
    setLoading(true);
    setError(null);
    try {
      let uploadedFileId: string | null = uploadedProofId;
      if (selectedFile && !uploadedFileId) {
        try {
          uploadedFileId = uploadPromiseRef.current
            ? await uploadPromiseRef.current
            : (await uploadTransferAttachmentFast(selectedFile)).fileId;
          setUploadedProofId(uploadedFileId);
          setUploadStatus("uploaded");
        } catch (upErr: unknown) {
          setError(
            upErr instanceof Error
              ? upErr.message
              : "Failed to upload dispatch proof to file storage."
          );
          setUploadStatus("error");
          setLoading(false);
          setShowConfirm(false);
          return;
        }
      }

      const dispatchMetadata = {
        actualDispatchDate,
        actualDispatchTime,
        releasedBy: currentStaffName,
        proofFileName: selectedFile?.name || null,
        proofFileId: uploadedFileId,
        proofDataUrl: uploadedFileId,
        remarks: dispatchRemarks.trim() || null,
      };

      const res = await actionResponse(
        dispatchTransfer(transfer.transferId, {
          driverName: scheduledInfo.driverName !== "—" ? scheduledInfo.driverName : transfer.driverName,
          vehiclePlate: scheduledInfo.plateNumber !== "—" ? scheduledInfo.plateNumber : transfer.vehiclePlate,
          courierName: scheduledInfo.transportProvider !== "—" ? scheduledInfo.transportProvider : transfer.courierName,
          actualDispatchDate,
          actualDispatchTime,
          proofFileName: selectedFile?.name || "",
          proofDataUrl: uploadedFileId,
          notes: JSON.stringify(dispatchMetadata),
        })
      );

      if (res.data?.success) {
        toast.success("Stock transfer dispatched successfully and commissary stock deducted.");
        setShowConfirm(false);
        onSuccess();
        onClose();
      } else {
        setError(res.data?.message || "Failed to dispatch stock transfer.");
        setShowConfirm(false);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to dispatch stock transfer.");
      setShowConfirm(false);
    } finally {
      setLoading(false);
    }
  };

  const displayItems =
    request?.items && request.items.length > 0
      ? request.items
      : [
          {
            requestItemId: 1,
            productName: transfer.productName,
            variant: transfer.variant,
            sku: transfer.sku,
            availableQuantity: transfer.transferQuantity,
            requestedQuantity: transfer.transferQuantity,
            suggestedLots: [],
          },
        ];

  const reqNoDisplay = request?.requestNumber || transfer.requestNumber || transfer.transferNumber;
  const destDisplay = request?.toLocationName || transfer.destLocationName || "—";
  const vehicleDisplay =
    scheduledInfo.vehicleType !== "—"
      ? `${scheduledInfo.vehicleType} · ${scheduledInfo.plateNumber}`
      : scheduledInfo.plateNumber;
  const driverDisplay =
    scheduledInfo.driverContact !== "—"
      ? `${scheduledInfo.driverName} · ${scheduledInfo.driverContact}`
      : scheduledInfo.driverName;
  const bookingDisplay =
    scheduledInfo.bookingReference !== "—" && scheduledInfo.transferFee !== "—"
      ? `${scheduledInfo.bookingReference} · ${scheduledInfo.transferFee}`
      : scheduledInfo.bookingReference !== "—"
      ? scheduledInfo.bookingReference
      : scheduledInfo.transferFee;

  const totalDispatchQty = displayItems.reduce((sum, item) => sum + Number(item.requestedQuantity || 0), 0);

  const formContent = (
    <>
      {error && (
        <div className="rounded-control border border-notice-danger-border bg-notice-danger-bg px-3.5 py-2.5 type-body-secondary text-notice-danger-text flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-destructive" />
          <span role="alert">{error}</span>
        </div>
      )}

      <div
        className={
          variant === "page"
            ? "grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_300px] 2xl:grid-cols-[minmax(0,1fr)_340px] gap-6 items-start"
            : "space-y-4"
        }
      >
        {/* Modal-only Scheduled Summary (Page mode shows it in right rail) */}
        {variant === "modal" && (
            <div className="rounded-card border border-border bg-surface p-5 space-y-3.5">
              <div className="space-y-0.5">
                <h3 className="type-subsection text-ink">Scheduled transfer summary</h3>
                <p className="type-caption text-ink-muted">
                  Review the scheduled logistics before releasing stock.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3">
                <div className="space-y-0.5">
                  <span className="block type-caption font-medium text-ink-muted">Transport provider</span>
                  <p className="type-body font-medium text-ink">{scheduledInfo.transportProvider}</p>
                </div>
                <div className="space-y-0.5">
                  <span className="block type-caption font-medium text-ink-muted">Vehicle &amp; plate</span>
                  <p className="type-body font-medium text-ink">{vehicleDisplay}</p>
                </div>
                <div className="space-y-0.5">
                  <span className="block type-caption font-medium text-ink-muted">Driver &amp; contact</span>
                  <p className="type-body font-medium text-ink">{driverDisplay}</p>
                </div>
                <div className="space-y-0.5">
                  <span className="block type-caption font-medium text-ink-muted">Booking ref &amp; fee</span>
                  <p className="type-body font-medium text-ink">{bookingDisplay}</p>
                </div>
              </div>
            </div>
          )}

          {/* Section 1: Finished products to dispatch (Full-width across both columns in page mode) */}
          <div className={variant === "page" ? "xl:col-span-2 rounded-card border border-border bg-surface p-6 space-y-4" : "rounded-card border border-border bg-surface p-6 space-y-4"}>
            <div className="space-y-0.5">
              <h2 className="type-subsection text-ink">
                Finished products to dispatch ({displayItems.length})
              </h2>
              <p className="type-caption text-ink-muted">
                Commissary stock will be deducted from these FEFO lots.
              </p>
            </div>

            <div className="overflow-x-auto custom-scrollbar">
              <table className="w-full text-left border-collapse">
                <thead className="border-b border-divider">
                  <tr className="whitespace-nowrap">
                    <th className="pb-2.5 pr-3 type-caption font-medium text-ink-muted">Product</th>
                    <th className="pb-2.5 px-2 type-caption font-medium text-ink-muted">Commissary</th>
                    <th className="pb-2.5 px-2 type-caption font-medium text-ink-muted">Lot</th>
                    <th className="pb-2.5 px-2 type-caption font-medium text-ink-muted">Expiry date</th>
                    <th className="pb-2.5 pl-2 text-right type-caption font-medium text-ink-muted">Requested Quantity</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-divider">
                  {displayItems.map((item, idx) => (
                    <tr key={item.requestItemId || idx} className="align-middle">
                      <td className="py-2.5 pr-3">
                        <div className="type-body font-medium text-ink">{item.productName}</div>
                        <div className="type-caption text-ink-muted">
                          {[item.variant, item.sku].filter(Boolean).join(" · ") || "—"}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className="type-body text-ink tabular-nums">{item.availableQuantity ?? "—"}</span>
                          <span className="inline-flex items-center px-2 py-0.5 rounded-pill bg-status-green-bg text-status-green-fg type-caption font-medium">
                            In stock
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-2 whitespace-nowrap">
                        {item.suggestedLots && item.suggestedLots.length > 0 ? (
                          <div className="space-y-1">
                            {item.suggestedLots.map((lot, lIdx) => (
                              <div key={lIdx} className="type-body-secondary text-ink-secondary">
                                {lot.lotCode.replace(/^FG-/i, "")}
                              </div>
                            ))}
                          </div>
                        ) : (
                          <span className="type-body-secondary text-ink-muted">—</span>
                        )}
                      </td>
                      <td className="py-2.5 px-2 whitespace-nowrap">
                        {item.suggestedLots && item.suggestedLots.length > 0 ? (
                          <div className="space-y-1">
                            {item.suggestedLots.map((lot, lIdx) => (
                              <div key={lIdx} className="type-body-secondary text-ink">
                                {formatDateDisplay(lot.expiryDate)}
                              </div>
                            ))}
                          </div>
                        ) : (
                          <span className="type-body-secondary text-ink-muted">—</span>
                        )}
                      </td>
                      <td className="py-2.5 pl-2 text-right type-body font-medium text-ink tabular-nums whitespace-nowrap">
                        {item.requestedQuantity}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

        {/* Left Column */}
        <div className="min-w-0 space-y-6">
          {/* Section 2: Dispatch details & proof */}
          <div className="rounded-card border border-border bg-surface p-6 space-y-4">
            <div className="space-y-0.5">
              <h2 className="type-subsection text-ink">Dispatch details &amp; proof</h2>
              <p className="type-caption text-ink-muted">
                Record the actual release time and upload proof of dispatch.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-4">
              {/* Actual dispatch date */}
              <div className="space-y-1.5">
                <label className="block type-label-field text-ink-strong">
                  Actual dispatch date <span className="text-destructive">*</span>
                </label>
                <div className="relative">
                  <Input
                    type="date"
                    min={todayStr}
                    max={maxDateStr}
                    value={actualDispatchDate}
                    onChange={(e) => handleDateChange(e.target.value)}
                    className="w-full h-10 rounded-control border-input bg-surface px-3 pr-10 type-body text-ink cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-0 [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-0 [&::-webkit-calendar-picker-indicator]:w-full [&::-webkit-calendar-picker-indicator]:cursor-pointer"
                  />
                  <Calendar className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-muted" />
                </div>
              </div>

              {/* Actual dispatch time */}
              <div className="space-y-1.5">
                <label className="block type-label-field text-ink-strong">
                  Actual dispatch time <span className="text-destructive">*</span>
                </label>
                <div className="relative">
                  <Input
                    type="time"
                    value={actualDispatchTime}
                    onChange={(e) => {
                      setActualDispatchTime(e.target.value);
                      setError(null);
                    }}
                    className="w-full h-10 rounded-control border-input bg-surface px-3 pr-10 type-body text-ink cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-0 [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-0 [&::-webkit-calendar-picker-indicator]:w-full [&::-webkit-calendar-picker-indicator]:cursor-pointer"
                  />
                  <Clock className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-muted" />
                </div>
              </div>

              {/* Released by (locked to current user) */}
              <div className="space-y-1.5">
                <label className="block type-label-field text-ink-strong">
                  Released by <span className="text-destructive">*</span>
                </label>
                <Input
                  readOnly
                  disabled
                  value={currentStaffName}
                  className="h-10 px-3 rounded-control bg-page border-input type-body text-ink-secondary cursor-not-allowed select-none disabled:opacity-100"
                />
              </div>
            </div>

            {/* Upload photo dropzone */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-1 type-label-field text-ink-strong">
                  <span>Dispatch documents or proof photo</span>
                  <span className="text-destructive">*</span>
                </label>
                {!selectedFile ? (
                  <span className="type-caption font-medium text-destructive">
                    Required to confirm dispatch
                  </span>
                ) : (
                  <span className="type-caption text-ink-disabled">
                    JPG, PNG, or PDF up to 10 MB
                  </span>
                )}
              </div>

              {selectedFile ? (
                <div className="rounded-inner border border-input bg-page p-3 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="size-9 rounded-control bg-status-purple-bg text-status-purple-fg flex items-center justify-center shrink-0">
                        <FileText className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="type-body-secondary font-medium text-ink truncate">
                          {selectedFile.name}
                        </p>
                        <p className="type-caption text-ink-muted flex items-center gap-1.5">
                          <span>{formatFileSize(selectedFile.size)}</span>
                          <span>·</span>
                          {uploadStatus === "uploading" ? (
                            <span className="inline-flex items-center gap-1 text-primary font-medium">
                              <Loader2 className="w-3 h-3 animate-spin" />
                              Uploading...
                            </span>
                          ) : uploadStatus === "uploaded" ? (
                            <span className="text-status-green-fg font-medium">Saved to storage</span>
                          ) : uploadStatus === "error" ? (
                            <span className="text-destructive font-medium">Will retry on submit</span>
                          ) : (
                            <span>Ready to upload</span>
                          )}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <label className="cursor-pointer h-8 px-2.5 rounded-control border border-border bg-surface hover:bg-subtle type-caption font-medium text-ink transition-colors inline-flex items-center gap-1.5">
                        <Upload className="w-3.5 h-3.5" />
                        <span>Change</span>
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept=".pdf,.jpg,.jpeg,.png,.webp"
                          onClick={(e) => {
                            (e.target as HTMLInputElement).value = "";
                          }}
                          onChange={handleFileChange}
                          className="hidden"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={handleRemoveFile}
                        className="h-8 px-2.5 rounded-control border border-notice-danger-border bg-surface text-destructive hover:bg-notice-danger-bg type-caption font-medium transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remove</span>
                      </button>
                    </div>
                  </div>

                  {previewUrl && (
                    <div className="flex justify-center rounded-control border border-topbar bg-surface p-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={previewUrl}
                        alt="Dispatch proof"
                        className="max-h-48 rounded-control object-contain"
                      />
                    </div>
                  )}
                </div>
              ) : (
                <label className="flex flex-col items-center justify-center rounded-inner border border-dashed border-input bg-page py-6 px-4 text-center hover:border-primary hover:bg-tint-selected/40 transition-colors cursor-pointer">
                  <div className="size-9 rounded-pill border border-input bg-surface flex items-center justify-center text-ink-muted mb-2">
                    <Upload className="w-4 h-4" />
                  </div>
                  <span className="type-body-secondary font-medium text-ink">
                    Click to upload dispatch proof or photo
                  </span>
                  <span className="type-caption text-ink-muted mt-0.5">
                    Delivery receipt, loading photo, or signed slip · JPG, PNG, or PDF up to 10 MB
                  </span>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png,.webp"
                    onClick={(e) => {
                      (e.target as HTMLInputElement).value = "";
                    }}
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </label>
              )}
            </div>

            {/* Dispatch remarks */}
            <div className="space-y-1.5">
              <label className="block type-label-field text-ink-strong">
                Dispatch remarks <span className="type-body-secondary font-normal text-ink-disabled">(optional)</span>
              </label>
              <Textarea
                value={dispatchRemarks}
                onChange={(e) => setDispatchRemarks(e.target.value)}
                placeholder="Additional dispatch instructions or notes..."
                maxLength={250}
                rows={2}
                className="rounded-control bg-surface border-input type-body text-ink resize-none"
              />
            </div>
          </div>
        </div>

        {/* Right Column: Sticky Scheduled Logistics Summary (Page Mode) */}
        {variant === "page" && (
          <div className="space-y-6 xl:sticky xl:top-5">
            <div className="rounded-card border border-border bg-surface p-6 space-y-4">
              <h2 className="type-subsection text-ink">Scheduled logistics</h2>

              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3 type-body-secondary">
                  <span className="text-ink-muted">Request No.</span>
                  <span className="font-medium text-ink tabular-nums">{reqNoDisplay}</span>
                </div>
                <div className="flex items-start justify-between gap-3 type-body-secondary">
                  <span className="text-ink-muted shrink-0">Destination</span>
                  <span className="font-medium text-ink text-right break-words">{destDisplay}</span>
                </div>
                <div className="flex items-start justify-between gap-3 type-body-secondary">
                  <span className="text-ink-muted shrink-0">Provider</span>
                  <span className="font-medium text-ink text-right break-words">
                    {scheduledInfo.transportProvider}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-3 type-body-secondary">
                  <span className="text-ink-muted shrink-0">Vehicle &amp; plate</span>
                  <span className="font-medium text-ink text-right break-words">{vehicleDisplay}</span>
                </div>
                <div className="flex items-start justify-between gap-3 type-body-secondary">
                  <span className="text-ink-muted shrink-0">Driver</span>
                  <span className="font-medium text-ink text-right break-words">{driverDisplay}</span>
                </div>
                <div className="flex items-start justify-between gap-3 type-body-secondary">
                  <span className="text-ink-muted shrink-0">Booking &amp; fee</span>
                  <span className="font-medium text-ink text-right break-words">{bookingDisplay}</span>
                </div>
              </div>

              <div className="border-t border-divider pt-3.5 flex items-center justify-between gap-3">
                <span className="type-subsection text-ink">Total units</span>
                <span className="type-card-title text-primary tabular-nums">
                  {totalDispatchQty.toLocaleString()} {totalDispatchQty === 1 ? "unit" : "units"}
                </span>
              </div>

              <p className="type-caption text-ink-muted pt-1">
                Commissary stock deducts when you confirm dispatch.
              </p>
            </div>
          </div>
        )}
      </div>
    </>
  );

  if (variant === "page") {
    return (
      <>
        <form
          onSubmit={handlePreSubmit}
          className={
            embedded
              ? "space-y-6 pb-12 animate-page-in text-ink"
              : "page-container px-4 sm:px-8 w-full space-y-6 pb-12 animate-page-in text-ink"
          }
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="type-page-title text-ink">Dispatch Stock Transfer</h1>
                <StatusBadge status="Scheduled" />
              </div>
              <p className="type-body text-ink-muted">
                {reqNoDisplay} · to {destDisplay} · via {scheduledInfo.transportProvider}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                disabled={loading}
                onClick={() => setShowCancelConfirm(true)}
                className="rounded-control border border-border bg-surface px-4 h-9 type-label-button text-ink hover:bg-subtle shadow-none cursor-pointer"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={loading}
                className="rounded-control bg-primary text-on-brand px-4 h-9 type-label-button hover:bg-primary-hover shadow-none disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {loading ? "Dispatching..." : "Confirm dispatch"}
              </Button>
            </div>
          </div>

          {formContent}
        </form>

        <ActionConfirmModal
          open={showCancelConfirm}
          title="Discard Dispatch Entry?"
          subtitle={`Request No: ${reqNoDisplay}`}
          description="Are you sure you want to cancel? Any unsaved dispatch details or uploaded proof will be lost."
          confirmLabel="Discard & Leave"
          cancelLabel="Stay"
          onCancel={() => setShowCancelConfirm(false)}
          onConfirm={() => {
            setShowCancelConfirm(false);
            onClose();
          }}
        />

        {showConfirm && (
          <StockTransferConfirmModal
            open={showConfirm}
            title="Dispatch Stock Transfer"
            subtitle={`Request No: ${reqNoDisplay}`}
            description={`Are you sure you want to record the actual dispatch of ${transfer.transferQuantity} units to ${destDisplay}? Commissary stock will be deducted accordingly.`}
            confirmText={loading ? "Dispatching..." : "Confirm & Dispatch"}
            loading={loading}
            onCancel={() => {
              if (!loading) setShowConfirm(false);
            }}
            onConfirm={handleExecuteDispatch}
          />
        )}
      </>
    );
  }

  return (
    <>
      <form onSubmit={handlePreSubmit} className="flex min-h-0 flex-1 flex-col overflow-hidden text-ink">
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5 space-y-4">
          {formContent}
        </div>

        {/* Pinned #fafafa Footer Bar (Modal Mode) */}
        <div className="shrink-0 bg-page border-t border-topbar px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <p className="type-caption text-ink-muted">
            Commissary stock deducts when you confirm dispatch.
          </p>
          <div className="flex items-center gap-2">
            <ModalCloseButton
              type="button"
              variant="outline"
              disabled={loading}
              fallbackOnClose={onClose}
              className="rounded-control border border-border bg-surface px-4 h-9 type-label-button text-ink hover:bg-subtle shadow-none transition-colors cursor-pointer"
            >
              Close
            </ModalCloseButton>
            <Button
              type="submit"
              disabled={loading}
              className="rounded-control bg-primary text-on-brand px-4 h-9 type-label-button hover:bg-primary-hover shadow-none transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              Confirm dispatch
            </Button>
          </div>
        </div>
      </form>

      {showConfirm && (
        <StockTransferConfirmModal
          open={showConfirm}
          title="Dispatch Stock Transfer"
          subtitle={`Request No: ${reqNoDisplay}`}
          description={`Are you sure you want to record the actual dispatch of ${transfer.transferQuantity} units to ${destDisplay}? Commissary stock will be deducted accordingly.`}
          confirmText={loading ? "Dispatching..." : "Confirm & Dispatch"}
          loading={loading}
          onCancel={() => {
            if (!loading) setShowConfirm(false);
          }}
          onConfirm={handleExecuteDispatch}
        />
      )}
    </>
  );
}

/**
 * Full-page Dispatch Stock Transfer form matching PR / GRN / Stock-In.
 */
export function DispatchTransferForm(props: DispatchTransferFormProps) {
  return <DispatchTransferBody {...props} active variant="page" />;
}

/**
 * Backward-compatible modal wrapper for standalone modal callers or tests.
 */
export function DispatchTransferModal({
  transfer,
  request,
  open,
  onClose,
  onSuccess,
}: DispatchTransferModalProps) {
  if (!open || !transfer) return null;

  const reqNoDisplay = request?.requestNumber || transfer.requestNumber || transfer.transferNumber;
  const destDisplay = request?.toLocationName || transfer.destLocationName || "—";

  return (
    <ModalWrapper
      open={open}
      title="Dispatch stock transfer"
      titleBadge={<StatusBadge status="Scheduled" />}
      subtitle={`${reqNoDisplay} · to ${destDisplay}`}
      onClose={() => onClose()}
      maxWidthPx={900}
      bodyClassName="flex min-h-0 flex-1 flex-col overflow-hidden"
    >
      <DispatchTransferBody
        active={open}
        variant="modal"
        transfer={transfer}
        request={request}
        onClose={onClose}
        onSuccess={onSuccess}
      />
    </ModalWrapper>
  );
}
