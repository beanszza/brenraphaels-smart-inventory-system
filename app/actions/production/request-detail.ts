"use server";
import { auditVersion } from "@/lib/audit";

/* eslint-disable @typescript-eslint/no-explicit-any -- Preserve the existing production DTOs during the action migration. */
import { prisma } from "@/lib/prisma";
import { PROD_REQ_INCLUDE, mapProductionRequest } from "@/lib/production/production-requests";
import { requireAnyModule } from "@/lib/portal/staff";
import { PRODUCTION_MODULES } from "@/lib/production/modules";
import { resourceResult } from "@/lib/resources/result";
import { mutate, read, refuse, positiveId, validateInput } from "@/lib/production/mutate";
import { notifyApprovalRequested, notifyRequester } from "@/lib/production/notify";
import { formatEmailDate } from "@/lib/notifications/email-format";
export async function getProductionRequest(idInput: string | number) {
    await requireAnyModule(PRODUCTION_MODULES);
    return read(async () => {
        const id = positiveId(idInput);
        const prodReq = await prisma.productionRequests.findUnique({
            where: { ProdReqId: id },
            include: PROD_REQ_INCLUDE,
        });
        if (!prodReq) {
            return refuse("Production request not found.");
        }
        return resourceResult({ success: true, data: mapProductionRequest(prodReq) });
    });
}
export async function updateProductionRequest(idInput: string | number, body: any = {}) {
    const staff = await requireAnyModule(PRODUCTION_MODULES);
    return mutate(staff, async (tx) => {
        const id = positiveId(idInput);
        validateInput(body);
        if (body.action !== undefined && !["submit_approval", "approve", "reject", "cancel"].includes(body.action))
            refuse("Invalid production request action.");
        if (body.quantity !== undefined && body.quantity <= 0)
            refuse("Quantity must be greater than zero.");
        const action = body.action; // 'submit_approval' | 'approve' | 'reject' | 'cancel' | undefined
        const existing = await tx.productionRequests.findUnique({
            where: { ProdReqId: id },
            include: {
                ProductionReqLotReservations: true,
                Recipes: {
                    include: {
                        RecipeIngredients: true,
                    },
                },
            },
        });
        if (!existing) {
            return refuse("Production request not found.");
        }
        const updatedResult = await (async () => {
            // ── SUBMIT FOR APPROVAL ────────────────────────────────────────────────
            if (action === "submit_approval") {
                if (existing.Status !== "Draft") {
                    refuse(`Cannot submit request in '${existing.Status}' status for approval.`);
                }
                const req = await tx.productionRequests.update({
                    where: { ProdReqId: id },
                    data: {
                        Status: "Pending Approval",
                        UpdatedAt: new Date(),
                    },
                });
                await tx.approvalRequests.create({
                    data: {
                        EntityType: "ProductionRequest",
                        EntityId: id,
                        DocumentNumber: existing.ReqNumber,
                        Amount: 0,
                        Status: "Pending",
                        Reason: existing.Reason || "Production Request Approval",
                        RequestedBy: staff.username,
                        RequestedAt: new Date(),
                    },
                });
                return req;
            }
            // ── ADMIN APPROVE ──────────────────────────────────────────────────────
            if (action === "approve") {
                if (existing.Status !== "Pending Approval") {
                    refuse(`Only requests in 'Pending Approval' can be approved. Current: ${existing.Status}`);
                }
                const now = new Date();
                const [req] = await Promise.all([
                    tx.productionRequests.update({
                        where: { ProdReqId: id },
                        data: {
                            Status: "Approved",
                            ApprovedBy: staff.username,
                            ApprovedAt: now,
                            AdminNotes: body.adminNotes ?? existing.AdminNotes,
                            UpdatedAt: now,
                        },
                        include: PROD_REQ_INCLUDE,
                    }),
                    tx.approvalRequests.updateMany({
                        where: {
                            EntityType: "ProductionRequest",
                            EntityId: id,
                            Status: "Pending",
                        },
                        data: {
                            Status: "Approved",
                            ApproverId: staff.username,
                            ApproverName: staff.name,
                            ActionAt: now,
                            Comments: body.adminNotes || "Approved",
                        },
                    }),
                ]);
                return req;
            }
            // ── ADMIN REJECT ───────────────────────────────────────────────────────
            if (action === "reject") {
                if (existing.Status !== "Pending Approval") {
                    refuse(`Only requests in 'Pending Approval' can be rejected. Current: ${existing.Status}`);
                }
                const reason = body.rejectionReason || "Requirements not met";
                const now = new Date();
                const activeRes = existing.ProductionReqLotReservations.filter((r) => !r.IsReleased);
                const lotIds = Array.from(new Set(activeRes.map((r) => r.LotId)));
                const lots = lotIds.length > 0
                    ? await tx.inventoryLots.findMany({ where: { LotId: { in: lotIds } } })
                    : [];
                const deductByLotId = new Map<number, number>();
                for (const res of activeRes) {
                    deductByLotId.set(res.LotId, (deductByLotId.get(res.LotId) ?? 0) + Number(res.ReservedQuantity));
                }

                const [req] = await Promise.all([
                    tx.productionRequests.update({
                        where: { ProdReqId: id },
                        data: {
                            Status: "Rejected",
                            RejectedBy: staff.username,
                            RejectedAt: now,
                            RejectionReason: reason,
                            UpdatedAt: now,
                        },
                        include: PROD_REQ_INCLUDE,
                    }),
                    tx.approvalRequests.updateMany({
                        where: {
                            EntityType: "ProductionRequest",
                            EntityId: id,
                            Status: "Pending",
                        },
                        data: {
                            Status: "Rejected",
                            ApproverId: staff.username,
                            ApproverName: staff.name,
                            ActionAt: now,
                            Comments: reason,
                        },
                    }),
                    ...lots.map((lot) => {
                        const safeReserved = Math.max(
                            0,
                            Number(lot.ReservedQuantity || 0) - (deductByLotId.get(lot.LotId) ?? 0)
                        );
                        return tx.inventoryLots.update({
                            where: { LotId: lot.LotId },
                            data: { ReservedQuantity: safeReserved },
                        });
                    }),
                    ...activeRes.map((res) =>
                        tx.productionReqLotReservations.update({
                            where: { ReservationId: res.ReservationId },
                            data: { IsReleased: true, ReleasedAt: now },
                        })
                    ),
                ]);
                return req;
            }
            // ── CANCEL ─────────────────────────────────────────────────────────────
            if (action === "cancel") {
                if (["Completed", "In Production", "Cancelled"].includes(existing.Status)) {
                    refuse(`Cannot cancel a request that is '${existing.Status}'.`);
                }
                const now = new Date();
                const activeRes = existing.ProductionReqLotReservations.filter((r) => !r.IsReleased);
                const lotIds = Array.from(new Set(activeRes.map((r) => r.LotId)));
                const lots = lotIds.length > 0
                    ? await tx.inventoryLots.findMany({ where: { LotId: { in: lotIds } } })
                    : [];
                const deductByLotId = new Map<number, number>();
                for (const res of activeRes) {
                    deductByLotId.set(res.LotId, (deductByLotId.get(res.LotId) ?? 0) + Number(res.ReservedQuantity));
                }

                const [req] = await Promise.all([
                    tx.productionRequests.update({
                        where: { ProdReqId: id },
                        data: {
                            Status: "Cancelled",
                            UpdatedAt: now,
                        },
                        include: PROD_REQ_INCLUDE,
                    }),
                    tx.approvalRequests.updateMany({
                        where: {
                            EntityType: "ProductionRequest",
                            EntityId: id,
                            Status: "Pending",
                        },
                        data: {
                            Status: "Cancelled",
                            ActionAt: now,
                            Comments: "Request was cancelled by user.",
                        },
                    }),
                    ...lots.map((lot) => {
                        const safeReserved = Math.max(
                            0,
                            Number(lot.ReservedQuantity || 0) - (deductByLotId.get(lot.LotId) ?? 0)
                        );
                        return tx.inventoryLots.update({
                            where: { LotId: lot.LotId },
                            data: { ReservedQuantity: safeReserved },
                        });
                    }),
                    ...activeRes.map((res) =>
                        tx.productionReqLotReservations.update({
                            where: { ReservationId: res.ReservationId },
                            data: { IsReleased: true, ReleasedAt: now },
                        })
                    ),
                ]);
                return req;
            }
            // ── GENERAL EDIT (Draft only) ──────────────────────────────────────────
            if (existing.Status !== "Draft") {
                refuse("Only Draft requests can be edited.");
            }
            const updateData: any = {
                UpdatedAt: new Date(),
            };
            if (body.reason !== undefined)
                updateData.Reason = body.reason;
            if (body.priority !== undefined)
                updateData.Priority = body.priority === "Priority" ? "Priority" : "Normal";
            if (body.requiredDate !== undefined)
                updateData.RequiredDate = new Date(body.requiredDate);
            if (body.requiredTime !== undefined)
                updateData.RequiredTime = body.requiredTime;
            if (body.adminNotes !== undefined)
                updateData.AdminNotes = body.adminNotes;
            const newQty = body.quantity !== undefined ? Number(body.quantity) : Number(existing.Quantity);
            const newRecipeId = body.recipeId !== undefined ? Number(body.recipeId) : existing.RecipeId;
            if (newQty !== Number(existing.Quantity) || newRecipeId !== existing.RecipeId) {
                updateData.Quantity = newQty;
                updateData.RecipeId = newRecipeId;
                // Release old reservations
                for (const res of existing.ProductionReqLotReservations) {
                    if (!res.IsReleased) {
                        const lot = await tx.inventoryLots.findUnique({ where: { LotId: res.LotId } });
                        const currentReserved = Number(lot?.ReservedQuantity || 0);
                        const toDeduct = Number(res.ReservedQuantity);
                        const safeReserved = Math.max(0, currentReserved - toDeduct);
                        await tx.inventoryLots.update({
                            where: { LotId: res.LotId },
                            data: { ReservedQuantity: safeReserved },
                        });
                    }
                }
                await tx.productionReqLotReservations.deleteMany({
                    where: { ProdReqId: id },
                });
                // Re-allocate reservations
                const recipe = await tx.recipes.findUnique({
                    where: { RecipeId: newRecipeId },
                    include: { RecipeIngredients: true },
                });
                if (recipe) {
                    const multiplier = Number(recipe.OutputQuantity) > 0 ? newQty / Number(recipe.OutputQuantity) : 1;
                    const now = new Date();
                    for (const ing of recipe.RecipeIngredients) {
                        const requiredQty = Number(ing.StandardQuantity) * multiplier;
                        let stillNeeded = requiredQty;
                        const lots = await tx.inventoryLots.findMany({
                            where: {
                                ItemId: ing.ItemId,
                                Status: { in: ["Available", "Active"] },
                                QuantityRemaining: { gt: 0 },
                                OR: [{ ExpiryDate: null }, { ExpiryDate: { gt: now } }],
                            },
                            orderBy: [{ ExpiryDate: "asc" }, { ReceivedDate: "asc" }],
                        });
                        for (const lot of lots) {
                            if (stillNeeded <= 0)
                                break;
                            if (lot.ExpiryDate && new Date(lot.ExpiryDate).getTime() <= now.getTime()) {
                                continue;
                            }
                            const availableInLot = Math.max(0, Number(lot.QuantityRemaining) - Number(lot.ReservedQuantity || 0));
                            if (availableInLot <= 0)
                                continue;
                            const toReserve = Math.min(stillNeeded, availableInLot);
                            await tx.productionReqLotReservations.create({
                                data: {
                                    ProdReqId: id,
                                    IngredientId: ing.IngredientId,
                                    ItemId: ing.ItemId,
                                    LotId: lot.LotId,
                                    ReservedQuantity: toReserve,
                                    IsReleased: false,
                                },
                            });
                            await tx.inventoryLots.update({
                                where: { LotId: lot.LotId },
                                data: { ReservedQuantity: { increment: toReserve } },
                            });
                            stillNeeded -= toReserve;
                        }
                    }
                }
            }
            return await tx.productionRequests.update({
                where: { ProdReqId: id },
                data: updateData,
            });
        })();
        const fullResult =
            action === "approve" || action === "reject" || action === "cancel"
                ? updatedResult
                : await tx.productionRequests.findUnique({
                    where: { ProdReqId: id },
                    include: PROD_REQ_INCLUDE,
                });
        const mappedProdReq = mapProductionRequest(fullResult);
        return { result: resourceResult({
                success: true,
                message: `Production request updated successfully.`,
                data: mappedProdReq,
            }), audit: { module: "Production & Quality", action: action === "approve" ? "production_request.approved" : action === "reject" ? "production_request.rejected" : action === "submit_approval" ? "production_request.submitted" : "record.updated", subjectUsername: existing.RequestedBy, target: { type: "production-request", id, name: existing.ReqNumber }, description: `${staff.name} ${action === "approve" ? "approved" : action === "reject" ? "rejected" : action === "submit_approval" ? "submitted for approval" : action === "cancel" ? "cancelled" : "updated"} production request ${existing.ReqNumber}` }, after: () => body.action === "submit_approval" ? notifyApprovalRequested(staff, existing.ReqNumber, {
                emailAdmins: true,
                details: {
                    fields: [
                        { label: "Product", value: [mappedProdReq?.productName, mappedProdReq?.variant].filter(Boolean).join(" — ") },
                        { label: "Quantity", value: mappedProdReq?.quantity },
                        { label: "Priority", value: mappedProdReq?.priority },
                        { label: "Required date", value: formatEmailDate(mappedProdReq?.requiredDate) },
                        { label: "Reason", value: mappedProdReq?.reason },
                    ],
                },
            }) : ["approve", "reject"].includes(body.action) ? notifyRequester(existing.RequestedBy, body.action === "approve" ? "approved" : "rejected", existing.ReqNumber) : Promise.resolve() };
    }, { module: "Production & Quality", action: "record.updated", target: { type: "operation", id: String(idInput), name: "updateProductionRequest" }, description: "Validation refused for updateProductionRequest", version: auditVersion([idInput, body]) });
}
export async function deleteProductionRequest(idInput: string | number) {
    const staff = await requireAnyModule(PRODUCTION_MODULES);
    return mutate(staff, async (tx) => {
        const id = positiveId(idInput);
        const existing = await tx.productionRequests.findUnique({
            where: { ProdReqId: id },
            include: { ProductionReqLotReservations: true },
        });
        if (!existing) {
            return refuse("Production request not found.");
        }
        if (existing.Status !== "Draft") {
            return refuse(`Only Draft requests can be deleted. Current status: ${existing.Status}`);
        }
        await (async () => {
            // Release any reservations
            for (const res of existing.ProductionReqLotReservations) {
                if (!res.IsReleased) {
                    const lot = await tx.inventoryLots.findUnique({ where: { LotId: res.LotId } });
                    const currentReserved = Number(lot?.ReservedQuantity || 0);
                    const toDeduct = Number(res.ReservedQuantity);
                    const safeReserved = Math.max(0, currentReserved - toDeduct);
                    await tx.inventoryLots.update({
                        where: { LotId: res.LotId },
                        data: { ReservedQuantity: safeReserved },
                    });
                }
            }
            await tx.productionReqLotReservations.deleteMany({ where: { ProdReqId: id } });
            await tx.productionRequests.delete({ where: { ProdReqId: id } });
        })();
        return { result: resourceResult({ success: true, message: "Production request deleted." }), audit: { module: "Production & Quality", action: "record.deleted", target: { type: "production-request", id: id, name: String(id) }, description: `${staff.name} deleted production request (${String(id)})` } };
    }, { module: "Production & Quality", action: "record.updated", target: { type: "operation", id: String(idInput), name: "deleteProductionRequest" }, description: "Validation refused for deleteProductionRequest", version: auditVersion([idInput]) });
}
