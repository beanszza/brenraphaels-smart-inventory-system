
import { auditVersion } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import type { Staff } from "@/lib/portal/client";
import { resourceResult } from "@/lib/resources/result";
import { mutate as receivingMutate, read, refuse, positiveId, validateInput } from "@/lib/receiving/mutate";
import { stockInNotifications } from "@/lib/stock-ins/notify";
import { mutate as inventoryMutate } from "@/lib/inventory/mutate";
import { syncRequisitionLifecycleByPoId } from "@/lib/orders/requisition-lifecycle";
import type { NotesInput, StockInInput } from "@/lib/receiving/inputs";

export function stockInActions(module: "Inventory" | "Inbound Processing", staff: Staff) {
  const mutate = module === "Inventory" ? inventoryMutate : receivingMutate;
  const { notifyApprovalRequested, notifyRequester } = stockInNotifications(module);

  async function applyInventoryCommit(
    tx: Prisma.TransactionClient,
    stockInId: number,
    stockInNumber: string,
    grnId: number,
    notesInput?: string,
    prefetched?: {
      grn?: {
        GrnId: number;
        GrnNumber: string;
        PoId: number;
        SupplierId: number;
        ReceivingLocationId: number;
        GoodsReceiptItems: Array<{
          GrnItemId: number;
          ItemId: number;
          DeliveredQuantity: Prisma.Decimal | number;
          PurchaseUomId: number | null;
          SupplierLotCode: string | null;
          ManufactureDate: Date | null;
          ExpiryDate: Date | null;
          PurchaseOrderItems: { PoItemQuantity: Prisma.Decimal | number; TotalPrice: Prisma.Decimal | number } | null;
          Items: { UomId: number } | null;
        }>;
      };
      stockLines?: Array<{
        StockInLineId: number;
        GrnItemId: number | null;
        ItemId: number;
        PurchaseUomId: number | null;
        QuantityToStock: Prisma.Decimal | number;
        LotCode: string;
        ExpiryDate: Date | null;
        CommittedToInventory: boolean;
        Items?: { UomId: number } | null;
      }>;
    }
  ) {
    const grn = prefetched?.grn ?? await tx.goodsReceipts.findUnique({
      where: { GrnId: grnId },
      include: {
        GoodsReceiptItems: { include: { PurchaseOrderItems: true, Items: true } },
      },
    });
    if (!grn) refuse("Linked Goods Receipt Note not found.");

    const locationId = grn.ReceivingLocationId;
    const stockLines = prefetched?.stockLines ?? await tx.stockInLines.findMany({
      where: { StockInId: stockInId },
      include: { Items: true },
    });

    const pendingLines = stockLines.filter((sLine) => !sLine.CommittedToInventory && Number(sLine.QuantityToStock) > 0);
    const now = new Date();

    if (pendingLines.length > 0) {
      const uniqueItemIds = Array.from(new Set(pendingLines.map((l) => l.ItemId)));
      const existingInventories = await tx.inventories.findMany({
        where: { ItemId: { in: uniqueItemIds }, LocationId: locationId },
      });
      const existingInvByItemId = new Map(existingInventories.map((inv) => [inv.ItemId, inv]));

      // Prepare line work items
      const prepared = pendingLines.map((sLine) => {
        const qty = Number(sLine.QuantityToStock);
        const grnItem = grn.GoodsReceiptItems.find(
          (g) => (sLine.GrnItemId ? g.GrnItemId === sLine.GrnItemId : g.ItemId === sLine.ItemId)
        );
        const poItem = grnItem?.PurchaseOrderItems;
        const poQty = Number(poItem?.PoItemQuantity || 0);
        const poTotal = Number(poItem?.TotalPrice || 0);
        const unitCost = poQty > 0 ? poTotal / poQty : 0;
        const uomId = sLine.PurchaseUomId || grnItem?.PurchaseUomId || sLine.Items?.UomId || grnItem?.Items?.UomId || 1;
        return { sLine, qty, grnItem, unitCost, uomId };
      });

      // 1. Create all InventoryLots in parallel
      const createdLots = await Promise.all(
        prepared.map(({ sLine, qty, grnItem, unitCost, uomId }) =>
          tx.inventoryLots.create({
            data: {
              LotCode: sLine.LotCode,
              ItemId: sLine.ItemId,
              LocationId: locationId,
              SourceType: "GoodsReceipt",
              SupplierId: grn.SupplierId,
              SupplierLotNo: grnItem?.SupplierLotCode || null,
              GrnLineId: sLine.GrnItemId || grnItem?.GrnItemId || null,
              ReceivedDate: now,
              ManufactureDate: grnItem?.ManufactureDate || null,
              ExpiryDate: sLine.ExpiryDate || grnItem?.ExpiryDate || null,
              IsExpiryEstimated: false,
              QuantityReceived: qty,
              QuantityRemaining: qty,
              ReservedQuantity: 0,
              UomId: uomId,
              UnitCost: unitCost,
              Status: "Available",
              IsOpeningBalance: false,
            },
          })
        )
      );

      // Aggregate inventory increments per itemId (handles multi-batch lines for the same item cleanly)
      const qtyIncrementByItemId = new Map<number, number>();
      for (const { sLine, qty } of prepared) {
        qtyIncrementByItemId.set(sLine.ItemId, (qtyIncrementByItemId.get(sLine.ItemId) || 0) + qty);
      }

      // 2-4. Run inventory balance updates, stock ledger inserts, and StockInLine updates in parallel
      await Promise.all([
        ...Array.from(qtyIncrementByItemId.entries()).map(([itemId, totalQty]) => {
          const existingInv = existingInvByItemId.get(itemId);
          if (existingInv) {
            return tx.inventories.update({
              where: { InventoryId: existingInv.InventoryId },
              data: { CurrentStock: { increment: totalQty } },
            });
          }
          return tx.inventories.create({
            data: {
              ItemId: itemId,
              LocationId: locationId,
              CurrentStock: totalQty,
            },
          });
        }),
        ...prepared.map(({ sLine, qty, unitCost, uomId }, idx) =>
          tx.stockLedgers.create({
            data: {
              LotId: createdLots[idx].LotId,
              ItemId: sLine.ItemId,
              LocationId: locationId,
              MovementType: "IN",
              Quantity: qty,
              UomId: uomId,
              UnitCost: unitCost,
              ReferenceType: "StockIn",
              ReferenceId: stockInNumber,
              UserId: staff.username,
              UserName: staff.name,
              PostedAt: now,
              Notes: `Stock-In ${stockInNumber} (${grn.GrnNumber}) committed to inventory.${notesInput ? ` ${notesInput}` : ""}`,
            },
          })
        ),
        ...prepared.map(({ sLine }, idx) =>
          tx.stockInLines.update({
            where: { StockInLineId: sLine.StockInLineId },
            data: {
              CommittedToInventory: true,
              InventoryLotId: createdLots[idx].LotId,
            },
          })
        ),
      ]);
    }

    // 5. Update GRN status to FullyPutAway or PartiallyPutAway based on total stocked vs delivered
    const totalDelivered = grn.GoodsReceiptItems.reduce(
      (sum, item) => sum + Number(item.DeliveredQuantity),
      0
    );
    const committedAgg = await tx.stockInLines.aggregate({
      where: {
        CommittedToInventory: true,
        StockIns: { GrnId: grn.GrnId, Status: "Committed" },
      },
      _sum: { QuantityToStock: true },
    });
    const totalCommitted = Number(committedAgg._sum.QuantityToStock || 0);
    const nextGrnStatus = totalCommitted >= totalDelivered && totalDelivered > 0 ? "FullyPutAway" : "PartiallyPutAway";
    await tx.goodsReceipts.update({
      where: { GrnId: grn.GrnId },
      data: { Status: nextGrnStatus },
    });

    await syncRequisitionLifecycleByPoId(tx, grn.PoId);
  }

  async function createStockIn(body: StockInInput) {
    return mutate(staff, async tx => {
      validateInput(body);
      const grnId = positiveId(body.grnId);
      if (!Array.isArray(body.lines) || !body.lines.length) refuse("Include at least one stock-in line.");
      const grn = await tx.goodsReceipts.findUnique({
        where: { GrnId: grnId },
        include: {
          GoodsReceiptItems: {
            include: {
              PurchaseOrderItems: true,
              Items: { include: { Category: true } },
              UnitOfMeasures: true,
            },
          },
          Deliveries: {
            include: {
              PurchaseOrders: { include: { Suppliers: true } },
            },
          },
        },
      });
      if (!grn || !["QaCompleted", "Received", "PartiallyPutAway"].includes(grn.Status)) refuse("Select a receipt that has passed QA.");
      if (new Set(body.lines.map(line => line.grnItemId)).size !== body.lines.length) refuse("Each receipt line may appear only once.");

      // Validate all lines upfront before querying aggregates
      const validatedPairs = body.lines.map((line) => {
        const source = grn.GoodsReceiptItems.find(item => item.GrnItemId === line.grnItemId && item.ItemId === line.itemId);
        if (!source || line.quantityToStock <= 0 || typeof line.lotCode !== "string" || !line.lotCode.trim()) {
          refuse("Select valid receipt lines, quantities and lot codes.");
        }
        return { line, source };
      });

      const uniqueItemIds = Array.from(new Set(validatedPairs.map(({ source }) => source.ItemId)));
      const [allocatedPerLine, inventoryPerItem] = await Promise.all([
        Promise.all(
          validatedPairs.map(({ source }) =>
            tx.stockInLines.aggregate({
              where: { GrnItemId: source.GrnItemId, StockIns: { Status: { not: "Rejected" } } },
              _sum: { QuantityToStock: true },
            })
          )
        ),
        Promise.all(
          uniqueItemIds.map((itemId) =>
            tx.inventories.aggregate({ where: { ItemId: itemId }, _sum: { CurrentStock: true } })
              .then((res) => [itemId, Number(res._sum.CurrentStock || 0)] as const)
          )
        ),
      ]);
      const currentStockByItemId = new Map<number, number>(inventoryPerItem);

      const lines = validatedPairs.map(({ line, source }, idx) => {
        const alreadyAllocated = Number(allocatedPerLine[idx]._sum.QuantityToStock || 0);
        if (line.quantityToStock + alreadyAllocated > Number(source.DeliveredQuantity)) {
          refuse("Stock-in quantity exceeds the unallocated receipt quantity.");
        }
        return {
          GrnItemId: source.GrnItemId,
          ItemId: source.ItemId,
          PurchaseUomId: source.PurchaseUomId,
          QuantityToStock: line.quantityToStock,
          CurrentStockBeforeCommit: currentStockByItemId.get(source.ItemId) ?? 0,
          LotCode: line.lotCode.trim(),
          ExpiryDate: line.expiryDate ? new Date(line.expiryDate) : source.ExpiryDate,
          Notes: line.notes?.trim(),
          CommittedToInventory: false,
        };
      });

      const year = new Date().getFullYear();
      const seq = await tx.documentSequences.upsert({ where: { DocType_Year: { DocType: "StockIn", Year: year } },
        update: { LastNumber: { increment: 1 } }, create: { DocType: "StockIn", Year: year, LastNumber: 1 } });

      // In Goods Receiving, creating a Stock-In is immediately permitted and committed to inventory (no admin approval)
      const autoCommit = module === "Inbound Processing" || !body.submitForApproval;
      const now = new Date();
      const stockIn = await tx.stockIns.create({
        data: {
          StockInNumber: `SI-${year}-${String(seq.LastNumber).padStart(4, "0")}`, GrnId: grnId,
          Status: autoCommit ? "Committed" : "PendingApproval",
          CreatedBy: staff.username, CreatedAt: now,
          SubmittedBy: staff.username, SubmittedAt: now,
          ApprovedBy: autoCommit ? staff.username : null, ApprovedAt: autoCommit ? now : null,
          CommittedBy: autoCommit ? staff.username : null, CommittedAt: autoCommit ? now : null,
          Notes: body.notes?.trim(), StockInLines: { create: lines },
        },
        include: {
          StockInLines: true,
        },
      });

      if (autoCommit) {
        await applyInventoryCommit(tx, stockIn.StockInId, stockIn.StockInNumber, grnId, body.notes?.trim(), {
          grn,
          stockLines: stockIn.StockInLines,
        });
      }

      const grnItemById = new Map(grn.GoodsReceiptItems.map((g) => [g.GrnItemId, g]));
      const mappedLines = (stockIn.StockInLines && stockIn.StockInLines.length > 0 ? stockIn.StockInLines : lines.map((l, idx) => ({
        StockInLineId: idx + 1,
        StockInId: stockIn.StockInId,
        ...l,
        InventoryLotId: null,
      }))).map((l) => {
        const src = l.GrnItemId ? grnItemById.get(l.GrnItemId) : grn.GoodsReceiptItems.find((g) => g.ItemId === l.ItemId);
        return {
          stockInLineId: l.StockInLineId,
          stockInId: stockIn.StockInId,
          grnItemId: l.GrnItemId ?? undefined,
          itemId: l.ItemId,
          itemName: src?.Items?.ItemName || "",
          itemCode: src?.Items?.ItemCode || "",
          categoryName: src?.Items?.Category?.CategoryName || "",
          purchaseUomId: l.PurchaseUomId ?? undefined,
          purchaseUomName: src?.UnitOfMeasures?.Abbreviation || "Unit",
          quantityToStock: Number(l.QuantityToStock),
          currentStockBeforeCommit: Number(l.CurrentStockBeforeCommit),
          lotCode: l.LotCode,
          expiryDate: l.ExpiryDate ? (l.ExpiryDate instanceof Date ? l.ExpiryDate.toISOString() : String(l.ExpiryDate)) : undefined,
          committedToInventory: autoCommit || Boolean(l.CommittedToInventory),
          inventoryLotId: l.InventoryLotId ?? undefined,
          notes: l.Notes ?? undefined,
        };
      });

      const responseData = {
        ...stockIn,
        stockInId: stockIn.StockInId,
        stockInNumber: stockIn.StockInNumber,
        grnId: stockIn.GrnId,
        grnNumber: grn.GrnNumber || "",
        supplierId: grn.Deliveries?.PurchaseOrders?.SupplierId || grn.SupplierId || 0,
        supplierName: grn.Deliveries?.PurchaseOrders?.Suppliers?.CompanyName || "",
        poNumber: grn.Deliveries?.PurchaseOrders?.PoNumber || "",
        status: stockIn.Status,
        createdBy: stockIn.CreatedBy,
        createdAt: stockIn.CreatedAt instanceof Date ? stockIn.CreatedAt.toISOString() : stockIn.CreatedAt,
        submittedBy: stockIn.SubmittedBy,
        submittedAt: stockIn.SubmittedAt instanceof Date ? stockIn.SubmittedAt.toISOString() : stockIn.SubmittedAt,
        approvedBy: stockIn.ApprovedBy,
        approvedAt: stockIn.ApprovedAt instanceof Date ? stockIn.ApprovedAt.toISOString() : stockIn.ApprovedAt,
        committedBy: stockIn.CommittedBy,
        committedAt: stockIn.CommittedAt instanceof Date ? stockIn.CommittedAt.toISOString() : stockIn.CommittedAt,
        notes: stockIn.Notes,
        lines: mappedLines,
      };

      return { result: resourceResult({ success: true, message: autoCommit ? "Stock-In created and committed to inventory successfully." : "Stock-In created successfully.", data: responseData }),
        audit: { module: module, action: "record.created", target: { type: "stock-in", id: stockIn.StockInId, name: stockIn.StockInNumber },
          description: `${staff.name} created${autoCommit ? " and committed" : ""} stock-in ${stockIn.StockInNumber}` },
        after: !autoCommit && body.submitForApproval ? () => notifyApprovalRequested(staff, stockIn.StockInNumber) : undefined };
    }, { module: module, action: "record.updated", target: { type: "operation", id: "createStockIn", name: "createStockIn" }, description: "Validation refused for createStockIn", version: auditVersion([body]) });
  }

  async function listStockIns(query = "") {
    return read(async () => {
      const searchParams = new URLSearchParams(query);
      const status = searchParams.get("status") || "All";

      const where: import("@prisma/client").Prisma.StockInsWhereInput = {};
      if (status !== "All") {
        where.Status = status;
      }

      const stockIns = await prisma.stockIns.findMany({
        where,
        orderBy: { CreatedAt: "desc" },
        include: {
          StockInLines: {
            include: {
              Items: { include: { Category: true } },
              UnitOfMeasures: true
            }
          },
          GoodsReceipts: {
            include: {
              Deliveries: {
                include: {
                  PurchaseOrders: { include: { Suppliers: true } }
                }
              }
            }
          }
        }
      });

      const data = stockIns.map((s: typeof stockIns[number]) => ({
        stockInId: s.StockInId,
        stockInNumber: s.StockInNumber,
        grnId: s.GrnId,
        grnNumber: s.GoodsReceipts?.GrnNumber || "",
        supplierId: s.GoodsReceipts?.Deliveries?.PurchaseOrders?.SupplierId || 0,
        supplierName: s.GoodsReceipts?.Deliveries?.PurchaseOrders?.Suppliers?.CompanyName || "",
        poNumber: s.GoodsReceipts?.Deliveries?.PurchaseOrders?.PoNumber || "",
        status: s.Status,
        createdBy: s.CreatedBy,
        createdAt: s.CreatedAt,
        submittedBy: s.SubmittedBy,
        submittedAt: s.SubmittedAt,
        approvedBy: s.ApprovedBy,
        approvedAt: s.ApprovedAt,
        rejectedBy: s.RejectedBy,
        rejectedAt: s.RejectedAt,
        rejectionReason: s.RejectionReason,
        committedBy: s.CommittedBy,
        committedAt: s.CommittedAt,
        notes: s.Notes,
        lines: s.StockInLines.map((l: typeof s.StockInLines[number]) => ({
          stockInLineId: l.StockInLineId,
          stockInId: l.StockInId,
          grnItemId: l.GrnItemId,
          itemId: l.ItemId,
          itemName: l.Items?.ItemName || "",
          itemCode: l.Items?.ItemCode || "",
          categoryName: l.Items?.Category?.CategoryName || "",
          purchaseUomId: l.PurchaseUomId,
          purchaseUomName: l.UnitOfMeasures?.Abbreviation || "Unit",
          quantityToStock: Number(l.QuantityToStock),
          currentStockBeforeCommit: Number(l.CurrentStockBeforeCommit),
          lotCode: l.LotCode,
          expiryDate: l.ExpiryDate,
          committedToInventory: l.CommittedToInventory,
          inventoryLotId: l.InventoryLotId,
          notes: l.Notes
        }))
      }));

      return resourceResult({ success: true, data });

    });
  }

  async function submitStockIn(idInput: string | number) {
    return mutate(staff, async (tx) => {
      const id = positiveId(idInput);

      const stockIn = await tx.stockIns.findUnique({
        where: { StockInId: id },
      });

      if (!stockIn) {
        return refuse(`Stock-In ${id} not found.`);
      }

      if (stockIn.Status !== "Draft") {
        return refuse(`Only Stock-Ins in Draft status can be submitted. Current status: ${stockIn.Status}.`);
      }

      const updated = await tx.stockIns.update({
        where: { StockInId: id },
        data: {
          Status: "PendingApproval",
          SubmittedBy: staff.username,
          SubmittedAt: new Date(),
        }
      });

      return { result: resourceResult({ success: true, data: updated, message: "Stock-In submitted successfully." }), audit: { module: module, action: "record.updated", target: { type: "stock-in", id: updated.StockInId, name: updated.StockInNumber }, description: `${staff.name} submitted stock-in for approval ${updated.StockInNumber}` }, after: () => notifyApprovalRequested(staff, updated.StockInNumber) };

    }, { module: module, action: "record.updated", target: { type: "operation", id: String(idInput), name: "submitStockIn" }, description: "Validation refused for submitStockIn", version: auditVersion([idInput]) });
  }

  async function approveStockIn(idInput: string | number, body: NotesInput = {}) {
    return mutate(staff, async (tx) => {
      const id = positiveId(idInput);
      validateInput(body);

      const stockIn = await tx.stockIns.findUnique({
        where: { StockInId: id },
      });

      if (!stockIn) {
        return refuse(`Stock-In ${id} not found.`);
      }

      if (stockIn.Status !== "PendingApproval") {
        return refuse(`Only Stock-Ins in PendingApproval status can be approved. Current status: ${stockIn.Status}.`);
      }

      const updated = await tx.stockIns.update({
        where: { StockInId: id },
        data: {
          Status: "Approved",
          ApprovedBy: staff.username,
          ApprovedAt: new Date(),
          Notes: body.notes ? (stockIn.Notes ? `${stockIn.Notes}\nApproval Note: ${body.notes}` : `Approval Note: ${body.notes}`) : stockIn.Notes,
        }
      });

      return { result: resourceResult({ success: true, data: updated, message: "Stock-In approved successfully." }), audit: { module: module, action: "stock_in.approved", subjectUsername: stockIn.SubmittedBy || stockIn.CreatedBy, target: { type: "stock-in", id: updated.StockInId, name: updated.StockInNumber }, description: `${staff.name} approved stock-in ${updated.StockInNumber}` }, after: () => notifyRequester(stockIn.SubmittedBy || stockIn.CreatedBy, "approved", updated.StockInNumber) };

    }, { module: module, action: "stock_in.approved", target: { type: "operation", id: String(idInput), name: "approveStockIn" }, description: "Validation refused for approveStockIn", version: auditVersion([idInput, body]) });
  }

  async function rejectStockIn(idInput: string | number, body: NotesInput = {}) {
    return mutate(staff, async (tx) => {
      const id = positiveId(idInput);
      validateInput(body);

      const stockIn = await tx.stockIns.findUnique({
        where: { StockInId: id },
      });

      if (!stockIn) {
        return refuse(`Stock-In ${id} not found.`);
      }

      if (stockIn.Status !== "PendingApproval") {
        return refuse(`Only Stock-Ins in PendingApproval status can be rejected. Current status: ${stockIn.Status}.`);
      }

      const updated = await tx.stockIns.update({
        where: { StockInId: id },
        data: {
          Status: "Rejected",
          RejectedBy: staff.username,
          RejectedAt: new Date(),
          RejectionReason: body.reason,
          Notes: body.notes ? (stockIn.Notes ? `${stockIn.Notes}\nRejection Note: ${body.notes}` : `Rejection Note: ${body.notes}`) : stockIn.Notes,
        }
      });

      return { result: resourceResult({ success: true, data: updated, message: "Stock-In rejected successfully." }), audit: { module: module, action: "stock_in.rejected", subjectUsername: stockIn.SubmittedBy || stockIn.CreatedBy, target: { type: "stock-in", id: updated.StockInId, name: updated.StockInNumber }, description: `${staff.name} rejected stock-in ${updated.StockInNumber}` }, after: () => notifyRequester(stockIn.SubmittedBy || stockIn.CreatedBy, "rejected", updated.StockInNumber) };

    }, { module: module, action: "stock_in.rejected", target: { type: "operation", id: String(idInput), name: "rejectStockIn" }, description: "Validation refused for rejectStockIn", version: auditVersion([idInput, body]) });
  }

  async function commitStockIn(idInput: string | number, body: NotesInput = {}) {
    return mutate(staff, async (tx) => {
      const id = positiveId(idInput);
      validateInput(body);

      const stockIn = await tx.stockIns.findUnique({
        where: { StockInId: id },
      });

      if (!stockIn) {
        return refuse(`Stock-In ${id} not found.`);
      }

      if (stockIn.Status === "Committed") {
        return refuse(`Stock-In is already committed.`);
      }

      const now = new Date();
      const updated = await (async () => {
        const result = await tx.stockIns.update({
          where: { StockInId: id },
          data: {
            Status: "Committed",
            ApprovedBy: stockIn.ApprovedBy || staff.username,
            ApprovedAt: stockIn.ApprovedAt || now,
            CommittedBy: staff.username,
            CommittedAt: now,
            Notes: body.notes ? (stockIn.Notes ? `${stockIn.Notes}\nCommit Note: ${body.notes}` : `Commit Note: ${body.notes}`) : stockIn.Notes,
          }
        });

        await applyInventoryCommit(tx, id, stockIn.StockInNumber, stockIn.GrnId, body.notes?.trim());
        return result;
      })();

      return { result: resourceResult({ success: true, data: updated, message: "Stock-In committed to inventory successfully." }), audit: { module: module, action: "stock_in.put_away", target: { type: "stock-in", id: updated.StockInId, name: updated.StockInNumber }, description: `${staff.name} committed stock-in ${updated.StockInNumber}` } };

    }, { module: module, action: "stock_in.put_away", target: { type: "operation", id: String(idInput), name: "commitStockIn" }, description: "Validation refused for commitStockIn", version: auditVersion([idInput, body]) });
  }

  return { createStockIn, listStockIns, submitStockIn, approveStockIn, rejectStockIn, commitStockIn };
}
