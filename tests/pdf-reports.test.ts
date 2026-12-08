import { beforeEach, describe, expect, it, vi } from "vitest";

const { savedFiles, drawnTexts } = vi.hoisted(() => ({
  savedFiles: [] as string[],
  drawnTexts: [] as string[],
}));

vi.mock("jspdf", async () => {
  const actual = await vi.importActual<typeof import("jspdf")>("jspdf");
  const RealJsPDF = actual.jsPDF;

  class InstrumentedJsPDF extends RealJsPDF {
    constructor(...args: ConstructorParameters<typeof RealJsPDF>) {
      super(...args);
      const originalText = this.text.bind(this);
      this.text = ((
        text: string | string[],
        x: number,
        y: number,
        options?: unknown,
        transform?: unknown,
      ) => {
        if (Array.isArray(text)) {
          drawnTexts.push(text.join(" "));
        } else {
          drawnTexts.push(String(text));
        }
        return originalText(text, x, y, options as never, transform as never);
      }) as typeof this.text;

      this.save = ((filename?: string) => {
        savedFiles.push(String(filename || ""));
        return this;
      }) as typeof this.save;
    }
  }

  return {
    ...actual,
    jsPDF: InstrumentedJsPDF,
    default: InstrumentedJsPDF,
  };
});

import {
  formatReportDate,
  formatReportDateTime,
  formatReportMoney,
  sanitizePdfText,
} from "@/lib/pdf/report-template";
import { downloadDashboardPdf } from "@/components/dashboard/exportDashboardReport";
import { downloadAiInsightsPdf } from "@/components/ai-insights/exportAiInsightsReport";
import { downloadStockWriteOffPdf } from "@/components/inventory/write-off/downloadStockWriteOffPdf";
import { downloadAuditLogsPdf } from "@/components/pages/downloadAuditLogsPdf";
import { downloadSuppliersPdf } from "@/components/resources-suppliers/downloadSuppliersPdf";
import { downloadDeliveryReportPdf } from "@/components/orders-procurement/delivery/downloadDeliveryReportPdf";
import { downloadPurchaseOrderPdf } from "@/components/orders-procurement/po/downloadPurchaseOrderPdf";
import { downloadApprovedPrPdf } from "@/components/orders-procurement/pr/downloadApprovedPrPdf";
import { downloadRequisitionReportPdf } from "@/components/orders-procurement/pr/downloadRequisitionReportPdf";
import { downloadProductionBatchPdf } from "@/components/production/downloadProductionBatchPdf";
import { downloadProductionQaPdf } from "@/components/production/downloadProductionQaPdf";
import { downloadGrnReportPdf } from "@/components/receiving/downloadGrnReportPdf";
import {
  downloadDiscrepancyReportPdf,
  downloadLossReportPdf,
  downloadReturnToSupplierPdf,
} from "@/components/receiving/downloadInboundPdf";

describe("PDF report template & cross-system formatting", () => {
  beforeEach(() => {
    savedFiles.length = 0;
    drawnTexts.length = 0;
  });

  function expectStandardTemplateChrome(expectedFilename: string) {
    expect(savedFiles).toEqual([expectedFilename]);
    const joined = drawnTexts.join("\n");
    expect(joined).toContain("Bren Raphael's");
    expect(joined).toContain("INVENTORY MANAGEMENT SYSTEM");
    expect(joined.toLowerCase()).toContain("system-generated report");
    expect(joined).toMatch(/Page 1 of \d+/);
  }

  it("normalizes unsupported Unicode characters and formats dates/currency cleanly", () => {
    expect(sanitizePdfText("₱45,678.00 — Test • Item")).toBe("PHP 45,678.00 - Test · Item");
    expect(formatReportMoney(45678)).toBe("PHP 45,678.00");
    expect(formatReportDate("2026-11-28T04:42:00+08:00")).toContain("Nov 28, 2026");
    expect(formatReportDateTime("2026-11-28T04:42:00+08:00")).toContain("Nov 28, 2026");
  });

  it("generates Dashboard Analytics PDF with unified branding and system-generated notes", async () => {
    await downloadDashboardPdf({
      generatedAt: "2026-11-28T04:42:00+08:00",
      dateRange: { from: "2026-11-01", to: "2026-11-28", label: "November 2026" },
      kpis: {
        activeInventory: { value: 120, unit: "items" },
        lowStockAlerts: { value: 4, unit: "items" },
        productionBatches: { value: 18, unit: "batches", trend: 12 },
        activeSuppliers: { value: 9, unit: "vendors" },
      },
      procurementTrend: [{ month: "Nov", orders: 14, valueK: 185 }],
      procurementRecommendations: [],
      inventoryForecasts: [],
      supplierPerformance: [],
      inventoryDistribution: [{ name: "Raw Materials", value: 80 }],
      productionQuality: [{ name: "Passed", value: 17 }],
      distribution: [{ branch: "Antipolo Store", received: 45, transfers: 5 }],
    } as never);

    expectStandardTemplateChrome("bren-raphaels-dashboard-2026-11-01_to_2026-11-28.pdf");
  });

  it("generates AI Insights PDF with unified branding and system-generated notes", async () => {
    await downloadAiInsightsPdf(
      {
        createdAt: "2026-11-28T04:42:00+08:00",
        days: 30,
        enoughData: true,
        summary: "Operations are steady.",
        model: "Rules-only",
        confidence: "high",
        stats: {
          stockWatch: { value: "2", note: "2 items low" },
          expiryRisk: { value: "1", note: "1 lot expiring" },
          supplierAlerts: { value: "0", note: "All on time" },
          batchQcPass: { value: "98%", note: "High quality" },
          branchDemand: { value: "High", note: "Antipolo peak" },
        },
        facts: { stockRisks: [], expiringLots: [] },
      } as never,
      [],
    );

    expectStandardTemplateChrome("bren-raphaels-ai-insights-30d-2026-11-28.pdf");
  });

  it("generates Stock Write-Off PDF with unified branding and system-generated notes", async () => {
    await downloadStockWriteOffPdf({
      swoNumber: "SWO-2026-001",
      status: "Approved",
      requestedBy: "Kael Garcia",
      requestedAt: "2026-11-28T04:42:00+08:00",
      items: [
        {
          itemName: "Ube Halaya Jar",
          itemType: "Finished Goods",
          uomName: "jars",
          hasExpiry: true,
          lines: [
            {
              lotCode: "LOT-001",
              quantity: 5,
              expiryDate: "2026-11-27",
              reason: "Expired",
              disposition: "Disposed",
            },
          ],
        },
      ],
    } as never);

    expectStandardTemplateChrome("SWO-2026-001_Report.pdf");
  });

  it("generates Audit Logs PDF with unified branding and system-generated notes", async () => {
    await downloadAuditLogsPdf(
      [
        {
          timestamp: "2026-11-28T04:42:00+08:00",
          activity: "Approved Purchase Order",
          entityName: "PO-2026-001",
          user: "Kael Garcia",
        },
      ] as never,
      {
        moduleTitle: "Procurement",
        entityFilter: "All",
        filterMode: "all",
        staffName: "Kael Garcia",
      },
    );

    expect(savedFiles[0]).toMatch(/^procurement_audit_report_\d{4}-\d{2}-\d{2}\.pdf$/);
    const joined = drawnTexts.join("\n");
    expect(joined).toContain("Bren Raphael's");
    expect(joined.toLowerCase()).toContain("system-generated report");
  });

  it("generates Supplier Directory PDF with unified branding and system-generated notes", async () => {
    await downloadSuppliersPdf(
      [
        {
          supplierId: 1,
          supplierCode: "SUP-001",
          companyName: "Rizal Dairy Corp.",
          contactPerson: "Maria Santos",
          phone: "09171234567",
          email: "sales@rizaldairy.ph",
          address: "Antipolo, Rizal",
          isActive: true,
        },
      ] as never,
      { statusFilter: "Active", staffName: "Kael Garcia" },
    );

    expect(savedFiles[0]).toMatch(/^bren_raphaels_suppliers_directory_\d{4}-\d{2}-\d{2}\.pdf$/);
    const joined = drawnTexts.join("\n");
    expect(joined).toContain("Bren Raphael's");
    expect(joined.toLowerCase()).toContain("system-generated report");
  });

  it("generates Delivery Arrival Report PDF with unified branding", async () => {
    await downloadDeliveryReportPdf({
      deliveryNumber: "DLV-2026-001",
      poNumber: "PO-2026-001",
      supplierName: "Rizal Dairy Corp.",
      status: "Arrived",
      scheduledDate: "2026-11-28",
      actualArrivalDate: "2026-11-28",
      receivedBy: "Kael Garcia",
      items: [
        { itemId: 1, itemCode: "SPL-0001", itemName: "Condensed Milk", purchaseUomName: "Case", poOrderedQuantity: 10, declaredQuantity: 10 },
      ],
    } as never);

    expectStandardTemplateChrome("Delivery-Report-DLV-2026-001.pdf");
  });

  it("generates Purchase Order PDF with unified branding", async () => {
    await downloadPurchaseOrderPdf({
      poNumber: "PO-2026-001",
      prNumber: "PR-2026-001",
      status: "Approved",
      orderDate: "2026-11-28T04:42:00+08:00",
      supplierName: "Rizal Dairy Corp.",
      requestedBy: "Kael Garcia",
      totalAmount: 15000,
      items: [
        { itemName: "Condensed Milk", purchaseUomName: "Case", poItemQuantity: 10, unitPrice: 1500, totalPrice: 15000 },
      ],
    } as never);

    expectStandardTemplateChrome("Purchase-Order-PO-2026-001.pdf");
  });

  it("generates Approved PR PDF with unified branding", async () => {
    await downloadApprovedPrPdf({
      prNumber: "PR-2026-001",
      status: "Approved",
      priority: "High",
      department: "Inventory",
      requestedBy: "Kael Garcia",
      requestDate: "2026-11-25",
      requiredDate: "2026-11-30",
      purpose: "Weekly replenishment",
      items: [{ itemId: 1, itemCode: "SPL-0001", itemName: "Ube", uomName: "kg", actualInventory: 5, requestedQuantity: 50 }],
    } as never);

    expectStandardTemplateChrome("PR-2026-001.pdf");
  });

  it("generates Requisition Lifecycle PDF with unified branding", async () => {
    await downloadRequisitionReportPdf({
      requisition: {
        prId: 1,
        prNumber: "PR-2026-001",
        department: "Inventory",
        requestedBy: "Kael Garcia",
        requestDate: "2026-11-25",
        requiredDate: "2026-11-30",
        status: "Completed",
        priority: "Normal",
        purpose: "Replenishment",
        items: [{ itemCode: "SPL-0001", itemName: "Ube", uomName: "kg", requestedQuantity: 50 }],
      },
      purchaseOrders: [],
      deliveries: [],
      goodsReceipts: [],
      qualityInspections: [],
      discrepancies: [],
      lossReports: [],
      returns: [],
      stockIns: [],
    });

    expectStandardTemplateChrome("PR-2026-001-Lifecycle-Report.pdf");
  });

  it("generates Production Batch PDF with unified branding", async () => {
    await downloadProductionBatchPdf({
      batchId: 1,
      batchNumber: "BATCH-2026-001",
      status: "Completed",
      productName: "Ube Jam",
      variant: "Regular",
      recipeName: "Classic Ube",
      yieldUom: "jars",
      currentStage: "Packaged",
      request: {
        reqNumber: "PROD-001",
        targetQuantity: 100,
        requestedBy: "Kael Garcia",
        approvedBy: "Admin",
        requiredDate: "2026-11-28",
        priority: "Normal",
      },
      issuance: {
        issuanceNumber: "ISS-001",
        issuedBy: "Kael Garcia",
        issuedAt: "2026-11-28T04:00:00+08:00",
        materials: [],
      },
      production: {
        assignedCook: "Chef Marco",
        startedAt: "2026-11-28T04:30:00+08:00",
        stages: [],
      },
      packaging: {
        fgLotCode: "FG-2026-001",
        fgLotStatus: "Available",
        finalQuantity: 98,
        yieldPercentage: 98,
        packagedBy: "Packer 1",
        packagedAt: "2026-11-28T08:00:00+08:00",
        expiryDate: "2027-01-28",
      },
      qa: null,
      stockIn: null,
    } as never);

    expectStandardTemplateChrome("BATCH-2026-001-Report.pdf");
  });

  it("generates Production QA PDF with unified branding", async () => {
    await downloadProductionQaPdf({
      lotCode: "FG-2026-001",
      batchNumber: "BATCH-2026-001",
      productName: "Ube Jam",
      variant: "Regular",
      requestQty: 100,
      packedQty: 98,
      yieldPercentage: 98,
      batchStatus: "Completed",
      qualityStatus: "Passed",
      qaReport: {
        pqaNumber: "PQA-2026-001",
        status: "Passed",
        inspectorName: "QA Inspector",
        inspectedAt: "2026-11-28",
        totalPacked: 98,
        acceptedQty: 98,
        rejectedQty: 0,
      },
    });

    expectStandardTemplateChrome("PQA-2026-001-QA-Report.pdf");
  });

  it("generates GRN PDF with unified branding", async () => {
    await downloadGrnReportPdf({
      grnNumber: "GRN-2026-001",
      deliveryNumber: "DLV-2026-001",
      poNumber: "PO-2026-001",
      supplierName: "Rizal Dairy Corp.",
      status: "Posted",
      receivedDate: "2026-11-28",
      receivedBy: "Kael Garcia",
      items: [
        {
          itemId: 1,
          itemCode: "SPL-0001",
          itemName: "Condensed Milk",
          purchaseUomName: "Case",
          declaredQuantity: 10,
          deliveredQuantity: 10,
          acceptedQuantity: 10,
          rejectedQuantity: 0,
        },
      ],
    });

    expectStandardTemplateChrome("GoodsReceiptNote-GRN-2026-001.pdf");
  });

  it("generates Discrepancy, RTV, and Loss Report PDFs with unified branding", async () => {
    await downloadDiscrepancyReportPdf({
      discrepancyNumber: "DISC-001",
      discrepancyType: "Short",
      status: "Open",
      supplierName: "Rizal Dairy Corp.",
      itemName: "Condensed Milk",
      uomName: "Case",
      orderedQuantity: 10,
      currentReceivedQty: 8,
      discrepancyQuantity: 2,
      createdAt: "2026-11-28T04:42:00+08:00",
    } as never);
    expectStandardTemplateChrome("Discrepancy-Report-DISC-001.pdf");

    savedFiles.length = 0;
    drawnTexts.length = 0;
    await downloadReturnToSupplierPdf({
      rtvNumber: "RTV-001",
      supplierId: 1,
      supplierName: "Rizal Dairy Corp.",
      status: "PendingDispatch",
      itemId: 1,
      itemName: "Condensed Milk",
      uomName: "Case",
      returnedQuantity: 2,
      returnReason: "Damaged cans",
      createdAt: "2026-11-28T04:42:00+08:00",
    } as never);
    expectStandardTemplateChrome("Return-To-Supplier-RTV-001.pdf");

    savedFiles.length = 0;
    drawnTexts.length = 0;
    await downloadLossReportPdf({
      lossReportNumber: "LOSS-001",
      supplierName: "Rizal Dairy Corp.",
      itemName: "Condensed Milk",
      uomName: "Case",
      lostQuantity: 2,
      unitCost: 1500,
      totalCost: 3000,
      reason: "Spoilage",
      isAcknowledged: true,
      createdAt: "2026-11-28T04:42:00+08:00",
    } as never);
    expectStandardTemplateChrome("Loss-Report-LOSS-001.pdf");
  });
});
