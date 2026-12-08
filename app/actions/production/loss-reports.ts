"use server";

import { prisma } from "@/lib/prisma";
import { requireAnyModule } from "@/lib/portal/staff";
import { PRODUCTION_MODULES } from "@/lib/production/modules";
import { resourceResult } from "@/lib/resources/result";
import { read } from "@/lib/production/mutate";
import { BATCH_INCLUDE, formatBatchNumber } from "@/lib/production/production-batches";
import type { LossReport, ProductionLossSourceType } from "@/components/production/types";

interface ParsedQaNotes {
  acceptedReason?: string;
  rejectedReason?: string;
  remarks?: string;
  lossReportNumber?: string | null;
}

function parseQaNotes(raw?: string | null): ParsedQaNotes {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") return parsed as ParsedQaNotes;
  } catch {
    return { remarks: raw };
  }
  return {};
}

function stripFgPrefix(lotCode?: string | null): string {
  return String(lotCode || "").replace(/^FG-/i, "").trim();
}

function cleanBatchNotes(notes?: string | null): string {
  if (!notes) return "";
  return notes
    .split("\n")
    .filter((line) => {
      const trimmed = line.trim();
      return trimmed && !trimmed.startsWith("[STAGE:") && !trimmed.startsWith("[ACTIVITY:");
    })
    .join("\n")
    .trim();
}

/**
 * Lists all production-side loss reports:
 *  - Full-batch Kitchen / Production rejections (LR-PRD-*)
 *  - Packaging yield shortfalls where packed < proposed (LR-PKG-*)
 *  - QA full and partial rejections (LR-QA-*)
 *  - Legacy rejected batches without a LossReports row (fallback)
 *
 * Strictly scoped to Production Operations; does not modify or include GRN/Inbound loss reports.
 */
export async function listProductionLossReports() {
  await requireAnyModule(PRODUCTION_MODULES);
  return read(async () => {
    const [dbReports, batches, inspections] = await Promise.all([
      prisma.lossReports.findMany({
        where: {
          OR: [
            { LossReportNumber: { startsWith: "LR-PRD-" } },
            { LossReportNumber: { startsWith: "LR-PKG-" } },
            { LossReportNumber: { startsWith: "LR-QA-" } },
          ],
        },
        include: {
          Items: { include: { Uom: true } },
          UnitOfMeasures: true,
          InventoryLots: true,
        },
        orderBy: { CreatedAt: "desc" },
      }),
      prisma.productionBatches.findMany({
        include: BATCH_INCLUDE,
        orderBy: { BatchId: "desc" },
      }),
      prisma.qualityInspections.findMany({
        where: { ReferenceType: "ProductionBatch" },
        orderBy: { InspectionId: "desc" },
      }),
    ]);

    const batchById = new Map<number, (typeof batches)[number]>();
    const batchByRawNumber = new Map<string, (typeof batches)[number]>();
    const batchByFgLotId = new Map<number, (typeof batches)[number]>();
    for (const b of batches) {
      batchById.set(b.BatchId, b);
      if (b.BatchNumber) batchByRawNumber.set(b.BatchNumber, b);
      if (b.FgLotId) batchByFgLotId.set(b.FgLotId, b);
    }

    const inspectionByBatchId = new Map<number, (typeof inspections)[number]>();
    const inspectionByLossNo = new Map<string, (typeof inspections)[number]>();
    for (const insp of inspections) {
      if (!inspectionByBatchId.has(insp.ReferenceId)) {
        inspectionByBatchId.set(insp.ReferenceId, insp);
      }
      const parsed = parseQaNotes(insp.OverallNotes);
      if (parsed.lossReportNumber && !inspectionByLossNo.has(parsed.lossReportNumber)) {
        inspectionByLossNo.set(parsed.lossReportNumber, insp);
      }
    }

    const matchedRejectedBatchIds = new Set<number>();

    const rows: LossReport[] = dbReports.map((lr) => {
      const inspByLoss = inspectionByLossNo.get(lr.LossReportNumber);

      // Resolve linked ProductionBatch via inspection, FG lot, or batch number in notes/reason
      let batch: (typeof batches)[number] | undefined;
      if (inspByLoss) {
        batch = batchById.get(inspByLoss.ReferenceId);
      }
      if (!batch && lr.LotId) {
        batch = batchByFgLotId.get(lr.LotId);
      }
      if (!batch && lr.InventoryLots?.ProductionOrderId) {
        batch = batchById.get(lr.InventoryLots.ProductionOrderId);
      }
      if (!batch) {
        const haystack = `${lr.Reason || ""} ${lr.Notes || ""}`;
        for (const [rawNo, candidate] of batchByRawNumber.entries()) {
          if (haystack.includes(rawNo)) {
            batch = candidate;
            break;
          }
        }
      }
      if (!batch) {
        batch = batches.find((b) => (b.Notes || "").includes(lr.LossReportNumber));
      }

      if (batch) {
        matchedRejectedBatchIds.add(batch.BatchId);
      }

      const inspection = inspByLoss ?? (batch ? inspectionByBatchId.get(batch.BatchId) : undefined);
      const parsedQa = parseQaNotes(inspection?.OverallNotes);

      const isPkg = lr.LossReportNumber.startsWith("LR-PKG-");
      const isQa = lr.LossReportNumber.startsWith("LR-QA-");
      const acceptedQty = isQa && inspection ? Number(inspection.TotalAcceptedQuantity ?? 0) : null;

      let sourceType: ProductionLossSourceType = "Kitchen Rejection";
      let failureStage = "Production / Kitchen";
      if (isPkg) {
        sourceType = "Packaging Shortfall";
        failureStage = "Packaging";
      } else if (isQa) {
        const isPartial =
          inspection?.Status === "Partial Pass" ||
          (acceptedQty !== null && acceptedQty > 0);
        sourceType = isPartial ? "Partial QA Rejection" : "QA Rejection";
        failureStage = "Quality Assurance";
      } else if (batch?.Stage && batch.Stage !== "Pre-Production") {
        failureStage = batch.Stage;
      }

      const itemName = batch?.FinishedProducts?.Items?.ItemName || lr.Items?.ItemName || "Unknown Product";
      const variant = batch?.FinishedProducts?.Variant || "Standard";
      const yieldUom =
        batch?.Recipes?.UnitOfMeasures?.Abbreviation ||
        lr.UnitOfMeasures?.Abbreviation ||
        lr.Items?.Uom?.Abbreviation ||
        "PCS";
      const targetYield = Number(
        batch?.ProductionRequests?.Quantity ?? batch?.EstimatedQuantity ?? lr.LostQuantity ?? 0
      );
      const hasPacked = batch && (batch.PackagedAt !== null || Number(batch.FinalQuantity ?? 0) > 0);
      const actualPacked = hasPacked
        ? Number(batch?.FinalQuantity ?? batch?.ActualQuantity ?? 0)
        : null;
      const fgLotCode = stripFgPrefix(batch?.InventoryLots?.LotCode || lr.InventoryLots?.LotCode);
      const formattedBatchNo = batch
        ? formatBatchNumber(batch.BatchNumber, itemName)
        : "";

      const recordedBy = isQa
        ? inspection?.InspectorName || lr.DiscoveredBy || lr.CreatedBy || "Quality Assurance"
        : isPkg
          ? lr.DiscoveredBy || batch?.PackagedBy || lr.CreatedBy || ""
          : lr.DiscoveredBy || batch?.AssignedCook || lr.CreatedBy || "";

      const loggedAt = lr.CreatedAt.toISOString();
      const reason = isQa && parsedQa.rejectedReason
        ? parsedQa.rejectedReason
        : lr.Reason || batch?.RejectionReason || "Production Loss";

      const detailNotes = isQa
        ? parsedQa.remarks || lr.Notes || ""
        : lr.Notes || cleanBatchNotes(batch?.Notes);

      return {
        lossReportId: lr.LossReportId,
        lossId: lr.LossReportNumber,
        batchId: batch?.BatchId ?? 0,
        batchNumber: formattedBatchNo,
        reqNumber: batch?.ProductionRequests?.ReqNumber ?? "",
        fgLotCode,
        productName: itemName,
        variant,
        recipeName: batch?.Recipes?.RecipeName ?? "",
        yieldUom,
        sourceType,
        batchStatus: batch?.Status ?? "",
        targetYield,
        actualPacked,
        acceptedQty,
        lostQuantity: Number(lr.LostQuantity),
        failureStage,
        date: loggedAt,
        loggedAt,
        productionDate: batch?.ProductionDate ? batch.ProductionDate.toISOString() : null,
        packagedAt: batch?.PackagedAt ? batch.PackagedAt.toISOString() : null,
        inspectedAt: isQa
          ? (inspection?.CompletedAt || inspection?.InspectionDate)?.toISOString() ?? null
          : null,
        pqaNumber: isQa ? inspection?.InspectionNumber ?? null : null,
        qaStatus: isQa ? inspection?.Status ?? null : null,
        rejectionReason: reason,
        inspector: recordedBy,
        notes: detailNotes,
        items: (batch?.BatchConsumptions ?? []).map((c) => ({
          itemName: c.Items?.ItemName ?? "",
          lotNumber: c.InventoryLots?.LotCode ?? "",
          requiredQuantity: Number(c.RequiredQuantity ?? 0),
          quantity: Number(c.QuantityUsed ?? 0),
          uom: c.UnitOfMeasures?.Abbreviation ?? "",
        })),
      };
    });

    // Fallback: include any legacy rejected batches that do not have a LossReports row
    for (const b of batches) {
      const isRejected =
        b.Status?.toLowerCase() === "rejected" ||
        b.QualityStatus?.toLowerCase() === "rejected";
      if (!isRejected || matchedRejectedBatchIds.has(b.BatchId)) continue;

      const itemName = b.FinishedProducts?.Items?.ItemName ?? "";
      const formattedBatchNo = formatBatchNumber(b.BatchNumber, itemName);
      const loggedAt = (b.CompletedDate || b.ProductionDate).toISOString();
      const targetYield = Number(b.ProductionRequests?.Quantity ?? b.EstimatedQuantity ?? 0);
      const yieldUom = b.Recipes?.UnitOfMeasures?.Abbreviation || "PCS";
      const isQaRejected = b.QualityStatus?.toLowerCase() === "rejected";

      rows.push({
        lossId: `LOSS-${formattedBatchNo}`,
        batchId: b.BatchId,
        batchNumber: formattedBatchNo,
        reqNumber: b.ProductionRequests?.ReqNumber ?? "",
        fgLotCode: stripFgPrefix(b.InventoryLots?.LotCode),
        productName: itemName,
        variant: b.FinishedProducts?.Variant || "Standard",
        recipeName: b.Recipes?.RecipeName ?? "",
        yieldUom,
        sourceType: isQaRejected ? "QA Rejection" : "Kitchen Rejection",
        batchStatus: b.Status,
        targetYield,
        actualPacked: b.PackagedAt ? Number(b.FinalQuantity ?? b.ActualQuantity ?? 0) : null,
        acceptedQty: isQaRejected ? 0 : null,
        lostQuantity: targetYield,
        failureStage: isQaRejected ? "Quality Assurance" : b.Stage || "Production / Kitchen",
        date: loggedAt,
        loggedAt,
        productionDate: b.ProductionDate ? b.ProductionDate.toISOString() : null,
        packagedAt: b.PackagedAt ? b.PackagedAt.toISOString() : null,
        inspectedAt: null,
        pqaNumber: null,
        qaStatus: b.QualityStatus || null,
        rejectionReason: b.RejectionReason || "Batch Rejection",
        inspector: b.AssignedCook || "",
        notes: cleanBatchNotes(b.Notes),
        items: (b.BatchConsumptions ?? []).map((c) => ({
          itemName: c.Items?.ItemName ?? "",
          lotNumber: c.InventoryLots?.LotCode ?? "",
          requiredQuantity: Number(c.RequiredQuantity ?? 0),
          quantity: Number(c.QuantityUsed ?? 0),
          uom: c.UnitOfMeasures?.Abbreviation ?? "",
        })),
      });
    }

    rows.sort((a, b) => new Date(b.loggedAt || b.date).getTime() - new Date(a.loggedAt || a.date).getTime());

    return resourceResult({ success: true, data: rows });
  });
}
