import { Supplier } from "./types";
import {
  createBrenRaphaelsReport,
  formatReportDate,
  formatReportDateTime,
} from "@/lib/pdf/report-template";

export interface SuppliersPdfOptions {
  statusFilter?: string;
  searchQuery?: string;
  staffName?: string;
}

export async function downloadSuppliersPdf(suppliers: Supplier[], options: SuppliersPdfOptions = {}) {
  try {
    const generatedAt = new Date();
    const activeCount = suppliers.filter((s) => s.isActive).length;
    const inactiveCount = suppliers.filter((s) => !s.isActive).length;

    const statusScope =
      options.statusFilter && options.statusFilter !== "All"
        ? `${options.statusFilter} Only`
        : "Complete Directory";

    const report = await createBrenRaphaelsReport({
      title: "Supplier Directory Report",
      subtitle: "Official Vendor Registry",
      context: `Scope: ${statusScope}`,
      generatedAt,
    });

    report.addMetaStrip([
      {
        label: "STATUS SCOPE",
        value: options.statusFilter || "All",
        subValue: `Active: ${activeCount} · Inactive: ${inactiveCount}`,
      },
      {
        label: "TOTAL RECORDS",
        value: `${suppliers.length} supplier(s)`,
        subValue: options.searchQuery?.trim()
          ? `Search: "${options.searchQuery.trim().slice(0, 35)}"`
          : undefined,
      },
      { label: "PREPARED BY", value: options.staffName || "Authorized Administrator" },
      { label: "GENERATED", value: formatReportDateTime(generatedAt) },
    ]);

    const tableData: string[][] = suppliers.map((supplier, index) => {
      const code = supplier.supplierCode || `SUP-${String(supplier.supplierId).padStart(3, "0")}`;
      const contactInfo = [supplier.phone, supplier.email].filter(Boolean).join("\n");
      const statusText = supplier.isActive ? "Active" : "Inactive";
      return [
        String(index + 1),
        code,
        supplier.companyName || "-",
        supplier.contactPerson || "-",
        contactInfo || "-",
        supplier.address || "-",
        statusText,
      ];
    });

    report.addSectionHeading(
      "1. Registered suppliers",
      "Partner and vendor contact details, addresses, and current status",
    );

    report.addTable({
      head: [
        "#",
        "Supplier Code",
        "Company Name",
        "Contact Person",
        "Contact Info",
        "Address",
        "Status",
      ],
      body: tableData,
      emptyMessage: "No suppliers found.",
      fontSize: 7.5,
      columnStyles: {
        0: { cellWidth: 8, halign: "center" },
        1: { cellWidth: 24, halign: "left", fontStyle: "bold" },
        2: { cellWidth: 42, halign: "left", fontStyle: "bold" },
        3: { cellWidth: 28, halign: "left" },
        4: { cellWidth: 38, halign: "left" },
        5: { cellWidth: 28, halign: "left" },
        6: { cellWidth: 14, halign: "center" },
      },
    });

    report.addTotalBar(
      "TOTAL SUPPLIERS LISTED",
      `${suppliers.length} supplier(s) (Active: ${activeCount}, Inactive: ${inactiveCount})`,
    );

    report.addReportNotes();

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

    const dateStamp = generatedAt.toISOString().split("T")[0];
    report.finalizeAndSave(`bren_raphaels_suppliers_directory_${dateStamp}.pdf`);
  } catch (error) {
    console.error("Failed to generate Supplier Directory PDF report:", error);
    throw error;
  }
}
