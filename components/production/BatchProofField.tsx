"use client";

import { useState } from "react";
import { Upload, Trash2, Loader2, AlertCircle } from "lucide-react";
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
  const [error, setError] = useState("");
  const [previewUrl, setPreviewUrl] = useState<string>("");
  const [fileName, setFileName] = useState<string>("");

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    // Check size limit: 8MB
    if (file.size > 8 * 1024 * 1024) {
      setError("File size exceeds 8MB limit.");
      return;
    }

    setBusy(true);
    setError("");

    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = reader.result as string;
      setPreviewUrl(dataUrl);
      setFileName(file.name);

      try {
        const fileId = await uploadProductionImage("batch", batchId, file);
        onChange(fileId);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Upload failed. Please try again.");
        setPreviewUrl("");
        setFileName("");
        onChange("");
      } finally {
        setBusy(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRemove = async () => {
    setBusy(true);
    setError("");
    try {
      const result = await removeBatchImage(batchId);
      if (!result.success) throw new Error(result.message || "The image could not be removed.");
      setPreviewUrl("");
      setFileName("");
      onChange("");
    } catch (error) {
      setError(error instanceof Error ? error.message : "The image could not be removed.");
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-1.5">
      <span className="block type-label-field text-ink-strong">{label}</span>
      <div className="rounded-inner border border-dashed border-input bg-page transition-colors">
        {busy ? (
          <div className="flex flex-col items-center justify-center py-6 px-4 text-ink-muted gap-2">
            <Loader2 className="w-5 h-5 text-primary animate-spin" />
            <span className="type-body-secondary font-medium text-ink">Uploading proof photo...</span>
            <span className="type-caption text-ink-muted">Please wait while the image is being confirmed.</span>
          </div>
        ) : previewUrl ? (
          <div className="p-4 space-y-3">
            <div className="flex flex-col items-center justify-center p-3 bg-surface rounded-control border border-border">
              <img
                src={previewUrl}
                alt="Proof of packaging"
                className="max-h-56 rounded-control object-contain border border-divider"
              />
              <p className="mt-2 type-caption text-ink-muted truncate max-w-xs text-center">
                {fileName || "packaging-proof.jpg"}
              </p>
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
                onClick={handleRemove}
                className="h-8 px-3 rounded-control border border-notice-danger-border bg-surface hover:bg-notice-danger-bg type-label-button-sm text-semantic-danger transition-colors inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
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
