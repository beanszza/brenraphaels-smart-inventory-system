export type ImportTarget = "supplier" | "supply";

export interface ImportRowIssue {
  rowNumber: number;
  label: string;
  reason: string;
  category: "missing" | "invalid" | "duplicate_file" | "duplicate_existing";
  raw: Record<string, string>;
}

export interface ImportCleanedNote {
  rowNumber: number;
  label: string;
  changes: string[];
}

export interface ImportAddedRecord {
  rowNumber: number;
  name: string;
  code: string;
}

export interface ImportSummary {
  success: boolean;
  message: string;
  fileName?: string;
  totalRows: number;
  addedCount: number;
  skippedCount: number;
  cleanedCount: number;
  duplicateCount: number;
  addedItems: ImportAddedRecord[];
  skippedRows: ImportRowIssue[];
  cleanedRows: ImportCleanedNote[];
  skippedCsv?: string;
}
