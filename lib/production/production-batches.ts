/* eslint-disable @typescript-eslint/no-explicit-any -- Existing DTO helpers moved out of route exports. */
import { decodeRecipeNotes } from "@/lib/resources-suppliers/recipe-stages";
import { resolveStaffName } from "@/lib/orders/dto";

export function productInitialsCode(itemName?: string | null): string {
  const cleaned = String(itemName || "").trim();
  if (!cleaned) return "PROD";
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    const initials = words
      .map((w) => w[0])
      .join("")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 6);
    if (initials) return initials;
  }
  return cleaned.replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, 6) || "PROD";
}

export function formatBatchNumber(batchNumber?: string | null, itemName?: string | null): string {
  const raw = String(batchNumber || "");
  if (!raw) return "";
  const initials = productInitialsCode(itemName);
  return raw.replace(/^BTH-FP\d+-(\d{8}-\d+)$/i, `BTH-${initials}-$1`);
}

export function mapBatch(b: any) {
  const product = b.FinishedProducts;
  const recipe = b.Recipes;
  const itemName = product?.Items?.ItemName ?? "";
  const itemCode = product?.Items?.ItemCode ?? "";

  return {
    batchId: b.BatchId,
    batchNumber: formatBatchNumber(b.BatchNumber, itemName),
    prodReqId: b.ProdReqId,
    reqNumber: b.ProductionRequests?.ReqNumber ?? "",
    productId: b.ProductId,
    productName: itemName,
    productCode: itemCode,
    variant: product?.Variant ?? "",
    sku: product?.Sku ?? "",
    recipeId: b.RecipeId,
    recipeName: recipe?.RecipeName ?? "",
    recipeCode: recipe?.RecipeCode ?? "",
    recipeStages: decodeRecipeNotes(recipe?.Notes).stages,
    yieldUom: recipe?.UnitOfMeasures?.Abbreviation ?? "",
    batchMultiplier: Number(b.BatchMultiplier),
    estimatedQuantity: Number(b.EstimatedQuantity),
    actualQuantity: Number(b.ActualQuantity),
    finalQuantity: Number(b.FinalQuantity ?? 0),
    retentionQuantity: Number(b.RetentionQuantity ?? 0),
    scrapQuantity: Number(b.ScrapQuantity),
    scrapReason: b.ScrapReason ?? "",
    productionDate: b.ProductionDate ? b.ProductionDate.toISOString() : null,
    startedAt: b.StartedAt ? b.StartedAt.toISOString() : null,
    completedDate: b.CompletedDate ? b.CompletedDate.toISOString() : null,
    packagedAt: b.PackagedAt ? b.PackagedAt.toISOString() : null,
    packagedBy: b.PackagedBy ?? "",
    expiryDate: b.ExpiryDate ? b.ExpiryDate.toISOString() : null,
    stage: b.CurrentStage || b.Stage,
    currentStage: b.CurrentStage || b.Stage,
    qualityStatus: b.QualityStatus,
    rejectionReason: b.RejectionReason ?? "",
    notes: b.Notes ?? "",
    purpose: b.Purpose,
    status: b.Status,
    pauseInfo: (() => {
      const info = parseLatestPauseInfo(b.Notes, b.Status);
      return info ? { ...info, pausedBy: resolveStaffName(info.pausedBy) || info.pausedBy } : null;
    })(),
    assignedCook: b.AssignedCook,
    fgLotId: b.FgLotId ?? null,
    fgLotCode: b.InventoryLots?.LotCode ?? "",
    totalMaterialCost: Number(b.TotalMaterialCost),
    unitCost: Number(b.UnitCost),
    yieldPercentage: Number(b.YieldPercentage),
    consumptions: (b.BatchConsumptions ?? []).map((c: any) => ({
      consumptionId: c.BatchConsumptionId,
      itemId: c.ItemId,
      itemName: c.Items?.ItemName ?? "",
      requiredQuantity: Number(c.RequiredQuantity),
      quantityUsed: Number(c.QuantityUsed),
      uomId: c.UomId,
      uomAbbr: c.UnitOfMeasures?.Abbreviation ?? "",
      lotId: c.LotId ?? null,
      lotCode: c.InventoryLots?.LotCode ?? "",
      unitCost: Number(c.UnitCost),
    })),
  };
}

export const BATCH_INCLUDE = {
  FinishedProducts: {
    include: {
      Items: true,
    },
  },
  Recipes: {
    include: {
      UnitOfMeasures: true,
    },
  },
  InventoryLots: true,
  ProductionRequests: true,
  BatchConsumptions: {
    include: {
      Items: true,
      UnitOfMeasures: true,
      InventoryLots: true,
    },
  },
};

/** Prisma include a production request needs so a batch can be created from it. */
export const BATCH_SOURCE_INCLUDE = {
  FinishedProducts: { include: { Items: true } },
  Recipes: { include: { RecipeIngredients: { include: { Items: true, Uom: true } } } },
  ProductionReqLotReservations: { include: { InventoryLots: true } },
};

export interface BatchPauseInfo {
  pausedAt: string | null;
  pausedBy: string;
  reason: string;
  notes: string;
}

export const NOT_STARTED = "Not Started";
export const IN_PRODUCTION = "In Production";
export const PAUSED = "Paused";

function sanitizeTagField(value?: string | null): string {
  return String(value ?? "")
    .replace(/[\r\n]+/g, " ")
    .replace(/[|[\]]/g, "/")
    .trim();
}

export function formatPauseTag(input: {
  pausedAt: string;
  pausedBy: string;
  reason: string;
  notes?: string;
}): string {
  const reason = sanitizeTagField(input.reason);
  const notes = sanitizeTagField(input.notes);
  return `[PAUSE:${input.pausedAt}|BY:${sanitizeTagField(input.pausedBy)}|REASON:${reason}${notes ? `|NOTES:${notes}` : ""}]`;
}

export function formatActivityTag(input: {
  timestamp: string;
  title: string;
  actor: string;
}): string {
  return `[ACTIVITY:${input.timestamp}|TITLE:${sanitizeTagField(input.title)}|ACTOR:${sanitizeTagField(input.actor)}]`;
}

export function parseLatestPauseInfo(notesStr?: string | null, status?: string | null): BatchPauseInfo | null {
  if (status !== PAUSED) return null;
  const lines = String(notesStr || "").split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const match = lines[i].match(
      /^\[PAUSE:([^|\]]+)\|BY:([^|\]]+)\|REASON:([^|\]]+)(?:\|NOTES:([^\]]*))?\]$/
    );
    if (match) {
      return {
        pausedAt: match[1].trim() || null,
        pausedBy: match[2].trim(),
        reason: match[3].trim(),
        notes: (match[4] || "").trim(),
      };
    }
  }
  return { pausedAt: null, pausedBy: "", reason: "Production paused", notes: "" };
}

export function hasLoggedStages(notesStr?: string | null): boolean {
  const lines = String(notesStr || "").split(/\r?\n/);
  return lines.some((line) =>
    /^\[STAGE:[^|\]]+\|END:[^|\]]+\|BY:[^|\]]+(?:\|NOTES:[^\]]*)?\]$/.test(line.trim())
  );
}

/**
 * Creates the production batch for a request (batch number, multiplier, consumptions).
 * `startedBy` set: the batch starts now ("In Production"). Unset: it waits as "Not Started".
 * `prodReq` must be loaded with BATCH_SOURCE_INCLUDE.
 */
export async function createBatchForRequest(
  tx: any,
  prodReq: any,
  { startedBy, notes }: { startedBy?: string; notes?: string } = {},
) {
  const productCode = productInitialsCode(
    prodReq.FinishedProducts?.Items?.ItemName || prodReq.FinishedProducts?.Items?.ItemCode
  );
  const now = new Date();
  const year = now.getFullYear();
  const dateStr = now.toISOString().slice(0, 10).replace(/-/g, ""); // YYYYMMDD
  // Unique sequence per product code + year
  const docType = `Batch_${productCode}`;
  const seq = await tx.documentSequences.upsert({
    where: { DocType_Year: { DocType: docType, Year: year } },
    update: { LastNumber: { increment: 1 } },
    create: { DocType: docType, Year: year, LastNumber: 1 },
  });
  // Format: BTH-PRODUCTCODE-YYYYMMDD-XXXX
  const batchNumber = `BTH-${productCode}-${dateStr}-${String(seq.LastNumber).padStart(4, "0")}`;
  const multiplier = Number(prodReq.Recipes.OutputQuantity) > 0
    ? Number(prodReq.Quantity) / Number(prodReq.Recipes.OutputQuantity)
    : 1;
  // Build consumptions from reservations or recipe ingredients
  const consumptionsData: any[] = [];
  if (prodReq.ProductionReqLotReservations.length > 0) {
    for (const res of prodReq.ProductionReqLotReservations) {
      consumptionsData.push({
        ItemId: res.ItemId,
        RequiredQuantity: res.ReservedQuantity,
        QuantityUsed: res.ReservedQuantity,
        UomId: res.InventoryLots?.UomId ?? null,
        LotId: res.LotId,
        UnitCost: res.InventoryLots?.UnitCost ?? 0,
      });
    }
  } else {
    for (const ing of prodReq.Recipes.RecipeIngredients) {
      consumptionsData.push({
        ItemId: ing.ItemId,
        RequiredQuantity: Number(ing.StandardQuantity) * multiplier,
        QuantityUsed: Number(ing.StandardQuantity) * multiplier,
        UomId: ing.UomId,
        UnitCost: 0,
      });
    }
  }
  return tx.productionBatches.create({
    data: {
      ProdReqId: prodReq.ProdReqId,
      RecipeId: prodReq.RecipeId,
      ProductId: prodReq.ProductId,
      BatchMultiplier: multiplier,
      EstimatedQuantity: Number(prodReq.Quantity),
      ActualQuantity: 0,
      ProductionDate: now,
      StartedAt: startedBy ? now : null,
      Stage: "Pre-Production",
      CurrentStage: "Pre-Production",
      QualityStatus: "Pending",
      RejectionReason: "",
      ImageUrl: "",
      Notes: notes || prodReq.Reason || "",
      Purpose: "Production Request Fulfillment",
      AssignedCook: startedBy ?? "",
      Status: startedBy ? "In Production" : NOT_STARTED,
      BatchNumber: batchNumber,
      ScrapQuantity: 0,
      BatchConsumptions: {
        create: consumptionsData,
      },
    },
    include: BATCH_INCLUDE,
  });
}
