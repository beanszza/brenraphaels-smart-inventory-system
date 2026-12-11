import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import ProductionRequestsTab from "@/components/production/ProductionRequestsTab";
import MaterialIssuanceTab from "@/components/production/MaterialIssuanceTab";
import ProductionQaTab from "@/components/production/ProductionQaTab";
import ProductionStockInTab from "@/components/production/ProductionStockInTab";
import ProductionTrackingTab from "@/components/production/ProductionTrackingTab";
import ConfigurationTab from "@/components/production/ConfigurationTab";
import LossTab from "@/components/production/LossTab";
import type { ProductionRequestEntity, MaterialIssuanceDTO, FinishedProductItem, ProductionBatchEntity } from "@/components/production/types";

const read = vi.hoisted(() => vi.fn());
vi.mock("@/app/actions/production/requests", () => ({ listProductionRequests: read }));
vi.mock("@/app/actions/production/issuances", () => ({ listIssuances: read }));
vi.mock("@/app/actions/production/batches", () => ({ listBatches: read, createBatch: vi.fn() }));
vi.mock("@/app/actions/production/quality", () => ({ listProductionQa: read, reviewProductionQa: vi.fn() }));
vi.mock("@/app/actions/production/products", () => ({ listFinishedProducts: read, createFinishedProduct: vi.fn() }));
vi.mock("@/app/actions/production/product-detail", () => ({ updateFinishedProduct: vi.fn(), deleteFinishedProduct: vi.fn() }));
vi.mock("@/app/actions/production/lookups", () => ({ listItems: read }));
vi.mock("@/app/actions/production/batch-add-to-inventory", () => ({ commitBatchInventory: vi.fn() }));
vi.mock("@/components/production/ProductionRequestModal", () => ({ default: () => null, formatTimeTo12Hour: vi.fn() }));
vi.mock("@/components/production/BatchLifecycleSummaryModal", () => ({ default: () => null }));
vi.mock("@/components/production/MaterialIssuanceModal", () => ({ default: () => null }));
vi.mock("@/components/production/ProductionBatchDetailView", () => ({ default: () => null }));
vi.mock("@/components/production/ProductionImage", () => ({ ProductionImage: () => null }));
vi.mock("@/lib/production/image-client", () => ({ uploadProductionImage: vi.fn() }));

it("renders Requests rows during server rendering without a browser read", () => {
  const row = {
    prodReqId: 1, reqNumber: "PR-2026-99", productName: "Ube Jam", status: "Approved", quantity: 25,
    priority: "High", recipeName: "Jam Recipe"
  } as ProductionRequestEntity;
  const html = renderToStaticMarkup(<ProductionRequestsTab initialRows={[row]} currentUser="staff" />);
  expect(html).toContain("PR-2026-99");
  expect(html).toContain("Ube Jam");
  expect(html).not.toContain("Loading Production");
  expect(read).not.toHaveBeenCalled();
});

it("renders Material Issuance rows during server rendering", () => {
  const row = {
    issuanceId: 1, issuanceNumber: "MI-99", reqNumber: "PR-99", productName: "Ube Jam",
    recipeName: "Jam Recipe", requestQuantity: 25, status: "Pending"
  } as MaterialIssuanceDTO;
  const html = renderToStaticMarkup(<MaterialIssuanceTab initialRows={[row]} />);
  expect(html).toContain("MI-99");
  expect(html).not.toContain("Loading Production");
  expect(read).not.toHaveBeenCalled();
});

it.each([
  ["tracking", <ProductionTrackingTab key="tracking" initialRows={[]} currentUser="staff" />],
  ["qa", <ProductionQaTab key="qa" initialRows={[]} currentUser="staff" />],
  ["stockin", <ProductionStockInTab key="stockin" initialRows={[]} initialItems={[]} currentUser="staff" />],
  ["configuration", <ConfigurationTab key="configuration" initialRows={[]} />],
  ["loss", <LossTab key="loss" initialRows={[]} />],
])("renders the %s empty state on the server, without a loading flash", (_name, element) => {
  const html = renderToStaticMarkup(element);
  expect(html).toContain("No ");
  expect(html).not.toContain("Loading Production");
  expect(read).not.toHaveBeenCalled();
});

it("displays Batch Number for In Progress / Completed requests and omits min-h-[280px]", () => {
  const row = {
    prodReqId: 2,
    reqNumber: "PRQ-2026-0002",
    productName: "Ube Jam Havanero",
    status: "Completed",
    quantity: 30,
    priority: "Medium",
    recipeName: "Ube Halaya v1",
    batches: [{ batchId: 10, batchNumber: "BTH-UBEJAM-20261112-0001", status: "Stocked In", stage: "Completed", currentStage: "Completed", estimatedQuantity: 30, actualQuantity: 30, productionDate: null, startedAt: null, completedDate: null }],
  } as ProductionRequestEntity;
  const html = renderToStaticMarkup(<ProductionRequestsTab initialRows={[row]} currentUser="staff" />);
  expect(html).toContain("BTH-UBEJAM-20261112-0001");
  expect(html).not.toContain("min-h-[280px]");
});

it("hides photo and selling price columns in ConfigurationTab (managed in CREOMS)", () => {
  const uuid = "550e8400-e29b-41d4-a716-446655440000";
  const resolvedUrl = "https://storage.test/products/c2-green-tea.webp";
  const row: FinishedProductItem = {
    productId: 42,
    itemId: 101,
    itemName: "C2 Green Tea",
    sellingPrice: 125.5,
    sku: "C2GR-250ML-JAR",
    variant: "250mL Jar",
    packagingType: "Jar",
    imageUrl: uuid,
    resolvedImageUrl: resolvedUrl,
    isActive: true,
  };
  const html = renderToStaticMarkup(<ConfigurationTab initialRows={[row]} />);
  expect(html).toContain("C2 Green Tea");
  expect(html).not.toContain(">Photo<");
  expect(html).not.toContain(`src="${uuid}"`);
  expect(html).not.toContain(`src="${resolvedUrl}"`);
  expect(html).not.toContain("₱125.50");
  expect(html).not.toContain(">Price<");
});

it("shows an issued request under In Progress as Pending, with no Ready for Production sub-tab", () => {
  const row = {
    prodReqId: 3, reqNumber: "PRQ-2026-0003", productName: "Ube Jam", status: "Materials Issued", quantity: 10,
    priority: "Medium", recipeName: "Jam Recipe",
    batches: [{ batchId: 11, batchNumber: "BTH-UJ-20261129-0001", status: "Not Started", stage: "Pre-Production", currentStage: "Pre-Production", estimatedQuantity: 10, actualQuantity: 0, productionDate: null, startedAt: null, completedDate: null }],
  } as ProductionRequestEntity;
  const html = renderToStaticMarkup(<ProductionRequestsTab initialRows={[row]} currentUser="staff" />);
  expect(html).not.toContain("Ready for Production");
  expect(html).toContain("In Progress");
  expect(html).toContain(">Pending<");
  expect(html).toContain("BTH-UJ-20261129-0001");
});

it("lists a Not Started batch in Production Tracking as Not Yet Started", () => {
  const batch = { batchId: 11, batchNumber: "BTH-UJ-20261129-0001", productName: "Ube Jam", recipeName: "Jam Recipe", status: "Not Started", stage: "Pre-Production", currentStage: "Pre-Production", estimatedQuantity: 10, yieldUom: "jars" } as unknown as ProductionBatchEntity;
  const html = renderToStaticMarkup(<ProductionTrackingTab initialRows={[batch]} currentUser="staff" />);
  expect(html).toContain("BTH-UJ-20261129-0001");
  expect(html).toContain("Not Yet Started");
  expect(html).not.toContain("Pre-Production");
});

it("lists a Paused batch in Production Tracking and Production Requests with Paused badge and reason", () => {
  const batch = {
    batchId: 12,
    batchNumber: "BTH-UJ-20261129-0002",
    productName: "Ube Jam",
    recipeName: "Jam Recipe",
    status: "Paused",
    stage: "Steaming",
    currentStage: "Steaming",
    estimatedQuantity: 10,
    yieldUom: "jars",
    pauseInfo: { pausedAt: "2026-12-11T08:00:00.000Z", pausedBy: "Head Cook", reason: "Accidental start", notes: "" },
  } as unknown as ProductionBatchEntity;
  const trackingHtml = renderToStaticMarkup(<ProductionTrackingTab initialRows={[batch]} currentUser="staff" />);
  expect(trackingHtml).toContain("BTH-UJ-20261129-0002");
  expect(trackingHtml).toContain("Paused");
  expect(trackingHtml).toContain("Accidental start");

  const req = {
    prodReqId: 4,
    reqNumber: "PRQ-2026-0004",
    productName: "Ube Jam",
    status: "Paused",
    quantity: 10,
    priority: "Medium",
    recipeName: "Jam Recipe",
    batches: [{ batchId: 12, batchNumber: "BTH-UJ-20261129-0002", status: "Paused", stage: "Steaming", currentStage: "Steaming", estimatedQuantity: 10, actualQuantity: 0, productionDate: null, startedAt: null, completedDate: null }],
  } as ProductionRequestEntity;
  const reqHtml = renderToStaticMarkup(<ProductionRequestsTab initialRows={[req]} currentUser="staff" />);
  expect(reqHtml).toContain("BTH-UJ-20261129-0002");
  expect(reqHtml).toContain(">Paused<");
});
