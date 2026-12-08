"use client";

import { useEffect, useRef, useState } from "react";
import { Upload, Trash2, Loader2, AlertCircle, CheckCircle2 } from "lucide-react";
import { removeBatchImage } from "@/app/actions/production/images";
import { uploadProductionImage } from "@/lib/production/image-client";

export function BatchProofField({
  batchId,
  label,
  onChange,
}: {
  batchId: number;
  label: string;
  onChange: (id: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [uploaded, setUploaded] = useState(false);
  const [error, setError] = useState("");
  const [previewUrl, setPreviewUrl] = useState<string>("");
  const [fileName, setFileName] = useState<string>("");
  const previewUrlRef = useRef<string>("");
  const uploadSeqRef = useRef(0);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = "";
      }
    };
  }, []);

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    // Check size limit: 8MB
    if (file.size > 8 * 1024 * 1024) {
      setError("File size exceeds 8MB limit.");
      return;
    }

    const seq = ++uploadSeqRef.current;
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = "";
    }
    const objectUrl = URL.createObjectURL(file);
    previewUrlRef.current = objectUrl;

    setPreviewUrl(objectUrl);
    setFileName(file.name);
    setUploaded(false);
    setBusy(true);
    setError("");
    onChange("");

    try {
      const fileId = await uploadProductionImage("batch", batchId, file);
      if (uploadSeqRef.current !== seq) return;
      setUploaded(true);
      onChange(fileId);
    } catch (err) {
      if (uploadSeqRef.current !== seq) return;
      setError(err instanceof Error ? err.message : "Upload failed. Please try again.");
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = "";
      }
      setPreviewUrl("");
      setFileName("");
      setUploaded(false);
      onChange("");
    } finally {
      if (uploadSeqRef.current === seq) {
        setBusy(false);
      }
    }
  };

  const handleRemove = async () => {
    uploadSeqRef.current += 1;
    setRemoving(true);
    setBusy(false);
    setError("");
    try {
      const result = await removeBatchImage(batchId);
      if (!result.success) throw new Error(result.message || "The image could not be removed.");
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = "";
      }
      setPreviewUrl("");
      setFileName("");
      setUploaded(false);
      onChange("");
    } catch (error) {
      setError(error instanceof Error ? error.message : "The image could not be removed.");
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div className="space-y-1.5">
      <span className="block type-label-field text-ink-strong">{label}</span>
      <div className="rounded-inner border border-dashed border-input bg-page transition-colors">
        {previewUrl ? (
          <div className="p-4 space-y-3">
            <div className="flex flex-col items-center justify-center p-3 bg-surface rounded-control border border-border">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previewUrl}
                alt="Proof of packaging"
                className="max-h-56 rounded-control object-contain border border-divider"
              />
              <div className="mt-2 flex items-center justify-center gap-2 max-w-xs">
                <p className="type-caption text-ink-muted truncate">
                  {fileName || "packaging-proof.jpg"}
                </p>
                {busy && (
                  <span className="inline-flex items-center gap-1 type-caption font-medium text-primary shrink-0">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    Uploading...
                  </span>
                )}
                {!busy && uploaded && (
                  <span className="inline-flex items-center gap-1 type-caption font-medium text-status-green-fg shrink-0">
                    <CheckCircle2 className="w-3 h-3" />
                    Saved
                  </span>
                )}
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <label className="cursor-pointer h-8 px-3 rounded-control border border-input bg-surface hover:bg-subtle type-label-button-sm text-ink transition-colors inline-flex items-center gap-1.5">
                <Upload className="w-3.5 h-3.5" />
                Change file
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/*"
                  onClick={(e) => { (e.target as HTMLInputElement).value = ""; }}
                  onChange={handleFileChange}
                  className="hidden"
                />
              </label>
              <button
                type="button"
                disabled={removing}
                onClick={handleRemove}
                className="h-8 px-3 rounded-control border border-notice-danger-border bg-surface hover:bg-notice-danger-bg type-label-button-sm text-semantic-danger transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {removing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                Remove
              </button>
            </div>
          </div>
        ) : (
          <label className="flex flex-col items-center justify-center cursor-pointer py-6 px-4 hover:bg-switcher rounded-inner transition-colors">
            <Upload className="w-5 h-5 text-ink-muted mb-1.5" />
            <span className="type-body-secondary font-medium text-ink">
              Click to upload packaging proof photo <span className="text-semantic-danger">*</span>
            </span>
            <span className="type-caption text-ink-muted mt-0.5">
              JPG, PNG, WebP up to 8 MB
            </span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/*"
              onClick={(e) => { (e.target as HTMLInputElement).value = ""; }}
              onChange={handleFileChange}
              className="hidden"
            />
          </label>
        )}
      </div>
      {error && (
        <p className="type-caption text-semantic-danger font-medium flex items-center gap-1.5 mt-1">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}
