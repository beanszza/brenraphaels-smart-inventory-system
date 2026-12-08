import type { LogEntry } from "./AuditLogsTable";
import {
  createBrenRaphaelsReport,
  formatReportDate,
  formatReportDateTime,
} from "@/lib/pdf/report-template";

export interface AuditPdfOptions {
  moduleTitle: string;
  entityFilter: string;
  filterMode: "all" | "specific" | "range";
  specificDate?: string;
  startDate?: string;
  endDate?: string;
  searchQuery?: string;
  staffName?: string;
}

export async function downloadAuditLogsPdf(logs: LogEntry[], options: AuditPdfOptions) {
  try {
    const generatedAt = new Date();

    let periodLabel = "All Recorded History";
    if (options.filterMode === "specific" && options.specificDate) {
      periodLabel = `Specific Date: ${options.specificDate}`;
    } else if (options.filterMode === "range") {
      const from = options.startDate || "Start";
      const to = options.endDate || "End";
      periodLabel = `${from} to ${to}`;
    }

    const report = await createBrenRaphaelsReport({
      title: "Transaction Audit Log Report",
      subtitle: options.moduleTitle,
      context: periodLabel,
      generatedAt,
    });

    report.addMetaStrip([
      {
        label: "MODULE / SCOPE",
        value: options.moduleTitle,
        subValue: `Filter: ${options.entityFilter || "All"}`,
      },
      {
        label: "TIME PERIOD",
        value: periodLabel,
        subValue: options.searchQuery?.trim()
          ? `Search: "${options.searchQuery.trim().slice(0, 35)}"`
          : undefined,
      },
      {
        label: "PREPARED BY",
        value: options.staffName || "Authorized Administrator",
        subValue: `Total Records: ${logs.length}`,
      },
      { label: "GENERATED", value: formatReportDateTime(generatedAt) },
    ]);

    const tableData: string[][] = logs.map((log, index) => [
      String(index + 1),
      formatReportDateTime(log.timestamp),
      log.activity || "-",
      log.entityName || "-",
      log.user || "-",
    ]);

    report.addSectionHeading(
      "1. Audit log entries",
      "Chronological record of system transactions matching the active filter criteria",
    );

    report.addTable({
      head: ["#", "Date & Time", "Activity / Description", "Target / Entity", "Staff / User"],
      body: tableData,
      emptyMessage: "No audit events matching criteria.",
      fontSize: 7.5,
      columnStyles: {
        0: { cellWidth: 9, halign: "center" },
        1: { cellWidth: 34, halign: "left" },
        2: { cellWidth: 79, halign: "left" },
        3: { cellWidth: 34, halign: "left", fontStyle: "bold" },
        4: { cellWidth: 26, halign: "left" },
      },
    });

    report.addTotalBar("TOTAL AUDIT EVENTS", `${logs.length} event(s)`);

    report.addReportNotes([
      `Official audit trail for ${options.moduleTitle} (${periodLabel}).`,
    ]);

    report.addSignatures([
      {
        label: "Prepared by",
        name: options.staffName || "Authorized Administrator",
        subLabel: `Date: ${formatReportDate(generatedAt)}`,
      },
      {
        label: "Reviewed & verified by",
        name: "Operations / IMS Head",
        subLabel: "Signature",
      },
    ]);

    const safeTitle = options.moduleTitle.toLowerCase().replace(/[^a-z0-9]/g, "_");
    const dateStamp = generatedAt.toISOString().split("T")[0];
    report.finalizeAndSave(`${safeTitle}_audit_report_${dateStamp}.pdf`);
  } catch (error) {
    console.error("Failed to generate Audit Logs PDF report:", error);
  }
}
