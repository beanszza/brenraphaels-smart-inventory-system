"use client";

import React, { useState } from "react";
import { AlertCircle } from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { ActionConfirmModal } from "@/components/shared/ActionConfirmModal";

export type ProductionActionType = "approve" | "reject";

interface ProductionActionModalProps {
  open: boolean;
  actionType: ProductionActionType;
  reqNumber: string;
  onConfirm: (notes?: string) => Promise<void> | void;
  onClose: () => void;
}

/**
 * Confirmation modal for approving or rejecting a Production Request.
 * Uses the shared ActionConfirmModal (matching PR, PO, and Branch Requests).
 */
export function ProductionActionModal({
  open,
  actionType,
  reqNumber,
  onConfirm,
  onClose,
}: ProductionActionModalProps) {
  const [reason, setReason] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const isReject = actionType === "reject";

  const title = isReject ? "Reject Production Request" : "Approve Production Request";
  const subtitle = `Production Request No: ${reqNumber}`;
  const description = isReject
    ? `Please provide a reason for rejecting production request ${reqNumber}. The request will be marked as Rejected and any reserved material lots will be released.`
    : `Are you sure you want to approve production request ${reqNumber}? This will mark it as Approved and authorize material issuance for inventory staging.`;

  const handleClose = () => {
    if (loading) return;
    setReason("");
    setValidationError(null);
    setSubmitError(null);
    onClose();
  };

  const handleConfirm = async () => {
    const trimmed = reason.trim();
    if (isReject && !trimmed) {
      setValidationError("A rejection reason is required before confirming.");
      return;
    }
    setValidationError(null);
    setSubmitError(null);
    setLoading(true);
    try {
      await onConfirm(trimmed);
      setReason("");
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Unable to update production request.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <ActionConfirmModal
      open={open}
      title={title}
      subtitle={subtitle}
      description={description}
      confirmLabel={isReject ? "Confirm Rejection" : "Confirm Approval"}
      cancelLabel="Cancel"
      loading={loading}
      confirmDisabled={isReject && !reason.trim()}
      errorMessage={submitError}
      onClose={handleClose}
      onConfirm={handleConfirm}
    >
      {isReject && (
        <div className="space-y-1.5">
          <label className="type-label-field text-ink flex items-center gap-1">
            Rejection Reason <span className="text-destructive">*</span>
          </label>
          <Textarea
            rows={3}
            maxLength={500}
            placeholder="State the reason why this production request is being rejected..."
            value={reason}
            aria-invalid={Boolean(validationError)}
            onChange={(e) => {
              setReason(e.target.value);
              if (validationError && e.target.value.trim()) setValidationError(null);
            }}
            className={`type-body-secondary resize-none bg-surface rounded-control p-3 border ${
              validationError ? "!border-destructive focus-visible:!ring-destructive" : "border-input"
            }`}
          />
          {validationError && (
            <p role="alert" className="type-caption text-destructive flex items-center gap-1 mt-1 font-medium">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" /> {validationError}
            </p>
          )}
        </div>
      )}
    </ActionConfirmModal>
  );
}
