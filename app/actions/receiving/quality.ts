"use server";
import { auditVersion } from "@/lib/audit";


import { prisma } from "@/lib/prisma";
import { requireModule } from "@/lib/portal/staff";
import { isQaStaff, isImsManager } from "@/lib/auth-roles";
import { resourceResult } from "@/lib/resources/result";
import { mutate, read, refuse, positiveId, validateInput } from "@/lib/receiving/mutate";
import { ensureInboundDetailColumns } from "@/lib/receiving/ensure-columns";
import { syncRequisitionLifecycleByPoId } from "@/lib/orders/requisition-lifecycle";
import type { InspectionInput } from "@/lib/receiving/inputs";

const MODULE = "Goods Receiving";

export async function listInspections(query = "") {
  await requireModule(MODULE);
  return read(async () => {
    const searchParams = new URLSearchParams(query);
    const grnId = searchParams.get("grnId");

    let whereClause = { ReferenceType: "GRN" } as import("@prisma/client").Prisma.QualityInspectionsWhereInput;
    if (grnId) {
      whereClause = {
        ReferenceType: "GRN",
        ReferenceId: positiveId(grnId)
      };
    }

    const inspections = await prisma.qualityInspections.findMany({
      where: whereClause,
      include: {
        QualityInspectionItems: {
          orderBy: { InspectionItemId: "asc" },
          include: {
            Items: {
              include: {
                Category: true,
                UnitOfMeasures_Items_StockUomIdToUnitOfMeasures: true,
                Uom: true,
              }
            },
            InventoryLots: true
          }
        }
      }
    });

    const grnIds = [...new Set(inspections.map((q) => q.ReferenceId).filter((id) => Number.isFinite(id)))];
    const grnLines = grnIds.length > 0
      ? await prisma.goodsReceiptItems.findMany({
          where: { GrnId: { in: grnIds } },
          select: { GrnId: true, ItemId: true, ExpiryDate: true },
          orderBy: { GrnItemId: "asc" },
        })
      : [];
    const grnExpiryBuckets = new Map<string, string[]>();
    for (const row of grnLines) {
      const key = `${row.GrnId}:${row.ItemId}`;
      const list = grnExpiryBuckets.get(key) || [];
      if (row.ExpiryDate) {
        list.push(row.ExpiryDate.toISOString());
      } else {
        list.push("");
      }
      grnExpiryBuckets.set(key, list);
    }

    const responseData = inspections.map((q: typeof inspections[number]) => {
      const itemOffsets = new Map<number, number>();
      return {
      inspectionId: q.InspectionId,
      inspectionNumber: q.ReferenceNumber || q.InspectionNumber,
      inspectionType: q.InspectionType,
      referenceType: q.ReferenceType,
      referenceId: q.ReferenceId,
      referenceNumber: q.ReferenceNumber,
      grnNumber: q.ReferenceNumber,
      inspectorId: q.InspectorId,
      inspectorName: q.InspectorName,
      inspectionDate: q.InspectionDate,
      status: q.Status,
      overallNotes: q.OverallNotes,
      completedAt: q.CompletedAt,
      items: q.QualityInspectionItems.map((qi: typeof q.QualityInspectionItems[number]) => {
        const offset = itemOffsets.get(qi.ItemId) ?? 0;
        itemOffsets.set(qi.ItemId, offset + 1);
        const bucket = grnExpiryBuckets.get(`${q.ReferenceId}:${qi.ItemId}`);
        const grnExpiry = bucket && bucket[offset] ? bucket[offset] : undefined;
        const resolvedExpiry = qi.InventoryLots?.ExpiryDate
          ? qi.InventoryLots.ExpiryDate.toISOString()
          : grnExpiry;
        return {
        inspectionItemId: qi.InspectionItemId,
        itemId: qi.ItemId,
        itemName: qi.Items?.ItemName,
        categoryName: qi.Items?.Category?.CategoryName || "",
        expiryDate: resolvedExpiry,
        lotId: qi.LotId,
        lotCode: qi.InventoryLots?.LotCode || "",
        deliveredQuantity: Number(qi.DeliveredQuantity),
        acceptedQuantity: Number(qi.AcceptedQuantity),
        rejectedQuantity: Number(qi.RejectedQuantity),
        concessionQuantity: Number(qi.ConcessionQuantity),
        defectReason: qi.DefectReason || "",
        notes: qi.Notes || "",
        lot: qi.InventoryLots ? {
          lotId: qi.InventoryLots.LotId,
          lotCode: qi.InventoryLots.LotCode,
          expiryDate: qi.InventoryLots.ExpiryDate
        } : null
      };
      })
    };
    });

    return resourceResult({ success: true, data: responseData });

  });
}

export async function completeInspection(idInput: string | number, body: InspectionInput) {
  const staff = await requireModule(MODULE);
  await ensureInboundDetailColumns();
  return mutate(staff, async (tx) => {
    if (!isQaStaff(staff) && !isImsManager(staff)) {
      return refuse("Only Quality Assurance or Inventory Manager staff can complete a receiving inspection.");
    }
    const id = positiveId(idInput);
    validateInput(body);

    const existingInspection = await tx.qualityInspections.findUnique({
      where: { InspectionId: id },
      include: { QualityInspectionItems: { orderBy: { InspectionItemId: "asc" } } },
    });

    if (!existingInspection || existingInspection.ReferenceType !== "GRN") {
      return refuse("QA inspection not found.");
    }

    if (existingInspection.Status === "Completed") refuse("QA inspection is already completed.");
    const items = body.items ?? [];
    if (!items.length) refuse("Include the inspection item results.");
    if (new Set(items.map(item => item.inspectionItemId)).size !== items.length) refuse("Each inspection line may appear only once.");
    for (const item of items) {
      const source = existingInspection.QualityInspectionItems.find(line => line.InspectionItemId === item.inspectionItemId);
      if (!source) refuse("An item does not belong to this inspection.");
      const total = (item.acceptedQuantity ?? 0) + (item.rejectedQuantity ?? 0) + (item.concessionQuantity ?? 0);
      if (total > Number(source.DeliveredQuantity)) refuse("Inspection quantities exceed the delivered quantity.");
    }

    const now = new Date();
    const totalReceived = items.reduce((sum, i) => {
      const src = existingInspection.QualityInspectionItems.find(l => l.InspectionItemId === i.inspectionItemId);
      return sum + Number(src?.DeliveredQuantity ?? 0);
    }, 0);
    const totalAccepted = items.reduce((sum, i) => sum + Number(i.acceptedQuantity ?? 0), 0);
    const totalRejected = items.reduce((sum, i) => sum + Number(i.rejectedQuantity ?? 0), 0);

    const updatedInspection = await (async () => {
      // 1. Update main inspection record
      const inspection = await tx.qualityInspections.update({
        where: { InspectionId: id },
        data: {
          Status: "Completed",
          CompletedAt: now,
          CompletedBy: staff.username,
          InspectorId: staff.username,
          InspectorName: staff.name,
          OverallNotes: body.overallNotes || existingInspection.OverallNotes,
          TotalReceivedQuantity: totalReceived,
          TotalAcceptedQuantity: totalAccepted,
          TotalRejectedQuantity: totalRejected,
        },
      });

      // 2. Update each item
      for (const item of items) {
        if (item.inspectionItemId) {
          await tx.qualityInspectionItems.update({
            where: { InspectionItemId: item.inspectionItemId },
            data: {
              AcceptedQuantity: item.acceptedQuantity ?? 0,
              RejectedQuantity: item.rejectedQuantity ?? 0,
              ConcessionQuantity: item.concessionQuantity ?? 0,
              DefectReason: item.defectReason || null,
              Notes: item.notes || null,
            },
          });
        }
      }

      // 3. Advance GRN status to QaCompleted (or Rejected if all units were rejected) and log Discrepancies
      const grn = await tx.goodsReceipts.findUnique({
        where: { GrnId: existingInspection.ReferenceId },
        include: {
          GoodsReceiptItems: { orderBy: { GrnItemId: "asc" } },
          Deliveries: { include: { PurchaseOrders: true } },
          PurchaseOrders: true,
        },
      });

      if (grn) {
        const nextGrnStatus = totalAccepted === 0 && totalRejected > 0 ? "Rejected" : "QaCompleted";
        await tx.goodsReceipts.update({
          where: { GrnId: grn.GrnId },
          data: { Status: nextGrnStatus },
        });

        // Update matching GRN line items so DeliveredQuantity reflects QA-accepted quantity for Stock-In
        if (grn.GoodsReceiptItems.length > 0 && existingInspection.QualityInspectionItems.length > 0) {
          const usedGrnItemIds = new Set<number>();
          for (let idx = 0; idx < existingInspection.QualityInspectionItems.length; idx++) {
            const qi = existingInspection.QualityInspectionItems[idx];
            const inputLine = items.find(b => b.inspectionItemId === qi.InspectionItemId);
            if (!inputLine) continue;
            const qiDelivered = Number(qi.DeliveredQuantity);
            const grnLine =
              grn.GoodsReceiptItems.find(
                g => !usedGrnItemIds.has(g.GrnItemId) && g.ItemId === qi.ItemId && Number(g.DeliveredQuantity) === qiDelivered
              ) ||
              grn.GoodsReceiptItems.find(
                g => !usedGrnItemIds.has(g.GrnItemId) && g.ItemId === qi.ItemId
              ) ||
              (grn.GoodsReceiptItems[idx] && !usedGrnItemIds.has(grn.GoodsReceiptItems[idx].GrnItemId)
                ? grn.GoodsReceiptItems[idx]
                : undefined);
            if (grnLine) {
              usedGrnItemIds.add(grnLine.GrnItemId);
              const accepted = Number(inputLine.acceptedQuantity ?? grnLine.DeliveredQuantity);
              await tx.goodsReceiptItems.update({
                where: { GrnItemId: grnLine.GrnItemId },
                data: {
                  DeliveredQuantity: accepted,
                  Notes: [grnLine.Notes, inputLine.notes].filter(Boolean).join(" | ") || null,
                },
              });
            }
          }
        }

        // Automatically create Open Discrepancies for any Shortages, Over-supplies, or QA Rejected quantities
        const year = now.getFullYear();
        const poNumber = grn.Deliveries?.PurchaseOrders?.PoNumber || grn.PurchaseOrders?.PoNumber || "";
        const deliveryNumber = grn.Deliveries?.DeliveryNumber || null;

        let maxExistingDscSeq: number | null = null;
        const nextDiscrepancyNumber = async () => {
          const dscSeq = await tx.documentSequences.upsert({
            where: { DocType_Year: { DocType: "Discrepancy", Year: year } },
            update: { LastNumber: { increment: 1 } },
            create: { DocType: "Discrepancy", Year: year, LastNumber: 1 },
          });
          let seqNum = Number(dscSeq.LastNumber || 1);
          if (maxExistingDscSeq === null) {
            const existingDscRows = await tx.discrepancies.findMany({
              select: { DiscrepancyNumber: true },
            });
            let maxFound = 0;
            const dscPattern = new RegExp(`^DSC-${year}-(\\d+)$`);
            for (const row of existingDscRows) {
              const match = row.DiscrepancyNumber?.match(dscPattern);
              if (match) {
                const num = parseInt(match[1], 10);
                if (num > maxFound) maxFound = num;
              }
            }
            maxExistingDscSeq = maxFound;
          }
          if (seqNum <= maxExistingDscSeq) {
            seqNum = maxExistingDscSeq + 1;
            await tx.documentSequences.update({
              where: { DocType_Year: { DocType: "Discrepancy", Year: year } },
              data: { LastNumber: seqNum },
            });
          }
          maxExistingDscSeq = seqNum;
          return `DSC-${year}-${String(seqNum).padStart(4, "0")}`;
        };

        // 3a. Variance discrepancies (Short / Over) aggregated per ItemId across batches
        const byItem = new Map<number, { ordered: number; declared: number; received: number }>();
        for (const gLine of grn.GoodsReceiptItems) {
          const prev = byItem.get(gLine.ItemId) || {
            ordered: Number(gLine.OrderedQuantity),
            declared: gLine.DeclaredQuantity != null ? Number(gLine.DeclaredQuantity) : Number(gLine.OrderedQuantity),
            received: 0,
          };
          prev.received += Number(gLine.DeliveredQuantity);
          byItem.set(gLine.ItemId, prev);
        }

        for (const [itemId, totals] of byItem.entries()) {
          const diff = totals.received - totals.declared;
          if (diff !== 0) {
            const dscNumber = await nextDiscrepancyNumber();
            await tx.discrepancies.create({
              data: {
                DiscrepancyNumber: dscNumber,
                DiscrepancyType: diff < 0 ? "PartialShort" : "OverSupply",
                GrnId: grn.GrnId,
                GrnNumber: grn.GrnNumber,
                PoId: grn.PoId,
                PoNumber: poNumber,
                DeliveryId: grn.DeliveryId,
                DeliveryNumber: deliveryNumber,
                ItemId: itemId,
                OrderedQuantity: totals.ordered,
                PreviouslyReceivedQty: 0,
                CurrentReceivedQty: totals.received,
                DiscrepancyQuantity: Math.abs(diff),
                Status: "Open",
                ResolutionNotes: diff < 0
                  ? `Receiving count shortage (${totals.received} received vs ${totals.declared} declared)`
                  : `Receiving over-supply (${totals.received} received vs ${totals.declared} declared)`,
                CreatedAt: now,
              },
            });
          }
        }

        // 3b. QA Rejection discrepancies for any rejected units
        for (const item of items) {
          const rejQty = Number(item.rejectedQuantity ?? 0);
          if (rejQty > 0) {
            const source = existingInspection.QualityInspectionItems.find(l => l.InspectionItemId === item.inspectionItemId);
            if (!source) continue;
            const itemTotals = byItem.get(source.ItemId);
            const dscNumber = await nextDiscrepancyNumber();
            await tx.discrepancies.create({
              data: {
                DiscrepancyNumber: dscNumber,
                DiscrepancyType: "Rejected",
                GrnId: grn.GrnId,
                GrnNumber: grn.GrnNumber,
                PoId: grn.PoId,
                PoNumber: poNumber,
                DeliveryId: grn.DeliveryId,
                DeliveryNumber: deliveryNumber,
                ItemId: source.ItemId,
                OrderedQuantity: itemTotals?.ordered ?? Number(source.DeliveredQuantity),
                PreviouslyReceivedQty: 0,
                CurrentReceivedQty: Number(item.acceptedQuantity ?? 0),
                DiscrepancyQuantity: rejQty,
                Status: "Open",
                ResolutionNotes: item.defectReason ? `QA Rejected: ${item.defectReason}` : "Rejected during receiving QA",
                CreatedAt: now,
              },
            });
          }
        }
        // 3c. Auto-resolve earlier Open Short/Rejected discrepancies on this PO when a follow-up GRN covers them
        if (totalAccepted > 0 && grn.PoId) {
          const acceptedByItem = new Map<number, number>();
          for (const item of items) {
            const acc = Number(item.acceptedQuantity ?? 0);
            if (acc <= 0) continue;
            const src = existingInspection.QualityInspectionItems.find(
              (l) => l.InspectionItemId === item.inspectionItemId
            );
            if (src) {
              acceptedByItem.set(src.ItemId, (acceptedByItem.get(src.ItemId) ?? 0) + acc);
            }
          }
          const openPriorDiscrepancies = await tx.discrepancies.findMany({
            where: {
              PoId: grn.PoId,
              GrnId: { not: grn.GrnId },
              Status: "Open",
              DiscrepancyType: { in: ["PartialShort", "Short", "Rejected"] },
            },
            orderBy: { CreatedAt: "asc" },
          });
          for (const openDisc of openPriorDiscrepancies) {
            const avail = acceptedByItem.get(openDisc.ItemId) ?? 0;
            const needed = Number(openDisc.DiscrepancyQuantity ?? 0);
            if (avail > 0 && needed > 0 && avail >= needed) {
              await tx.discrepancies.update({
                where: { DiscrepancyId: openDisc.DiscrepancyId },
                data: {
                  Status: "Resolved",
                  ResolutionType: "Redelivered",
                  FulfilledByGrnId: grn.GrnId,
                  ResolvedBy: staff.username,
                  ResolvedAt: now,
                  ResolutionNotes: `Fulfilled by follow-up receipt ${grn.GrnNumber}`,
                },
              });
              acceptedByItem.set(openDisc.ItemId, avail - needed);
            }
          }
        }

        await syncRequisitionLifecycleByPoId(tx, grn.PoId);
      }

      return inspection;
    })();

    const refGrnNumber = existingInspection.ReferenceNumber || updatedInspection.InspectionNumber;
    return {
      result: resourceResult({ success: true, data: updatedInspection, message: `Quality Assurance completed for ${refGrnNumber}.` }),
      audit: {
        module: MODULE,
        action: "goods_receipt.inspected",
        target: { type: "quality-inspection", id: updatedInspection.InspectionId, name: updatedInspection.InspectionNumber },
        description: `${staff.name} completed quality inspection ${updatedInspection.InspectionNumber}`,
      },
    };

  }, { module: "Goods Receiving", action: "goods_receipt.inspected", target: { type: "operation", id: String(idInput), name: "completeInspection" }, description: "Validation refused for completeInspection", version: auditVersion([idInput, body]) });
}
