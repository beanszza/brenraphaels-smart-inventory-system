"use server";
import { auditVersion } from "@/lib/audit";

/* eslint-disable @typescript-eslint/no-explicit-any -- Preserve the existing production DTOs during the action migration. */
import { prisma } from "@/lib/prisma";
import { mapProductionRequest, PROD_REQ_INCLUDE } from "@/lib/production/production-requests";
import { requireAnyModule } from "@/lib/portal/staff";
import { PRODUCTION_MODULES } from "@/lib/production/modules";
import { resourceResult } from "@/lib/resources/result";
import { mutate, read, refuse, validateInput } from "@/lib/production/mutate";
import { notifyApprovalRequested } from "@/lib/production/notify";
import { formatEmailDate } from "@/lib/notifications/email-format";
export async function listProductionRequests(query = "") {
    await requireAnyModule(PRODUCTION_MODULES);
    return read(async () => {
        const searchParams = new URLSearchParams(query);
        const status = searchParams.get("status") || "All";
        const priority = searchParams.get("priority") || "All";
        const search = searchParams.get("search")?.trim().toLowerCase() || "";
        const where: any = {};
        if (status !== "All") {
            if (status === "In Progress") {
                // Materials issued = batch waiting in Production Tracking; shown as "Pending" until started.
                where.Status = { in: ["Materials Issued", "In Production", "In Progress", "For QA"] };
            }
            else {
                where.Status = status;
            }
        }
        if (priority !== "All") {
            if (priority === "High") {
                where.Priority = { in: ["High", "Priority"] };
            }
            else if (priority === "Medium") {
                where.Priority = { in: ["Medium", "Normal"] };
            }
            else if (priority === "Low") {
                where.Priority = "Low";
            }
            else {
                where.Priority = priority;
            }
        }
        if (search) {
            where.OR = [
                { ReqNumber: { contains: search, mode: "insensitive" } },
                { RequestedBy: { contains: search, mode: "insensitive" } },
                { FinishedProducts: { Items: { ItemName: { contains: search, mode: "insensitive" } } } },
                { Recipes: { RecipeName: { contains: search, mode: "insensitive" } } },
            ];
        }
        const requests = await prisma.productionRequests.findMany({
            where,
            include: PROD_REQ_INCLUDE,
            orderBy: [
                { Priority: "desc" }, // 'Priority' precedes 'Normal' alphabetically in DESC order
                { ProdReqId: "desc" },
            ],
        });
        return resourceResult({
            success: true,
            data: requests.map(mapProductionRequest),
        });
    });
}
export async function createProductionRequest(body: any = {}) {
    const staff = await requireAnyModule(PRODUCTION_MODULES);
    return mutate(staff, async (tx) => {
        validateInput(body);
        const productId = Number(body.productId);
        const recipeId = Number(body.recipeId);
        const quantity = Number(body.quantity);
        if (!productId || !recipeId || !quantity || quantity <= 0) {
            return refuse("Valid Product, Recipe, and positive Quantity are required.");
        }
        // Verify recipe and get output quantity and ingredients
        const recipe = await tx.recipes.findUnique({
            where: { RecipeId: recipeId },
            include: {
                RecipeIngredients: {
                    include: {
                        Items: true,
                        Uom: true,
                    },
                },
            },
        });
        if (!recipe) {
            return refuse("Recipe not found.");
        }
        if (recipe.IsActive === false) {
            return refuse("Selected recipe is inactive and cannot be used for production requests.");
        }
        const year = new Date().getFullYear();
        const seq = await tx.documentSequences.upsert({
            where: { DocType_Year: { DocType: "ProdReq", Year: year } },
            update: { LastNumber: { increment: 1 } },
            create: { DocType: "ProdReq", Year: year, LastNumber: 1 },
        });
        const reqNumber = `PRQ-${year}-${String(seq.LastNumber).padStart(4, "0")}`;
        const initialStatus = "Pending Approval";
        const multiplier = Number(recipe.OutputQuantity) > 0 ? quantity / Number(recipe.OutputQuantity) : 1;
        const rawPriority = body.priority || "Medium";
        const mappedPriority = ["Low", "Medium", "High"].includes(rawPriority)
            ? rawPriority
            : rawPriority === "Priority"
                ? "High"
                : "Medium";
        // Use transaction to create request and allocate FIFO/FEFO lot reservations
        const createdRequest = await (async () => {
            const prodReq = await tx.productionRequests.create({
                data: {
                    ReqNumber: reqNumber,
                    ProductId: productId,
                    RecipeId: recipeId,
                    Quantity: quantity,
                    Reason: body.reason || "",
                    Priority: mappedPriority,
                    RequiredDate: body.requiredDate ? new Date(body.requiredDate) : new Date(Date.now() + 86400000),
                    RequiredTime: body.requiredTime || "",
                    RequestedBy: staff.username,
                    Status: initialStatus,
                    AdminNotes: body.notes || "",
                },
            });
            // Batch-fetch available unexpired lots for ALL recipe ingredients in ONE query
            const now = new Date();
            const ingredientItemIds = Array.from(
                new Set(recipe.RecipeIngredients.map((ing) => ing.ItemId))
            );
            const allLots = ingredientItemIds.length > 0
                ? await tx.inventoryLots.findMany({
                    where: {
                        ItemId: { in: ingredientItemIds },
                        Status: { in: ["Available", "Active"] },
                        QuantityRemaining: { gt: 0 },
                        OR: [{ ExpiryDate: null }, { ExpiryDate: { gt: now } }],
                    },
                    orderBy: [
                        { ExpiryDate: "asc" },
                        { ReceivedDate: "asc" },
                    ],
                })
                : [];

            // Track remaining unreserved quantity per lot in memory (handles shared ingredients cleanly)
            const availableByLotId = new Map<number, number>();
            const lotsByItemId = new Map<number, typeof allLots>();
            for (const lot of allLots) {
                if (lot.ExpiryDate && new Date(lot.ExpiryDate).getTime() <= now.getTime()) {
                    continue;
                }
                const avail = Math.max(0, Number(lot.QuantityRemaining) - Number(lot.ReservedQuantity || 0));
                if (avail <= 0) continue;
                availableByLotId.set(lot.LotId, avail);
                const list = lotsByItemId.get(lot.ItemId) ?? [];
                list.push(lot);
                lotsByItemId.set(lot.ItemId, list);
            }

            const reservationsToCreate: Array<{
                ProdReqId: number;
                IngredientId: number;
                ItemId: number;
                LotId: number;
                ReservedQuantity: number;
                IsReleased: boolean;
            }> = [];
            const lotIncrements = new Map<number, number>();

            for (const ing of recipe.RecipeIngredients) {
                const requiredQty = Number(ing.StandardQuantity) * multiplier;
                let stillNeeded = requiredQty;
                const lots = lotsByItemId.get(ing.ItemId) ?? [];
                for (const lot of lots) {
                    if (stillNeeded <= 0) break;
                    const availableInLot = availableByLotId.get(lot.LotId) ?? 0;
                    if (availableInLot <= 0) continue;
                    const toReserve = Math.min(stillNeeded, availableInLot);
                    reservationsToCreate.push({
                        ProdReqId: prodReq.ProdReqId,
                        IngredientId: ing.IngredientId,
                        ItemId: ing.ItemId,
                        LotId: lot.LotId,
                        ReservedQuantity: toReserve,
                        IsReleased: false,
                    });
                    availableByLotId.set(lot.LotId, availableInLot - toReserve);
                    lotIncrements.set(lot.LotId, (lotIncrements.get(lot.LotId) ?? 0) + toReserve);
                    stillNeeded -= toReserve;
                }
            }

            if (reservationsToCreate.length > 0 || lotIncrements.size > 0) {
                await Promise.all([
                    ...reservationsToCreate.map((data) =>
                        tx.productionReqLotReservations.create({ data })
                    ),
                    ...Array.from(lotIncrements.entries()).map(([lotId, inc]) =>
                        tx.inventoryLots.update({
                            where: { LotId: lotId },
                            data: { ReservedQuantity: { increment: inc } },
                        })
                    ),
                ]);
            }
            return prodReq;
        })();
        const fullProdReq = await tx.productionRequests.findUnique({
            where: { ProdReqId: createdRequest.ProdReqId },
            include: PROD_REQ_INCLUDE,
        });
        const mappedProdReq = mapProductionRequest(fullProdReq);
        return {
            result: resourceResult({
                success: true,
                message: "Production request created successfully.",
                data: mappedProdReq,
            }),
            audit: {
                module: "Production & Quality",
                action: initialStatus === "Pending Approval" ? "production_request.submitted" : "record.created",
                target: { type: "production-request", id: createdRequest.ProdReqId, name: createdRequest.ReqNumber },
                description: `${staff.name} created production request (${createdRequest.ReqNumber})`,
            },
            after: async () => {
                await Promise.all([
                    initialStatus === "Pending Approval"
                        ? prisma.approvalRequests
                            .create({
                                data: {
                                    EntityType: "ProductionRequest",
                                    EntityId: createdRequest.ProdReqId,
                                    DocumentNumber: createdRequest.ReqNumber,
                                    Amount: 0,
                                    Status: "Pending",
                                    Reason: createdRequest.Reason || "Production Request Approval",
                                    RequestedBy: staff.username,
                                    RequestedAt: new Date(),
                                },
                            })
                            .catch((apprErr) => {
                                console.warn("Optional ApprovalRequests record creation skipped:", apprErr);
                            })
                        : Promise.resolve(),
                    notifyApprovalRequested(staff, createdRequest.ReqNumber, {
                        emailAdmins: initialStatus === "Pending Approval",
                        details: {
                            fields: [
                                { label: "Product", value: [mappedProdReq?.productName, mappedProdReq?.variant].filter(Boolean).join(" — ") },
                                { label: "Quantity", value: mappedProdReq?.quantity },
                                { label: "Priority", value: mappedProdReq?.priority },
                                { label: "Required date", value: formatEmailDate(mappedProdReq?.requiredDate) },
                                { label: "Reason", value: mappedProdReq?.reason },
                            ],
                        },
                    }),
                ]);
            },
        };
    }, { module: "Production & Quality", action: "record.updated", target: { type: "operation", id: "createProductionRequest", name: "createProductionRequest" }, description: "Validation refused for createProductionRequest", version: auditVersion([body]) });
}
