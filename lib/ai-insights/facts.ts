import { prisma } from "@/lib/prisma";
import { RULES } from "./rules";
import type {
  BranchDemandFact,
  CycleCountVarianceFact,
  EvidenceRecord,
  EvidenceRef,
  ExpiryLotFact,
  InsightFacts,
  PeriodDays,
  ProductionQcFact,
  StockRiskFact,
  SupplierAlertFact,
  WriteOffFact,
} from "./types";

const DAY_MS = 86_400_000;
/** Statuses that represent closed or non-open purchase orders (aligned with Dashboard). */
const CLOSED_PO_STATUSES = ["Draft", "Cancelled", "Completed", "Closed", "Rejected"];
const USAGE_WINDOW_DAYS = 90;
const num = (v: unknown) => Number(v ?? 0);
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Asia/Manila YYYY-MM-DD day key for daily runs and per-Admin advisor quota. */
export function manilaDayKey(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/**
 * Loads pre-computed IMS aggregates for the deterministic rules engine.
 * Never loads staff emails, phones, or customer PII.
 */
export async function loadFacts(days: PeriodDays, now: Date = new Date()): Promise<InsightFacts> {
  const periodStart = new Date(now.getTime() - days * DAY_MS);
  const priorStart = new Date(now.getTime() - days * 2 * DAY_MS);
  const usageStart = new Date(now.getTime() - USAGE_WINDOW_DAYS * DAY_MS);
  const expiryCutoff = new Date(now.getTime() + RULES.expiryWatchDays * DAY_MS);

  const [
    items,
    usageRows,
    earliestUsage,
    openPos,
    preferredLinks,
    suppliers,
    expiringLotsRaw,
    writeOffsRaw,
    posInWindow,
    grnsInWindow,
    openNcrs,
    batchesRaw,
    inspectionsRaw,
    branchReqsRaw,
    transferReqsRaw,
    cycleItemsRaw,
  ] = await Promise.all([
    prisma.items.findMany({
      where: { IsActive: true },
      select: {
        ItemId: true,
        ItemName: true,
        MinStockLevel: true,
        Uom: { select: { Abbreviation: true } },
        Inventories: { select: { CurrentStock: true } },
      },
    }),
    prisma.stockLedgers.groupBy({
      by: ["ItemId"],
      where: { MovementType: "PRODUCTION_ISSUE", PostedAt: { gte: usageStart, lte: now } },
      _sum: { Quantity: true },
    }),
    prisma.stockLedgers.aggregate({
      where: { MovementType: "PRODUCTION_ISSUE", PostedAt: { lte: now } },
      _min: { PostedAt: true },
    }),
    prisma.purchaseOrders.findMany({
      where: { Status: { notIn: CLOSED_PO_STATUSES } },
      select: {
        PoId: true,
        PoNumber: true,
        ExpectedArrivalDate: true,
        PurchaseOrderItems: {
          select: { ItemId: true, PoItemQuantity: true, ReceivedQuantity: true },
        },
      },
    }),
    prisma.supplierItems.findMany({
      where: { IsActive: true },
      select: { ItemId: true, SupplierId: true, IsPreferred: true },
    }),
    prisma.suppliers.findMany({
      select: { SupplierId: true, CompanyName: true },
    }),
    prisma.inventoryLots.findMany({
      where: {
        QuantityRemaining: { gt: 0 },
        ExpiryDate: { not: null, lte: expiryCutoff },
        Status: { notIn: ["Disposed", "WrittenOff", "Depleted", "Recalled", "Returned", "Rejected"] },
      },
      select: {
        LotId: true,
        LotCode: true,
        ItemId: true,
        ExpiryDate: true,
        QuantityRemaining: true,
        UnitCost: true,
        Items: { select: { ItemName: true, Uom: { select: { Abbreviation: true } } } },
      },
      orderBy: { ExpiryDate: "asc" },
      take: 60,
    }),
    prisma.stockWriteOffs.findMany({
      where: {
        RequestedAt: { gte: priorStart, lte: now },
        Status: { notIn: ["Cancelled", "Rejected"] },
      },
      select: { WriteOffId: true, RequestedAt: true, TotalValue: true },
      orderBy: { RequestedAt: "desc" },
    }),
    prisma.purchaseOrders.findMany({
      where: {
        Status: { notIn: ["Draft", "Cancelled"] },
        OrderDate: { gte: priorStart, lte: now },
      },
      select: { PoId: true, SupplierId: true, OrderDate: true, ExpectedArrivalDate: true },
    }),
    prisma.goodsReceipts.findMany({
      where: {
        Status: { not: "Cancelled" },
        ReceivedDate: { gte: priorStart, lte: now },
      },
      select: { PoId: true, SupplierId: true, ReceivedDate: true, Status: true },
    }),
    prisma.nonConformanceReports.groupBy({
      by: ["SupplierId"],
      where: { Status: { notIn: ["Closed", "Resolved", "Cancelled"] } },
      _count: { _all: true },
    }),
    prisma.productionBatches.findMany({
      where: { ProductionDate: { gte: priorStart, lte: now } },
      select: { BatchId: true, ProductionDate: true, QualityStatus: true, Status: true },
      orderBy: { ProductionDate: "desc" },
    }),
    prisma.qualityInspections.findMany({
      where: {
        InspectionDate: { gte: priorStart, lte: now },
        Status: { notIn: ["Pending", "Cancelled"] },
      },
      select: {
        InspectionId: true,
        InspectionDate: true,
        Status: true,
        TotalAcceptedQuantity: true,
        TotalRejectedQuantity: true,
      },
      orderBy: { InspectionDate: "desc" },
    }),
    prisma.branchRequests.findMany({
      where: {
        RequestDate: { gte: priorStart, lte: now },
        Status: { not: "Cancelled" },
      },
      select: {
        BranchRequestId: true,
        BranchId: true,
        BranchName: true,
        RequestDate: true,
        Locations: { select: { LocationName: true } },
        BranchRequestItems: { select: { ProductName: true, RequestedQuantity: true } },
      },
      orderBy: { RequestDate: "desc" },
    }),
    prisma.stockTransferRequests.findMany({
      where: {
        BranchRequestId: null,
        RequestDate: { gte: priorStart, lte: now },
        Status: { notIn: ["Cancelled", "Rejected"] },
      },
      select: {
        RequestId: true,
        ToLocationId: true,
        RequestDate: true,
        Locations: { select: { LocationName: true } },
        StockTransferRequestItems: {
          select: {
            RequestedQuantity: true,
            FinishedProducts: { select: { Items: { select: { ItemName: true } } } },
          },
        },
      },
      orderBy: { RequestDate: "desc" },
    }),
    prisma.cycleCountItems.findMany({
      where: {
        CycleCounts: { CountDate: { gte: periodStart, lte: now } },
      },
      select: {
        CycleCountId: true,
        ItemId: true,
        SystemQuantity: true,
        CountedQuantity: true,
        Items: { select: { ItemName: true, Uom: { select: { Abbreviation: true } } } },
      },
    }),
  ]);

  const supplierNameMap = new Map(suppliers.map((s) => [s.SupplierId, s.CompanyName]));
  const preferredByItem = new Map<number, string>();
  for (const link of [...preferredLinks].sort((a, b) => Number(a.IsPreferred) - Number(b.IsPreferred))) {
    const name = supplierNameMap.get(link.SupplierId);
    if (name) preferredByItem.set(link.ItemId, name);
  }

  const historyDays = earliestUsage?._min.PostedAt
    ? Math.max(7, Math.min(USAGE_WINDOW_DAYS, Math.ceil((now.getTime() - earliestUsage._min.PostedAt.getTime()) / DAY_MS)))
    : USAGE_WINDOW_DAYS;

  const usedPerDayByItem = new Map<number, number>();
  for (const u of usageRows) {
    const totalUsed = Math.abs(num(u._sum.Quantity));
    if (totalUsed > 0) usedPerDayByItem.set(u.ItemId, round1(totalUsed / historyDays));
  }

  // Open PO coverage by item
  const openPoByItem = new Map<number, { qty: number; nextPoNumber: string | null; nextPoDays: number | null }>();
  for (const po of openPos) {
    const daysAway = Math.max(0, Math.ceil((po.ExpectedArrivalDate.getTime() - now.getTime()) / DAY_MS));
    for (const line of po.PurchaseOrderItems) {
      const rem = Math.max(0, num(line.PoItemQuantity) - num(line.ReceivedQuantity));
      if (rem <= 0) continue;
      const cur = openPoByItem.get(line.ItemId) ?? { qty: 0, nextPoNumber: null, nextPoDays: null };
      cur.qty += rem;
      if (cur.nextPoDays === null || daysAway < cur.nextPoDays) {
        cur.nextPoDays = daysAway;
        cur.nextPoNumber = po.PoNumber || `PO-${po.PoId}`;
      }
      openPoByItem.set(line.ItemId, cur);
    }
  }

  // 1. Stock risks
  const stockRisks: StockRiskFact[] = [];
  for (const item of items) {
    const stock = round1(item.Inventories.reduce((s, r) => s + num(r.CurrentStock), 0));
    const minStock = round1(num(item.MinStockLevel));
    const usedPerDay = usedPerDayByItem.get(item.ItemId) ?? 0;
    const poInfo = openPoByItem.get(item.ItemId);

    let daysLeft: number | null = null;
    if (stock <= 0) {
      daysLeft = 0;
    } else if (usedPerDay > 0) {
      daysLeft = Math.floor(stock / usedPerDay);
    } else if (minStock > 0 && stock <= minStock) {
      daysLeft = Math.max(1, Math.round((stock / minStock) * RULES.stockoutWatchDays));
    }

    if (daysLeft !== null && daysLeft <= RULES.stockoutWatchDays) {
      // Skip if an open PO arrives before stock runs out and covers min stock
      const coveredInTime =
        poInfo &&
        poInfo.nextPoDays !== null &&
        poInfo.nextPoDays < daysLeft &&
        stock + poInfo.qty > minStock;
      if (!coveredInTime) {
        stockRisks.push({
          itemId: item.ItemId,
          name: item.ItemName,
          unit: item.Uom?.Abbreviation ?? "unit",
          stock,
          minStock,
          usedPerDay,
          daysLeft,
          openPoQty: round1(poInfo?.qty ?? 0),
          nextPoNumber: poInfo?.nextPoNumber ?? null,
          nextPoDays: poInfo?.nextPoDays ?? null,
          preferredSupplier: preferredByItem.get(item.ItemId) ?? null,
          sampleDays: historyDays,
        });
      }
    }
  }
  stockRisks.sort((a, b) => a.daysLeft - b.daysLeft || a.stock - b.stock);

  // 2. Expiring lots (FEFO)
  const expiringLots: ExpiryLotFact[] = expiringLotsRaw
    .filter((l) => l.ExpiryDate !== null)
    .map((l) => {
      const qtyRemaining = round1(num(l.QuantityRemaining));
      const unitCost = num(l.UnitCost);
      const daysToExpiry = Math.ceil(((l.ExpiryDate as Date).getTime() - now.getTime()) / DAY_MS);
      const usedPerDay = usedPerDayByItem.get(l.ItemId) ?? 0;
      const projectedUsed = Math.max(0, daysToExpiry) * usedPerDay;
      const projectedUnused = round1(Math.max(0, qtyRemaining - projectedUsed));
      return {
        lotId: l.LotId,
        lotCode: l.LotCode,
        itemId: l.ItemId,
        itemName: l.Items.ItemName,
        unit: l.Items.Uom?.Abbreviation ?? "unit",
        qtyRemaining,
        unitCost,
        valueAtRisk: Math.round(qtyRemaining * unitCost),
        daysToExpiry,
        usedPerDay,
        projectedUnused,
      };
    });

  // 3. Write-offs
  const curWos = writeOffsRaw.filter((w) => w.RequestedAt >= periodStart);
  const prevWos = writeOffsRaw.filter((w) => w.RequestedAt < periodStart);
  const writeOffs: WriteOffFact = {
    currentCount: curWos.length,
    currentValue: Math.round(curWos.reduce((s, w) => s + num(w.TotalValue), 0)),
    previousCount: prevWos.length,
    previousValue: Math.round(prevWos.reduce((s, w) => s + num(w.TotalValue), 0)),
    writeOffIds: curWos.map((w) => w.WriteOffId),
  };

  // 4. Supplier alerts
  const firstGrnByPo = new Map<number, { receivedDate: Date; rejected: boolean }>();
  for (const r of grnsInWindow) {
    const existing = firstGrnByPo.get(r.PoId);
    const rejected = r.Status.toLowerCase() === "rejected";
    if (!existing || r.ReceivedDate < existing.receivedDate) {
      firstGrnByPo.set(r.PoId, { receivedDate: r.ReceivedDate, rejected });
    } else if (rejected) {
      existing.rejected = true;
    }
  }
  const ncrBySupplier = new Map(openNcrs.map((n) => [n.SupplierId, n._count._all]));

  type SupAgg = { curTotal: number; curLate: number; prevTotal: number; prevLate: number; poIds: number[] };
  const supMap = new Map<number, SupAgg>();
  for (const po of posInWindow) {
    const grn = firstGrnByPo.get(po.PoId);
    if (!grn) continue;
    const isLateOrRejected = grn.rejected || grn.receivedDate > po.ExpectedArrivalDate;
    const entry = supMap.get(po.SupplierId) ?? { curTotal: 0, curLate: 0, prevTotal: 0, prevLate: 0, poIds: [] };
    if (po.OrderDate >= periodStart) {
      entry.curTotal += 1;
      if (isLateOrRejected) {
        entry.curLate += 1;
        entry.poIds.push(po.PoId);
      }
    } else {
      entry.prevTotal += 1;
      if (isLateOrRejected) entry.prevLate += 1;
    }
    supMap.set(po.SupplierId, entry);
  }

  const supplierAlerts: SupplierAlertFact[] = [...supMap.entries()]
    .filter(([, v]) => v.curTotal > 0)
    .map(([supplierId, v]) => ({
      supplierId,
      name: supplierNameMap.get(supplierId) ?? `Supplier #${supplierId}`,
      deliveries: v.curTotal,
      lateOrRejected: v.curLate,
      onTimePct: Math.round(((v.curTotal - v.curLate) / v.curTotal) * 100),
      previousOnTimePct: v.prevTotal > 0 ? Math.round(((v.prevTotal - v.prevLate) / v.prevTotal) * 100) : null,
      openNcrs: ncrBySupplier.get(supplierId) ?? 0,
      poIds: v.poIds,
    }))
    .sort((a, b) => a.onTimePct - b.onTimePct || b.openNcrs - a.openNcrs);

  // 5. Production & Incoming Quality Control
  const curBatches = batchesRaw.filter((b) => b.ProductionDate >= periodStart);
  const prevBatches = batchesRaw.filter((b) => b.ProductionDate < periodStart);
  const isPassed = (s: string) => /pass|approved/i.test(s);
  const isRejected = (s: string) => /reject|fail/i.test(s);
  const curInspected = curBatches.filter((b) => isPassed(b.QualityStatus) || isRejected(b.QualityStatus));
  const prevInspected = prevBatches.filter((b) => isPassed(b.QualityStatus) || isRejected(b.QualityStatus));

  let productionQc: ProductionQcFact;
  if (curInspected.length > 0) {
    const curPassed = curInspected.filter((b) => isPassed(b.QualityStatus)).length;
    const curRejectedList = curInspected.filter((b) => isRejected(b.QualityStatus));
    const prevPassed = prevInspected.filter((b) => isPassed(b.QualityStatus)).length;
    productionQc = {
      totalBatches: curInspected.length,
      passedBatches: curPassed,
      rejectedBatches: curRejectedList.length,
      passRatePct: Math.round((curPassed / curInspected.length) * 100),
      previousPassRatePct: prevInspected.length > 0 ? Math.round((prevPassed / prevInspected.length) * 100) : null,
      rejectedBatchIds: curRejectedList.map((b) => b.BatchId),
      source: "batches",
    };
  } else {
    // Fall back to completed incoming QA inspections when no production batches were inspected in window
    const curQa = inspectionsRaw.filter((q) => q.InspectionDate >= periodStart);
    const prevQa = inspectionsRaw.filter((q) => q.InspectionDate < periodStart);
    const isQaFlagged = (q: (typeof inspectionsRaw)[number]) =>
      num(q.TotalRejectedQuantity) > 0 || /reject|fail|partial/i.test(q.Status);
    const curFlagged = curQa.filter(isQaFlagged);
    const curPassed = curQa.length - curFlagged.length;
    const prevPassed = prevQa.length - prevQa.filter(isQaFlagged).length;
    productionQc = {
      totalBatches: curQa.length,
      passedBatches: curPassed,
      rejectedBatches: curFlagged.length,
      passRatePct: curQa.length > 0 ? Math.round((curPassed / curQa.length) * 100) : null,
      previousPassRatePct: prevQa.length > 0 ? Math.round((prevPassed / prevQa.length) * 100) : null,
      rejectedBatchIds: curFlagged.map((q) => q.InspectionId),
      source: "inspections",
    };
  }

  // 6. Branch & Stock Transfer Demand
  type BrAgg = {
    name: string;
    cur: number;
    prev: number;
    reqIds: number[];
    transferReqIds: number[];
    products: Map<string, number>;
  };
  const brMap = new Map<number, BrAgg>();
  for (const r of branchReqsRaw) {
    const name = r.BranchName || r.Locations?.LocationName || `Branch #${r.BranchId}`;
    const entry: BrAgg = brMap.get(r.BranchId) ?? {
      name,
      cur: 0,
      prev: 0,
      reqIds: [],
      transferReqIds: [],
      products: new Map(),
    };
    if (r.RequestDate >= periodStart) {
      entry.cur += 1;
      entry.reqIds.push(r.BranchRequestId);
      for (const li of r.BranchRequestItems) {
        if (li.ProductName) {
          entry.products.set(li.ProductName, (entry.products.get(li.ProductName) ?? 0) + num(li.RequestedQuantity));
        }
      }
    } else {
      entry.prev += 1;
    }
    brMap.set(r.BranchId, entry);
  }
  for (const tr of transferReqsRaw) {
    const name = tr.Locations?.LocationName || `Location #${tr.ToLocationId}`;
    const entry: BrAgg = brMap.get(tr.ToLocationId) ?? {
      name,
      cur: 0,
      prev: 0,
      reqIds: [],
      transferReqIds: [],
      products: new Map(),
    };
    if (tr.RequestDate >= periodStart) {
      entry.cur += 1;
      entry.transferReqIds.push(tr.RequestId);
      for (const li of tr.StockTransferRequestItems) {
        const itemName = li.FinishedProducts?.Items?.ItemName;
        if (itemName) {
          entry.products.set(itemName, (entry.products.get(itemName) ?? 0) + num(li.RequestedQuantity));
        }
      }
    } else {
      entry.prev += 1;
    }
    brMap.set(tr.ToLocationId, entry);
  }
  const branchDemand: BranchDemandFact[] = [...brMap.entries()]
    .filter(([, v]) => v.cur > 0)
    .map(([branchId, v]) => {
      const changePct = v.prev > 0 ? Math.round(((v.cur - v.prev) / v.prev) * 100) : v.cur > 0 ? 100 : 0;
      const topProd = [...v.products.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
      return {
        branchId,
        branchName: v.name,
        currentRequests: v.cur,
        previousRequests: v.prev,
        changePct,
        topProduct: topProd,
        requestIds: v.reqIds,
        transferRequestIds: v.transferReqIds,
      };
    })
    .sort((a, b) => b.changePct - a.changePct || b.currentRequests - a.currentRequests);

  // 7. Cycle-count variances
  const cvByItem = new Map<number, { name: string; unit: string; sys: number; cnt: number; ids: Set<number> }>();
  for (const ci of cycleItemsRaw) {
    const cur = cvByItem.get(ci.ItemId) ?? {
      name: ci.Items.ItemName,
      unit: ci.Items.Uom?.Abbreviation ?? "unit",
      sys: 0,
      cnt: 0,
      ids: new Set<number>(),
    };
    cur.sys += num(ci.SystemQuantity);
    cur.cnt += num(ci.CountedQuantity);
    cur.ids.add(ci.CycleCountId);
    cvByItem.set(ci.ItemId, cur);
  }
  const cycleCountVariances: CycleCountVarianceFact[] = [...cvByItem.entries()]
    .filter(([, v]) => v.sys > 0)
    .map(([itemId, v]) => ({
      itemId,
      itemName: v.name,
      unit: v.unit,
      systemQty: round1(v.sys),
      countedQty: round1(v.cnt),
      variancePct: Math.round(((v.cnt - v.sys) / v.sys) * 100),
      cycleCountIds: [...v.ids],
    }))
    .sort((a, b) => Math.abs(b.variancePct) - Math.abs(a.variancePct));

  const totalActivityCount =
    stockRisks.length +
    expiringLots.length +
    writeOffs.currentCount +
    posInWindow.length +
    batchesRaw.length +
    inspectionsRaw.length +
    branchReqsRaw.length +
    transferReqsRaw.length +
    cycleItemsRaw.length;

  return {
    days,
    generatedAt: now.toISOString(),
    activeItems: items.length,
    totalActivityCount,
    stockRisks,
    expiringLots,
    writeOffs,
    supplierAlerts,
    productionQc,
    branchDemand,
    cycleCountVariances,
  };
}

/**
 * Resolves live IMS records for the Evidence drawer.
 * Only shown to the authenticated Admin in the browser; never sent to any LLM.
 */
export async function loadEvidenceRecords(refs: EvidenceRef[]): Promise<EvidenceRecord[]> {
  const ids = (type: EvidenceRef["type"]) => refs.filter((r) => r.type === type).map((r) => r.id);
  const [items, lots, pos, batches, inspections, reqs, transferReqs, wos, counts] = await Promise.all([
    ids("item").length
      ? prisma.items.findMany({
          where: { ItemId: { in: ids("item") } },
          select: {
            ItemId: true,
            ItemName: true,
            MinStockLevel: true,
            Uom: { select: { Abbreviation: true } },
            Inventories: { select: { CurrentStock: true } },
          },
        })
      : [],
    ids("lot").length
      ? prisma.inventoryLots.findMany({
          where: { LotId: { in: ids("lot") } },
          select: {
            LotId: true,
            LotCode: true,
            ExpiryDate: true,
            QuantityRemaining: true,
            Status: true,
            Items: { select: { ItemName: true, Uom: { select: { Abbreviation: true } } } },
          },
        })
      : [],
    ids("po").length
      ? prisma.purchaseOrders.findMany({
          where: { PoId: { in: ids("po") } },
          select: {
            PoId: true,
            PoNumber: true,
            Status: true,
            ExpectedArrivalDate: true,
            Suppliers: { select: { CompanyName: true } },
          },
        })
      : [],
    ids("batch").length
      ? prisma.productionBatches.findMany({
          where: { BatchId: { in: ids("batch") } },
          select: { BatchId: true, BatchNumber: true, QualityStatus: true, ProductionDate: true, RejectionReason: true },
        })
      : [],
    ids("inspection").length
      ? prisma.qualityInspections.findMany({
          where: { InspectionId: { in: ids("inspection") } },
          select: {
            InspectionId: true,
            InspectionNumber: true,
            ReferenceNumber: true,
            Status: true,
            InspectionDate: true,
            TotalAcceptedQuantity: true,
            TotalRejectedQuantity: true,
          },
        })
      : [],
    ids("branch_request").length
      ? prisma.branchRequests.findMany({
          where: { BranchRequestId: { in: ids("branch_request") } },
          select: { BranchRequestId: true, RequestNumber: true, BranchName: true, Status: true, RequestDate: true },
        })
      : [],
    ids("transfer_request").length
      ? prisma.stockTransferRequests.findMany({
          where: { RequestId: { in: ids("transfer_request") } },
          select: {
            RequestId: true,
            RequestNumber: true,
            Status: true,
            RequestDate: true,
            Locations: { select: { LocationName: true } },
          },
        })
      : [],
    ids("write_off").length
      ? prisma.stockWriteOffs.findMany({
          where: { WriteOffId: { in: ids("write_off") } },
          select: { WriteOffId: true, SwoNumber: true, Status: true, TotalValue: true, RequestedAt: true },
        })
      : [],
    ids("cycle_count").length
      ? prisma.cycleCounts.findMany({
          where: { CycleCountId: { in: ids("cycle_count") } },
          select: { CycleCountId: true, CountNumber: true, Status: true, CountDate: true, TotalVarianceValue: true },
        })
      : [],
  ]);

  const out: EvidenceRecord[] = [];
  for (const it of items) {
    const stock = round1(it.Inventories.reduce((s, r) => s + num(r.CurrentStock), 0));
    out.push({
      type: "item",
      id: it.ItemId,
      code: `ITEM-${it.ItemId}`,
      label: it.ItemName,
      detail: `${stock} ${it.Uom?.Abbreviation ?? ""} on hand (min ${round1(num(it.MinStockLevel))})`,
      status: stock <= num(it.MinStockLevel) ? "Low stock" : "Active",
      href: "/inventory/raw-materials",
    });
  }
  for (const l of lots) {
    const exp = l.ExpiryDate ? l.ExpiryDate.toISOString().slice(0, 10) : "No expiry";
    out.push({
      type: "lot",
      id: l.LotId,
      code: l.LotCode,
      label: l.Items.ItemName,
      detail: `${round1(num(l.QuantityRemaining))} ${l.Items.Uom?.Abbreviation ?? ""} left · expires ${exp}`,
      status: l.Status,
      href: "/inventory/raw-materials",
    });
  }
  for (const po of pos) {
    out.push({
      type: "po",
      id: po.PoId,
      code: po.PoNumber || `PO-${po.PoId}`,
      label: po.Suppliers.CompanyName,
      detail: `Expected ${po.ExpectedArrivalDate.toISOString().slice(0, 10)}`,
      status: po.Status,
      href: "/orders-procurement",
    });
  }
  for (const b of batches) {
    out.push({
      type: "batch",
      id: b.BatchId,
      code: b.BatchNumber || `BATCH-${b.BatchId}`,
      label: `Production Batch (${b.ProductionDate.toISOString().slice(0, 10)})`,
      detail: b.RejectionReason || "Inspected batch",
      status: b.QualityStatus,
      href: "/quality-control",
    });
  }
  for (const q of inspections) {
    out.push({
      type: "inspection",
      id: q.InspectionId,
      code: q.InspectionNumber,
      label: q.ReferenceNumber ? `QA Inspection (${q.ReferenceNumber})` : "QA Inspection",
      detail: `${round1(num(q.TotalAcceptedQuantity))} accepted, ${round1(num(q.TotalRejectedQuantity))} rejected`,
      status: q.Status,
      href: "/quality-control",
    });
  }
  for (const r of reqs) {
    out.push({
      type: "branch_request",
      id: r.BranchRequestId,
      code: r.RequestNumber,
      label: r.BranchName || "Branch Request",
      detail: `Requested ${r.RequestDate.toISOString().slice(0, 10)}`,
      status: r.Status,
      href: "/branch-requests",
    });
  }
  for (const tr of transferReqs) {
    out.push({
      type: "transfer_request",
      id: tr.RequestId,
      code: tr.RequestNumber,
      label: tr.Locations?.LocationName || "Stock Transfer Request",
      detail: `Requested ${tr.RequestDate.toISOString().slice(0, 10)}`,
      status: tr.Status,
      href: "/stock-transfer",
    });
  }
  for (const w of wos) {
    out.push({
      type: "write_off",
      id: w.WriteOffId,
      code: w.SwoNumber,
      label: `Stock Write-Off (${w.RequestedAt.toISOString().slice(0, 10)})`,
      detail: `Value ₱${Math.round(num(w.TotalValue)).toLocaleString("en-PH")}`,
      status: w.Status,
      href: "/inventory/write-off",
    });
  }
  for (const c of counts) {
    out.push({
      type: "cycle_count",
      id: c.CycleCountId,
      code: c.CountNumber,
      label: `Cycle Count (${c.CountDate.toISOString().slice(0, 10)})`,
      detail: `Variance ₱${Math.round(num(c.TotalVarianceValue)).toLocaleString("en-PH")}`,
      status: c.Status,
      href: "/cycle-counts",
    });
  }
  return out;
}
