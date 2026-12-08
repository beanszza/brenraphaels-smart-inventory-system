/** Shared types for IMS AI Insights and the advisory-only Ask IMS Advisor. */

export const PERIOD_DAYS = [7, 30] as const;
export type PeriodDays = (typeof PERIOD_DAYS)[number];

export type Category =
  | "inventory"
  | "expiry"
  | "procurement"
  | "production"
  | "distribution";

export type Priority = "high" | "watch" | "info";
export type Confidence = "high" | "medium" | "low";
export type RecordType =
  | "item"
  | "lot"
  | "po"
  | "batch"
  | "inspection"
  | "branch_request"
  | "transfer_request"
  | "write_off"
  | "cycle_count";

export const CATEGORY_LABELS: Record<Category, string> = {
  inventory: "Inventory",
  expiry: "Expiry & Waste",
  procurement: "Procurement",
  production: "Production",
  distribution: "Distribution",
};

export const PRIORITY_LABELS: Record<Priority, string> = {
  high: "High",
  watch: "Watch",
  info: "Info",
};

export const CONFIDENCE_LABELS: Record<Confidence, string> = {
  high: "High confidence",
  medium: "Medium confidence",
  low: "Low confidence",
};

export interface EvidenceRef {
  type: RecordType;
  id: number;
}

export interface Insight {
  /** Stable key while the condition persists, so Admin dismissal sticks until numbers worsen. */
  key: string;
  category: Category;
  priority: Priority;
  confidence: Confidence;
  confidenceReason: string;
  headline: string;
  basedOn: string;
  /** Deterministic trace of how the rule computed this insight. */
  steps: string[];
  /** Monotonic numbers that grow when the situation worsens; used to re-surface dismissed cards. */
  numbers: Record<string, number>;
  /** Exact IMS record IDs backing this insight; resolved live in the Evidence drawer (never sent to LLM). */
  records: EvidenceRef[];
  action: { label: string; href: string };
  /** Deterministic fallback suggestion shown when no LLM is configured or validation rejects AI copy. */
  nextStep: string;
  /** Grounded AI explanation verified to quote only numbers present in the facts. */
  ai?: string | null;
}

export interface Stat {
  value: string;
  numericValue: number | null;
  note: string;
  tone?: "up" | "down" | "warn" | "accent" | null;
}

export interface Stats {
  stockWatch: Stat;
  expiryRisk: Stat;
  supplierAlerts: Stat;
  batchQcPass: Stat;
  branchDemand: Stat;
}

export interface StockRiskFact {
  itemId: number;
  name: string;
  unit: string;
  stock: number;
  minStock: number;
  usedPerDay: number;
  daysLeft: number;
  openPoQty: number;
  nextPoNumber: string | null;
  nextPoDays: number | null;
  preferredSupplier: string | null;
  sampleDays: number;
}

export interface ExpiryLotFact {
  lotId: number;
  lotCode: string;
  itemId: number;
  itemName: string;
  unit: string;
  qtyRemaining: number;
  unitCost: number;
  valueAtRisk: number;
  daysToExpiry: number;
  usedPerDay: number;
  projectedUnused: number;
}

export interface WriteOffFact {
  currentCount: number;
  currentValue: number;
  previousCount: number;
  previousValue: number;
  writeOffIds: number[];
}

export interface SupplierAlertFact {
  supplierId: number;
  name: string;
  deliveries: number;
  lateOrRejected: number;
  onTimePct: number;
  previousOnTimePct: number | null;
  openNcrs: number;
  poIds: number[];
}

export interface ProductionQcFact {
  totalBatches: number;
  passedBatches: number;
  rejectedBatches: number;
  passRatePct: number | null;
  previousPassRatePct: number | null;
  rejectedBatchIds: number[];
  source?: "batches" | "inspections";
}

export interface BranchDemandFact {
  branchId: number;
  branchName: string;
  currentRequests: number;
  previousRequests: number;
  changePct: number;
  topProduct: string | null;
  requestIds: number[];
  transferRequestIds?: number[];
}

export interface CycleCountVarianceFact {
  itemId: number;
  itemName: string;
  unit: string;
  systemQty: number;
  countedQty: number;
  variancePct: number;
  cycleCountIds: number[];
}

/** Pre-computed aggregate snapshot. Contains zero PII (no staff/customer emails, phones, or names). */
export interface InsightFacts {
  days: PeriodDays;
  generatedAt: string;
  activeItems: number;
  totalActivityCount: number;
  stockRisks: StockRiskFact[];
  expiringLots: ExpiryLotFact[];
  writeOffs: WriteOffFact;
  supplierAlerts: SupplierAlertFact[];
  productionQc: ProductionQcFact;
  branchDemand: BranchDemandFact[];
  cycleCountVariances: CycleCountVarianceFact[];
}

export interface InsightRun {
  id: number;
  days: PeriodDays;
  createdAt: string;
  enoughData: boolean;
  summary: string | null;
  confidence: Confidence | null;
  model: string | null;
  stats: Stats;
  insights: Insight[];
  facts: InsightFacts;
}

export interface EvidenceRecord {
  type: RecordType;
  id: number;
  code: string;
  label: string;
  detail: string;
  status: string;
  href: string;
}

export interface AdvisorQuota {
  used: number;
  limit: number;
  remaining: number;
  dayKey: string;
}

export interface AdvisorMessage {
  role: "admin" | "advisor";
  text: string;
  model?: string | null;
  guardrail?: boolean;
  action?: { label: string; href: string } | null;
}
