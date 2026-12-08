import type {
  Confidence,
  Insight,
  InsightFacts,
  PeriodDays,
  Priority,
  Stats,
} from "./types";

/**
 * Deterministic IMS AI Insights rules engine.
 * Every number, priority, and confidence level is computed in pure TypeScript.
 * The LLM only writes explanations afterwards and is validated against these numbers.
 */
export const RULES = {
  /** Minimum operational records (items + recent activity) before showing insights instead of guessing. */
  minItems: 1,
  /** Stock-out thresholds in days of cover. */
  stockoutHighDays: 3,
  stockoutWatchDays: 7,
  /** FEFO expiry windows in days. */
  expiryHighDays: 7,
  expiryWatchDays: 14,
  /** Write-off spike threshold (% increase vs prior period, with a minimum peso floor). */
  writeOffRisePct: 25,
  writeOffMinValue: 1000,
  /** Supplier reliability thresholds. */
  supplierMinDeliveries: 3,
  supplierOnTimeFloorPct: 80,
  /** Production QC pass rate floor. */
  qcMinBatches: 3,
  qcPassFloorPct: 85,
  /** Branch demand spike threshold. */
  branchMinRequests: 3,
  branchSpikePct: 30,
  /** Cycle-count variance threshold (%). */
  cycleVariancePct: 5,
  /** Confidence thresholds by sample size. */
  sampleHigh: 14,
  sampleMedium: 5,
} as const;

const MAX_RECORDS = 10;
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const fmtPeso = (v: number) => `₱${Math.round(v).toLocaleString("en-PH")}`;
const periodLabel = (days: PeriodDays) => (days === 7 ? "this week" : "in the last 30 days");
const priorLabel = (days: PeriodDays) => (days === 7 ? "the prior 7 days" : "the prior 30 days");

export function confidenceFor(
  sample: number,
  ceiling: Confidence = "high",
): { confidence: Confidence; reason: string } {
  const level: Confidence =
    sample >= RULES.sampleHigh ? "high" : sample >= RULES.sampleMedium ? "medium" : "low";
  const order: Confidence[] = ["low", "medium", "high"];
  const confidence = order[Math.min(order.indexOf(level), order.indexOf(ceiling))];
  const reason =
    confidence === "low"
      ? `Low because it rests on a small sample (${sample}); a few more records could shift it.`
      : confidence === "medium"
        ? `Medium because it rests on ${sample} data points over the window.`
        : `High because it rests on ${sample} data points, enough for the pattern to hold.`;
  return { confidence, reason };
}

export function enoughData(facts: Pick<InsightFacts, "activeItems" | "totalActivityCount">): boolean {
  return facts.activeItems >= RULES.minItems && facts.totalActivityCount > 0;
}

export function buildInsights(facts: InsightFacts): Insight[] {
  if (!enoughData(facts)) return [];
  const out: Insight[] = [];
  const when = periodLabel(facts.days);

  // 1. Stock-out risk (Inventory + Procurement)
  for (const item of facts.stockRisks.slice(0, 3)) {
    const { confidence, reason } = confidenceFor(item.sampleDays);
    const poNote = item.nextPoNumber
      ? item.nextPoDays !== null
        ? `${item.nextPoNumber} due in ${plural(item.nextPoDays, "day")}`
        : `${item.nextPoNumber} open (${item.openPoQty} ${item.unit})`
      : "no open PO covering it";
    const priority: Priority =
      item.daysLeft <= RULES.stockoutHighDays || item.stock <= 0 ? "high" : "watch";

    const basedOn =
      item.usedPerDay > 0
        ? `${item.stock} ${item.unit} on hand, avg ${item.usedPerDay} ${item.unit}/day (${item.sampleDays}d); ${poNote}`
        : `${item.stock} ${item.unit} on hand (min ${item.minStock} ${item.unit}); ${poNote}`;

    out.push({
      key: `inventory:stockout:${item.itemId}`,
      category: "inventory",
      priority,
      confidence,
      confidenceReason: reason,
      headline:
        item.stock <= 0
          ? `${item.name} is out of stock`
          : `${item.name} may run out in ~${plural(item.daysLeft, "day")}`,
      basedOn,
      steps: [
        `Checked current inventory for ${item.name}: ${item.stock} ${item.unit} (minimum level: ${item.minStock} ${item.unit}).`,
        item.usedPerDay > 0
          ? `Measured average usage over ${item.sampleDays} days: ${item.usedPerDay} ${item.unit}/day (~${plural(item.daysLeft, "day")} of cover).`
          : `No production issuances recorded in the last ${item.sampleDays} days; flagged because stock is at or below minimum.`,
        `Checked open Purchase Orders: ${poNote}.`,
      ],
      numbers: {
        daysShort: Math.max(1, RULES.stockoutWatchDays + 1 - item.daysLeft),
        stock: Math.round(item.stock),
      },
      records: [{ type: "item", id: item.itemId }],
      action: { label: "Create PR", href: "/orders-procurement/create-pr" },
      nextStep: item.preferredSupplier
        ? `Follow up with ${item.preferredSupplier} on open deliveries or raise an urgent Purchase Requisition.`
        : "Check stock counts and raise a Purchase Requisition before production is impacted.",
    });
  }

  // 2. FEFO Expiry risk (Food / Kitchen Inventory)
  if (facts.expiringLots.length > 0) {
    // Group expiring lots by item so the Admin sees one clear FEFO card per at-risk ingredient
    const byItem = new Map<number, typeof facts.expiringLots>();
    for (const lot of facts.expiringLots) {
      const list = byItem.get(lot.itemId) ?? [];
      list.push(lot);
      byItem.set(lot.itemId, list);
    }

    const groups = [...byItem.values()]
      .sort((a, b) => {
        const minA = Math.min(...a.map((l) => l.daysToExpiry));
        const minB = Math.min(...b.map((l) => l.daysToExpiry));
        if (minA !== minB) return minA - minB;
        const valA = a.reduce((s, l) => s + l.valueAtRisk, 0);
        const valB = b.reduce((s, l) => s + l.valueAtRisk, 0);
        return valB - valA;
      })
      .slice(0, 2);

    for (const group of groups) {
      const first = group[0];
      const soonest = Math.min(...group.map((l) => l.daysToExpiry));
      const isExpired = soonest <= 0;
      const expiredCount = group.filter((l) => l.daysToExpiry <= 0).length;
      const totalQty = Math.round(group.reduce((s, l) => s + l.qtyRemaining, 0) * 10) / 10;
      const totalValue = Math.round(group.reduce((s, l) => s + l.valueAtRisk, 0));
      const totalUnused = Math.round(group.reduce((s, l) => s + l.projectedUnused, 0) * 10) / 10;
      const lotCodes = group.slice(0, 3).map((l) => l.lotCode).join(", ");
      const priority: Priority = soonest <= RULES.expiryHighDays ? "high" : "watch";
      const usagePart = first.usedPerDay > 0 ? `; kitchen uses ~${first.usedPerDay} ${first.unit}/day` : "";

      const headline = isExpired
        ? expiredCount === group.length
          ? `${plural(group.length, `${first.itemName} lot`)} ${group.length === 1 ? "is" : "are"} expired on hand`
          : `${plural(expiredCount, `${first.itemName} lot`)} expired, ${group.length - expiredCount} expiring soon`
        : `${plural(group.length, `${first.itemName} lot`)} ${group.length === 1 ? "expires" : "expire"} within ${plural(soonest, "day")}`;

      out.push({
        key: `expiry:fefo:${first.itemId}`,
        category: "expiry",
        priority,
        confidence: "high",
        confidenceReason: "High because expiry dates and remaining quantities come directly from active InventoryLots.",
        headline,
        basedOn: `${lotCodes} · ${totalQty} ${first.unit} (${fmtPeso(totalValue)})${usagePart}`,
        steps: [
          `Scanned active InventoryLots for ${first.itemName} expired or expiring within ${RULES.expiryWatchDays} days.`,
          `Found ${plural(group.length, "lot")} (${lotCodes}) totaling ${totalQty} ${first.unit} worth ${fmtPeso(totalValue)}.`,
          isExpired
            ? `Oldest lot expired ${plural(Math.max(1, Math.abs(soonest)), "day")} ago and still has remaining stock on hand.`
            : totalUnused > 0 && first.usedPerDay > 0
              ? `At ~${first.usedPerDay} ${first.unit}/day usage, about ${totalUnused} ${first.unit} may go unused before expiry.`
              : `Soonest lot expires in ${plural(soonest, "day")}.`,
        ],
        numbers: {
          lots: group.length,
          valueAtRisk: totalValue,
          urgency: Math.max(1, RULES.expiryWatchDays + 1 - Math.max(0, soonest)),
        },
        records: group.slice(0, MAX_RECORDS).map((l) => ({ type: "lot", id: l.lotId })),
        action: isExpired
          ? { label: "Open Write-Offs", href: "/inventory/write-off" }
          : { label: "Inspect Lots", href: "/inventory/raw-materials" },
        nextStep: isExpired
          ? `Quarantine ${lotCodes} and file a Stock Write-Off or disposal. Do not issue expired lots to production.`
          : `Prioritize ${lotCodes} under FEFO in upcoming kitchen batches before expiry.`,
      });
    }
  }

  // 3. Write-Off / Spoilage Spike
  const wo = facts.writeOffs;
  if (wo.currentValue >= RULES.writeOffMinValue) {
    const risePct =
      wo.previousValue > 0
        ? Math.round(((wo.currentValue - wo.previousValue) / wo.previousValue) * 100)
        : 100;
    if (risePct >= RULES.writeOffRisePct) {
      const { confidence, reason } = confidenceFor(wo.currentCount, "medium");
      out.push({
        key: "expiry:writeoffs",
        category: "expiry",
        priority: risePct >= 50 ? "high" : "watch",
        confidence,
        confidenceReason: reason,
        headline: `Stock write-offs rose ${risePct}% ${when}`,
        basedOn: `${fmtPeso(wo.currentValue)} across ${plural(wo.currentCount, "write-off")} vs ${fmtPeso(wo.previousValue)} in ${priorLabel(facts.days)}`,
        steps: [
          `Summed StockWriteOffs posted ${when}: ${fmtPeso(wo.currentValue)} (${plural(wo.currentCount, "record")}).`,
          `Compared against ${priorLabel(facts.days)}: ${fmtPeso(wo.previousValue)} (${plural(wo.previousCount, "record")}).`,
          `Change of +${risePct}% exceeded the ${RULES.writeOffRisePct}% alert threshold.`,
        ],
        numbers: { value: Math.round(wo.currentValue), count: wo.currentCount },
        records: wo.writeOffIds.slice(0, MAX_RECORDS).map((id) => ({ type: "write_off", id })),
        action: { label: "Open Write-Offs", href: "/inventory/write-off" },
        nextStep: "Review the write-off reasons and storage conditions to prevent repeat spoilage.",
      });
    }
  }

  // 4. Supplier Reliability (Procurement)
  for (const sup of facts.supplierAlerts
    .filter((s) => s.deliveries >= RULES.supplierMinDeliveries && (s.onTimePct < RULES.supplierOnTimeFloorPct || s.openNcrs > 0))
    .slice(0, 2)) {
    const { confidence, reason } = confidenceFor(sup.deliveries);
    const priority: Priority = sup.onTimePct < 70 || sup.openNcrs >= 2 ? "high" : "watch";
    const priorNote =
      sup.previousOnTimePct !== null ? ` vs ${sup.previousOnTimePct}% in ${priorLabel(facts.days)}` : "";

    out.push({
      key: `procurement:supplier:${sup.supplierId}`,
      category: "procurement",
      priority,
      confidence,
      confidenceReason: reason,
      headline: `${sup.name} on-time rate dropped to ${sup.onTimePct}%`,
      basedOn: `${sup.lateOrRejected} of ${sup.deliveries} deliveries late or rejected (${facts.days}d)${priorNote}${sup.openNcrs ? ` · ${plural(sup.openNcrs, "open NCR")}` : ""}`,
      steps: [
        `Checked Purchase Orders and Goods Receipts for ${sup.name} over the last ${facts.days} days: ${sup.deliveries} deliveries.`,
        `${sup.lateOrRejected} were received after ExpectedArrivalDate or rejected (${sup.onTimePct}% on-time).`,
        ...(sup.openNcrs ? [`Found ${plural(sup.openNcrs, "open Non-Conformance Report")} linked to this supplier.`] : []),
      ],
      numbers: {
        lateOrRejected: sup.lateOrRejected,
        shortfallPct: Math.max(1, 100 - sup.onTimePct),
      },
      records: sup.poIds.slice(0, MAX_RECORDS).map((id) => ({ type: "po", id })),
      action: { label: "Open Supplier", href: "/resources-suppliers" },
      nextStep: `Review ${sup.name}'s open POs and consider splitting urgent orders with a backup vendor.`,
    });
  }

  // 5. Production & Quality Control
  const qc = facts.productionQc;
  if (qc.totalBatches >= RULES.qcMinBatches && qc.passRatePct !== null && (qc.passRatePct < RULES.qcPassFloorPct || qc.rejectedBatches >= 2)) {
    const isIncomingQa = qc.source === "inspections";
    const { confidence, reason } = confidenceFor(qc.totalBatches);
    const priority: Priority = qc.passRatePct < 75 ? "high" : "watch";
    const unitOne = isIncomingQa ? "flagged inspection" : "rejected batch";
    const unitMany = isIncomingQa ? "flagged inspections" : "rejected batches";
    const recordType = isIncomingQa ? "inspection" : "batch";
    out.push({
      key: "production:qc",
      category: "production",
      priority,
      confidence,
      confidenceReason: reason,
      headline: isIncomingQa
        ? `Incoming QA pass rate is ${qc.passRatePct}% (${plural(qc.rejectedBatches, unitOne, unitMany)})`
        : `Batch QC pass rate is ${qc.passRatePct}% (${plural(qc.rejectedBatches, unitOne, unitMany)})`,
      basedOn: isIncomingQa
        ? `${qc.passedBatches} passed, ${qc.rejectedBatches} flagged across ${qc.totalBatches} completed QA inspections ${when}`
        : `${qc.passedBatches} passed, ${qc.rejectedBatches} rejected across ${qc.totalBatches} inspected batches ${when}`,
      steps: [
        isIncomingQa
          ? `Counted completed QualityInspections ${when}: ${qc.totalBatches} total.`
          : `Counted inspected ProductionBatches ${when}: ${qc.totalBatches} total.`,
        `${qc.passedBatches} passed QA (${qc.passRatePct}%) and ${qc.rejectedBatches} had rejections.`,
      ],
      numbers: {
        rejected: qc.rejectedBatches,
        failPct: 100 - qc.passRatePct,
      },
      records: qc.rejectedBatchIds.slice(0, MAX_RECORDS).map((id) => ({ type: recordType, id })),
      action: { label: "Open Quality Control", href: "/quality-control" },
      nextStep: isIncomingQa
        ? "Review flagged incoming QA inspections and follow up with the suppliers on rejected quantities."
        : "Inspect rejection reasons and check raw material lots used in the failed batches.",
    });
  }

  // 6. Branch Demand Surge (Distribution)
  for (const br of facts.branchDemand
    .filter((b) => b.currentRequests >= RULES.branchMinRequests && b.changePct >= RULES.branchSpikePct)
    .slice(0, 2)) {
    const { confidence, reason } = confidenceFor(br.currentRequests, "medium");
    const combinedRecords = [
      ...br.requestIds.map((id) => ({ type: "branch_request" as const, id })),
      ...(br.transferRequestIds ?? []).map((id) => ({ type: "transfer_request" as const, id })),
    ].slice(0, MAX_RECORDS);
    const usesTransfersOnly = br.requestIds.length === 0 && (br.transferRequestIds?.length ?? 0) > 0;
    out.push({
      key: `distribution:branch:${slug(br.branchName)}`,
      category: "distribution",
      priority: br.changePct >= 60 ? "high" : "watch",
      confidence,
      confidenceReason: reason,
      headline: `${br.branchName} requests jumped +${br.changePct}% ${when}`,
      basedOn: `${plural(br.currentRequests, "transfer request")} (${facts.days}d) vs ${br.previousRequests} in ${priorLabel(facts.days)}${br.topProduct ? `; mostly ${br.topProduct}` : ""}`,
      steps: [
        `Counted transfer requests for ${br.branchName} ${when}: ${br.currentRequests}.`,
        `Compared against ${priorLabel(facts.days)}: ${br.previousRequests} (+${br.changePct}%).`,
        ...(br.topProduct ? [`Most requested item: ${br.topProduct}.`] : []),
      ],
      numbers: { changePct: br.changePct, requests: br.currentRequests },
      records: combinedRecords,
      action: usesTransfersOnly
        ? { label: "Open Transfers", href: "/stock-transfer" }
        : { label: "Open Requests", href: "/branch-requests" },
      nextStep: "Check finished-product stock and production schedule before the next branch dispatch.",
    });
  }

  // 7. Cycle-Count Variance (Inventory Accuracy)
  for (const cv of facts.cycleCountVariances
    .filter((v) => Math.abs(v.variancePct) >= RULES.cycleVariancePct)
    .slice(0, 1)) {
    out.push({
      key: `inventory:variance:${cv.itemId}`,
      category: "inventory",
      priority: Math.abs(cv.variancePct) >= 15 ? "high" : "watch",
      confidence: "high",
      confidenceReason: "High because variance is measured directly from physical CycleCountItems.",
      headline: `${cv.itemName} has a ${cv.variancePct > 0 ? "+" : ""}${cv.variancePct}% cycle-count variance`,
      basedOn: `Counted ${cv.countedQty} ${cv.unit} vs system ${cv.systemQty} ${cv.unit} in recent cycle counts`,
      steps: [
        `Compared counted vs system quantities in CycleCountItems for ${cv.itemName}.`,
        `Detected ${cv.variancePct}% variance, exceeding the ${RULES.cycleVariancePct}% threshold.`,
      ],
      numbers: { varianceAbs: Math.abs(cv.variancePct) },
      records: cv.cycleCountIds.slice(0, MAX_RECORDS).map((id) => ({ type: "cycle_count", id })),
      action: { label: "Open Cycle Counts", href: "/cycle-counts" },
      nextStep: "Recount the bin and audit recent production issuances or receiving entries for this item.",
    });
  }

  const rank: Record<Priority, number> = { high: 0, watch: 1, info: 2 };
  return out.sort((a, b) => rank[a.priority] - rank[b.priority] || a.key.localeCompare(b.key));
}

export function buildStats(facts: InsightFacts): Stats {
  const firstStock = facts.stockRisks[0];
  const expiryValue = facts.expiringLots.reduce((s, l) => s + l.valueAtRisk, 0);
  const expiredCount = facts.expiringLots.filter((l) => l.daysToExpiry <= 0).length;
  const flaggedSuppliers = facts.supplierAlerts.filter(
    (s) => s.deliveries >= RULES.supplierMinDeliveries && (s.onTimePct < RULES.supplierOnTimeFloorPct || s.openNcrs > 0),
  );
  const topBranch = facts.branchDemand[0];
  const isIncomingQa = facts.productionQc.source === "inspections";

  return {
    stockWatch: {
      value: String(facts.stockRisks.length),
      numericValue: facts.stockRisks.length,
      note: firstStock
        ? firstStock.stock <= 0
          ? `${firstStock.name} out of stock`
          : `${firstStock.name} ~${firstStock.daysLeft}d left`
        : "No items running low",
      tone: facts.stockRisks.length > 0 ? "down" : "up",
    },
    expiryRisk: {
      value: plural(facts.expiringLots.length, "lot"),
      numericValue: facts.expiringLots.length,
      note:
        facts.expiringLots.length > 0
          ? expiredCount > 0
            ? `${expiredCount} expired · ${fmtPeso(expiryValue)} at risk`
            : `${fmtPeso(expiryValue)} at risk`
          : "No lots expiring in 14d",
      tone: facts.expiringLots.length > 0 ? "warn" : "up",
    },
    supplierAlerts: {
      value: String(flaggedSuppliers.length),
      numericValue: flaggedSuppliers.length,
      note: flaggedSuppliers[0]
        ? `${flaggedSuppliers[0].name} ${flaggedSuppliers[0].onTimePct}%`
        : "All suppliers on target",
      tone: flaggedSuppliers.length > 0 ? "warn" : "up",
    },
    batchQcPass: {
      value: facts.productionQc.passRatePct !== null ? `${facts.productionQc.passRatePct}%` : "—",
      numericValue: facts.productionQc.passRatePct,
      note:
        facts.productionQc.totalBatches > 0
          ? isIncomingQa
            ? `${facts.productionQc.rejectedBatches} flagged of ${facts.productionQc.totalBatches} QA (${facts.days}d)`
            : `${facts.productionQc.rejectedBatches} rejected (${facts.days}d)`
          : "No QC inspections",
      tone:
        facts.productionQc.passRatePct === null
          ? null
          : facts.productionQc.passRatePct >= RULES.qcPassFloorPct
            ? "up"
            : "warn",
    },
    branchDemand: {
      value: topBranch ? `${topBranch.changePct >= 0 ? "+" : ""}${topBranch.changePct}%` : "0%",
      numericValue: topBranch?.changePct ?? 0,
      note: topBranch ? `${topBranch.branchName}` : "Steady across branches",
      tone: topBranch && topBranch.changePct >= RULES.branchSpikePct ? "accent" : null,
    },
  };
}

/** A dismissed insight only comes back if any tracked severity number got strictly worse. */
export function worsened(current: Record<string, number>, seen: Record<string, number>): boolean {
  return Object.entries(current).some(([k, v]) => v > (seen[k] ?? v));
}
