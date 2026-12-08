"use client";

import React, { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import ModalWrapper from "./ModalWrapper";
import {
  importSuppliersFromFile,
  importSuppliesFromFile,
} from "@/lib/resources-suppliers/import-actions";
import type { ImportSummary, ImportTarget } from "@/lib/resources/import-types";

interface ImportSpreadsheetModalProps {
  open: boolean;
  target: ImportTarget;
  onClose: () => void;
  onImportSuccess: () => void;
}

const MAX_BYTES = 5 * 1024 * 1024;

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function ImportSpreadsheetModal({
  open,
  target,
  onClose,
  onImportSuccess,
}: ImportSpreadsheetModalProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState("");
  const [dragActive, setDragActive] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [summary, setSummary] = useState<ImportSummary | null>(null);

  const isSupplier = target === "supplier";
  const title = isSupplier ? "Import Suppliers" : "Import Supplies";
  const subtitle = isSupplier
    ? "Upload an Excel (.xlsx) or CSV (.csv) spreadsheet. Valid rows are cleaned and added; incomplete or duplicate rows are skipped."
    : "Upload an Excel (.xlsx) or CSV (.csv) spreadsheet. Valid supply rows are cleaned and added; incomplete or duplicate rows are skipped.";

  const resetState = () => {
    setSelectedFile(null);
    setFileError("");
    setSummary(null);
    if (inputRef.current) inputRef.current.value = "";
  };

  const handleClose = () => {
    if (submitting) return;
    resetState();
    onClose();
  };

  const acceptFile = (file: File | null | undefined) => {
    setFileError("");
    setSummary(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }

    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".xlsx") && !lower.endsWith(".csv")) {
      setSelectedFile(null);
      setFileError("Only Excel (.xlsx) and CSV (.csv) files are accepted.");
      return;
    }
    if (file.size === 0) {
      setSelectedFile(null);
      setFileError("The selected file is empty.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setSelectedFile(null);
      setFileError("File exceeds the 5 MB size limit.");
      return;
    }

    setSelectedFile(file);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    acceptFile(e.target.files?.[0]);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    if (submitting) return;
    acceptFile(e.dataTransfer.files?.[0]);
  };

  const handleSubmit = async () => {
    if (!selectedFile || submitting) return;
    setSubmitting(true);
    setFileError("");

    try {
      const formData = new FormData();
      formData.append("file", selectedFile);

      const result = isSupplier
        ? await importSuppliersFromFile(formData)
        : await importSuppliesFromFile(formData);

      if (!result.success) {
        setFileError(result.message);
        toast.error(result.message);
        return;
      }

      setSummary(result);

      if (result.addedCount > 0) {
        toast.success(result.message);
        onImportSuccess();
      } else {
        toast.warning(result.message);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Unable to process file. Please try again.";
      setFileError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadSkipped = () => {
    if (!summary?.skippedCsv) return;
    const blob = new Blob([summary.skippedCsv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${target}-skipped-rows.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <ModalWrapper
      open={open}
      title={title}
      subtitle={subtitle}
      onClose={handleClose}
      maxWidthPx={640}
      confirmOnClose={false}
      bodyClassName="min-h-0 flex-1 flex flex-col overflow-hidden"
    >
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-6 py-5 space-y-5 custom-scrollbar">
        {!summary ? (
          <>
            <div className="space-y-2">
              <label htmlFor="spreadsheet-import-input" className="block type-label-field text-ink">
                Spreadsheet File <span className="text-destructive">*</span>
              </label>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!submitting) setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDrop}
                onClick={() => {
                  if (!submitting) inputRef.current?.click();
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if ((e.key === "Enter" || e.key === " ") && !submitting) {
                    e.preventDefault();
                    inputRef.current?.click();
                  }
                }}
                className={`rounded-control border border-dashed px-5 py-7 text-center transition-colors cursor-pointer ${
                  fileError
                    ? "border-destructive bg-surface"
                    : dragActive
                    ? "border-primary bg-subtle"
                    : "border-border bg-page hover:bg-subtle"
                }`}
              >
                <input
                  ref={inputRef}
                  id="spreadsheet-import-input"
                  type="file"
                  accept=".xlsx,.csv"
                  onChange={handleFileChange}
                  disabled={submitting}
                  className="hidden"
                />

                {selectedFile ? (
                  <div className="space-y-1">
                    <p className="type-body font-medium text-ink break-all">{selectedFile.name}</p>
                    <p className="type-caption text-ink-muted tabular-nums">
                      {formatFileSize(selectedFile.size)} · Click or drop another file to replace
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <p className="type-body font-medium text-ink">
                      Click to choose a file or drag and drop here
                    </p>
                    <p className="type-caption text-ink-muted">
                      Accepts Excel (.xlsx) or CSV (.csv) · Max 5 MB · Up to 1,000 rows
                    </p>
                  </div>
                )}
              </div>

              {selectedFile && !submitting && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={resetState}
                    className="type-caption text-ink-muted hover:text-ink transition-colors cursor-pointer"
                  >
                    Clear file
                  </button>
                </div>
              )}

              {fileError && (
                <p className="type-caption font-medium text-destructive">{fileError}</p>
              )}
            </div>

            <div className="rounded-control border border-border bg-page p-4 space-y-2">
              <p className="type-label-field text-ink">Expected columns</p>
              {isSupplier ? (
                <p className="type-caption text-ink-secondary">
                  Required: Company Name, Contact Person, Email, Phone, Address. Optional: Website.
                </p>
              ) : (
                <p className="type-caption text-ink-secondary">
                  Required: Supply Name, Category, Unit of Measurement, Min Stock, Max Stock, Suppliers.
                </p>
              )}
              <p className="type-caption text-ink-muted">
                {isSupplier
                  ? "Extra spaces, casing, phone formatting, and common email domain typos are cleaned automatically. Rows with missing required fields or duplicates are skipped."
                  : "Extra spaces, casing, and number formatting are cleaned automatically. Rows with missing required fields, unmatched references, or duplicates are skipped."}
              </p>
            </div>
          </>
        ) : (
          <div className="space-y-5">
            <div className="space-y-1">
              <p className="type-body font-medium text-ink">{summary.message}</p>
              {summary.fileName && (
                <p className="type-caption text-ink-muted">
                  File: {summary.fileName} · {summary.totalRows} row{summary.totalRows === 1 ? "" : "s"} scanned
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-control border border-border bg-page px-3.5 py-3">
                <p className="type-caption text-ink-muted">Added</p>
                <p className="mt-1 type-modal-title text-ink tabular-nums">{summary.addedCount}</p>
              </div>
              <div className="rounded-control border border-border bg-page px-3.5 py-3">
                <p className="type-caption text-ink-muted">Skipped</p>
                <p className="mt-1 type-modal-title text-ink tabular-nums">{summary.skippedCount}</p>
              </div>
              <div className="rounded-control border border-border bg-page px-3.5 py-3">
                <p className="type-caption text-ink-muted">Cleaned</p>
                <p className="mt-1 type-modal-title text-ink tabular-nums">{summary.cleanedCount}</p>
              </div>
              <div className="rounded-control border border-border bg-page px-3.5 py-3">
                <p className="type-caption text-ink-muted">Duplicates</p>
                <p className="mt-1 type-modal-title text-ink tabular-nums">{summary.duplicateCount}</p>
              </div>
            </div>

            {summary.addedItems.length > 0 && (
              <div className="space-y-2">
                <p className="type-label-field text-ink">
                  Added ({summary.addedItems.length})
                </p>
                <div className="max-h-40 overflow-y-auto rounded-control border border-border bg-surface divide-y divide-border">
                  {summary.addedItems.map((item) => (
                    <div
                      key={`${item.rowNumber}-${item.code}`}
                      className="flex items-center justify-between gap-3 px-3.5 py-2"
                    >
                      <span className="type-body-secondary text-ink truncate">{item.name}</span>
                      <span className="type-caption text-ink-muted tabular-nums shrink-0">
                        Row {item.rowNumber} · {item.code}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {summary.cleanedRows.length > 0 && (
              <div className="space-y-2">
                <p className="type-label-field text-ink">
                  Data Cleaning Applied ({summary.cleanedRows.length})
                </p>
                <div className="max-h-40 overflow-y-auto rounded-control border border-border bg-surface divide-y divide-border">
                  {summary.cleanedRows.map((note) => (
                    <div key={`clean-${note.rowNumber}`} className="px-3.5 py-2 space-y-0.5">
                      <p className="type-body-secondary font-medium text-ink">
                        Row {note.rowNumber} · {note.label}
                      </p>
                      <p className="type-caption text-ink-muted">{note.changes.join("; ")}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {summary.skippedRows.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="type-label-field text-ink">
                    Skipped Rows ({summary.skippedRows.length})
                  </p>
                  {summary.skippedCsv && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleDownloadSkipped}
                      className="h-8 rounded-control border border-border bg-surface px-3 type-caption font-medium text-ink shadow-none hover:bg-subtle cursor-pointer"
                    >
                      Download Skipped Rows (.csv)
                    </Button>
                  )}
                </div>
                <div className="max-h-52 overflow-y-auto rounded-control border border-border bg-surface divide-y divide-border">
                  {summary.skippedRows.map((issue) => (
                    <div key={`skip-${issue.rowNumber}-${issue.label}`} className="px-3.5 py-2.5 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="type-body-secondary font-medium text-ink truncate">
                          Row {issue.rowNumber} · {issue.label}
                        </span>
                      </div>
                      <p className="type-caption text-destructive">{issue.reason}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center justify-end gap-2.5 border-t border-topbar bg-page px-6 py-4">
        {!summary ? (
          <>
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={handleClose}
              className="h-9 rounded-control border border-border bg-surface px-4 type-label-button text-ink shadow-none transition-colors hover:bg-subtle cursor-pointer"
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={!selectedFile || submitting}
              onClick={handleSubmit}
              className="h-9 rounded-control bg-primary px-4 type-label-button text-on-brand shadow-none transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
            >
              {submitting ? "Scanning & Importing..." : "Scan & Import"}
            </Button>
          </>
        ) : (
          <>
            <Button
              type="button"
              variant="outline"
              onClick={resetState}
              className="h-9 rounded-control border border-border bg-surface px-4 type-label-button text-ink shadow-none transition-colors hover:bg-subtle cursor-pointer"
            >
              Import Another File
            </Button>
            <Button
              type="button"
              onClick={handleClose}
              className="h-9 rounded-control bg-primary px-4 type-label-button text-on-brand shadow-none transition-colors hover:bg-primary-hover cursor-pointer"
            >
              Done
            </Button>
          </>
        )}
      </div>
    </ModalWrapper>
  );
}
