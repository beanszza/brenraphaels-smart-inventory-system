"use server";
import { auditVersion } from "@/lib/audit";

/* eslint-disable @typescript-eslint/no-explicit-any -- Retain existing transfer DTOs during migration. */
import { prisma } from "@/lib/prisma";
import { requireModule } from "@/lib/portal/staff";
import { resourceResult } from "@/lib/resources/result";
import { read, mutate, refuse, validateInput, saved, safeIsoDate } from "@/lib/stock-transfer/operations";
import { notifyApprovalRequested } from "@/lib/stock-transfer/notify";
import { formatEmailDate } from "@/lib/notifications/email-format";
import { ensureUbeJamHavaneroStock } from "@/lib/inventory/seed-stock";
import { resolveStaffName } from "@/lib/orders/dto";
import { isAdminStaff } from "@/lib/auth-roles";
import { getFutureDateError } from "@/lib/date-limits";
import { computeBranchRequestAllocation } from "@/lib/stock-transfer/branch-request-math";
import { ensureBranchRequestColumns } from "@/lib/stock-transfer/ensure-branch-request-tables";

export async function listRequests(query = "") {
  await requireModule("Stock Transfer");
  await ensureBranchRequestColumns();
  await ensureUbeJamHavaneroStock();
  return read(async () => {
    const searchParams = new URLSearchParams(query);
    const search = searchParams.get("search")?.trim() || "";
    const status = searchParams.get("status")?.trim() || "";
    const priority = searchParams.get("priority")?.trim() || "";
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1);
    const pageSize = Math.min(100, Math.max(1, parseInt(searchParams.get("pageSize") || "10", 10) || 10));

    const where: any = {};

    if (status && status !== "All") {
      where.Status = status;
    }

    if (priority && priority !== "All") {
      where.Priority = priority;
    }

    if (search) {
      where.OR = [
        { RequestNumber: { contains: search, mode: "insensitive" } },
        { RequestedBy: { contains: search, mode: "insensitive" } },
        { Reason: { contains: search, mode: "insensitive" } },
        { Locations: { LocationName: { contains: search, mode: "insensitive" } } },
      ];
    }

    const [total, requests] = await Promise.all([
      prisma.stockTransferRequests.count({ where }),
      prisma.stockTransferRequests.findMany({
        where,
        include: {
          Locations: true,
          BranchRequests: {
            select: {
              BranchRequestId: true,
              RequestNumber: true,
            },
          },
          StockTransferRequestItems: {
            include: {
              FinishedProducts: {
                include: { Items: true },
              },
            },
          },
          StockTransfers: {
            select: {
              TransferId: true,
              TransferNumber: true,
              ProductId: true,
              Status: true,
              TransferQuantity: true,
              ScheduledDate: true,
              DispatchedDate: true,
              DriverName: true,
              VehiclePlate: true,
              CourierName: true,
              ProofOfReceipt: true,
              Notes: true,
            },
          },
        },
        orderBy: { CreatedAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    const itemIds = requests
      .flatMap((r) => r.StockTransferRequestItems.map((i) => i.FinishedProducts?.ItemId))
      .filter(Boolean) as number[];

    const activeLots = itemIds.length > 0
      ? await prisma.inventoryLots.findMany({
          where: {
            ItemId: { in: itemIds },
            Status: { in: ["Active", "Available"] },
            QuantityRemaining: { gt: 0 },
            OR: [{ ExpiryDate: null }, { ExpiryDate: { gt: new Date() } }],
          },
          orderBy: [{ ExpiryDate: "asc" }, { LotId: "asc" }],
        })
      : [];

    const lotsByItem: Record<number, typeof activeLots> = {};
    for (const lot of activeLots) {
      if (!lotsByItem[lot.ItemId]) lotsByItem[lot.ItemId] = [];
      lotsByItem[lot.ItemId].push(lot);
    }

    const knownStaffList = await prisma.knownStaff
      .findMany({ select: { StaffId: true, Username: true, Name: true } })
      .catch(() => []);
    const nameMap = new Map<string, string>();
    for (const s of knownStaffList) {
      if (s.StaffId && s.Name) nameMap.set(s.StaffId.trim(), s.Name.trim());
      if (s.Username && s.Name) nameMap.set(s.Username.trim(), s.Name.trim());
    }
    const resolveName = (u: string | null | undefined): string => {
      if (!u) return "";
      const t = u.trim();
      return nameMap.get(t) || resolveStaffName(t) || t;
    };

    const data = requests.map((req) => {
      const nonCancelledTransfers = (req.StockTransfers || []).filter((st) => st.Status !== "Cancelled");
      const hasScheduledTransfer = nonCancelledTransfers.some((st) => st.Status === "Scheduled");
      const hasDispatchedTransfer = nonCancelledTransfers.some((st) => st.Status === "Dispatched" || st.Status === "In Transit");
      const allCompleted =
        nonCancelledTransfers.length > 0 &&
        nonCancelledTransfers.every((st) => st.Status === "Completed" || st.Status === "Received");

      let effectiveStatus = req.Status;
      if (allCompleted) {
        effectiveStatus = "Completed";
      } else if (req.Status === "Approved" && hasScheduledTransfer) {
        effectiveStatus = "Scheduled";
      } else if ((req.Status === "Scheduled" || req.Status === "Approved") && hasDispatchedTransfer && !hasScheduledTransfer) {
        effectiveStatus = "Dispatched";
      }

      return {
        requestId: req.RequestId,
        requestNumber: req.RequestNumber,
        branchRequestId: req.BranchRequestId ?? null,
        branchRequestNumber: req.BranchRequests?.RequestNumber ?? null,
        toLocationId: req.ToLocationId,
        toLocationName: req.Locations?.LocationName || "",
        requestedBy: resolveName(req.RequestedBy),
        requestDate: safeIsoDate(req.RequestDate) || new Date().toISOString(),
        requiredDate: safeIsoDate(req.RequiredDate) || new Date().toISOString(),
        priority: req.Priority,
        reason: req.Reason || "",
        status: effectiveStatus,
        adminNotes: req.AdminNotes || "",
        reviewedBy: req.ReviewedBy ? resolveName(req.ReviewedBy) : null,
        reviewedAt: safeIsoDate(req.ReviewedAt),
        createdAt: safeIsoDate(req.CreatedAt) || new Date().toISOString(),
        items: req.StockTransferRequestItems.map((item) => {
          let avail = Number(item.AvailableQuantity);
          let isInsuff = item.IsInsufficient;
          const rawSuggested = Array.isArray(item.SuggestedLots) ? (item.SuggestedLots as any[]) : [];
          const suggestedLots = rawSuggested.filter(
            (sl) => sl && (sl.qty === undefined || Number(sl.qty) > 0)
          );

          const matchingLots = item.FinishedProducts?.ItemId ? lotsByItem[item.FinishedProducts.ItemId] || [] : [];
          const totalLotsAvail = matchingLots.reduce(
            (sum, l) => sum + Math.max(0, Number(l.QuantityRemaining) - Number(l.ReservedQuantity || 0)),
            0
          );

          if (totalLotsAvail > 0) {
            avail = totalLotsAvail;
            isInsuff = avail < Number(item.RequestedQuantity);
            if (suggestedLots.length === 0) {
              let remainingToAlloc = Number(item.RequestedQuantity || 0);
              for (const l of matchingLots) {
                const rem = Math.max(0, Number(l.QuantityRemaining) - Number(l.ReservedQuantity || 0));
                if (rem <= 0) continue;
                if (remainingToAlloc <= 0) break;
                const alloc = Math.min(rem, remainingToAlloc);
                suggestedLots.push({
                  lotId: l.LotId,
                  lotCode: (l.LotCode || "").replace(/^FG-/i, ""),
                  expiryDate: safeIsoDate(l.ExpiryDate),
                  qty: alloc,
                });
                remainingToAlloc -= alloc;
              }
            }
          }

          return {
            requestItemId: item.RequestItemId,
            productId: item.ProductId,
            productName: item.FinishedProducts?.Items?.ItemName || "Unknown Product",
            variant: item.FinishedProducts?.Variant || "",
            sku: item.FinishedProducts?.Sku || "",
            requestedQuantity: Number(item.RequestedQuantity),
            availableQuantity: avail,
            isInsufficient: isInsuff,
            suggestedLots,
            notes: item.Notes || "",
          };
        }),
        transfers: (req.StockTransfers || []).map((st) => ({
          transferId: st.TransferId,
          transferNumber: req.RequestNumber || st.TransferNumber || "",
          productId: st.ProductId,
          status: st.Status,
          transferQuantity: Number(st.TransferQuantity || 0),
          scheduledDate: safeIsoDate(st.ScheduledDate),
          dispatchedDate: safeIsoDate(st.DispatchedDate),
          driverName: st.DriverName || null,
          vehiclePlate: st.VehiclePlate || null,
          courierName: st.CourierName || null,
          proofOfReceipt: (st as any).ProofOfReceipt || null,
          notes: st.Notes || null,
        })),
      };
    });

    return resourceResult({
      success: true,
      data,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
      },
    });
  });
}

export async function getNextRequestNumber() {
  await requireModule("Stock Transfer");
  return read(async () => {
    const year = new Date().getFullYear();
    const seq = await prisma.documentSequences.findUnique({
      where: { DocType_Year: { DocType: "STR", Year: year } },
    });
    const lastRequest = await prisma.stockTransferRequests
      .findFirst({
        where: { RequestNumber: { startsWith: `STR-${year}-` } },
        orderBy: { RequestNumber: "desc" },
        select: { RequestNumber: true },
      })
      .catch(() => null);
    let maxExisting = seq ? Number(seq.LastNumber) : 0;
    if (lastRequest?.RequestNumber) {
      const parsed = parseInt(lastRequest.RequestNumber.split("-")[2], 10);
      if (!isNaN(parsed) && parsed > maxExisting) {
        maxExisting = parsed;
      }
    }
    const nextSeq = maxExisting + 1;
    return resourceResult({
      success: true,
      data: `STR-${year}-${String(nextSeq).padStart(4, "0")}`,
    });
  });
}

export async function createRequest(body: any = {}) {
  await ensureBranchRequestColumns();
  await ensureUbeJamHavaneroStock();
  const staff = await requireModule("Stock Transfer");
  return mutate(staff, async (tx) => {
    if (isAdminStaff(staff)) {
      return refuse("Admin accounts have view and approval access only and cannot create stock transfer requests.");
    }
    validateInput(body);
    const { toLocationId, requiredDate, priority = "Normal", reason, items, branchRequestId } = body;

    if (!toLocationId || !items || !Array.isArray(items) || items.length === 0) {
      return refuse("Destination location and at least one item are required.");
    }

    if (!requiredDate) {
      return refuse("Required Date is required.");
    }

    const dateErr = getFutureDateError(String(requiredDate).split("T")[0], "Required date");
    if (dateErr) {
      return refuse(dateErr);
    }

    const seenProductIds = new Set<number>();
    for (const itm of items) {
      const pid = Number(itm.productId);
      if (seenProductIds.has(pid)) {
        return refuse("Duplicate products are not allowed in the same stock transfer request.");
      }
      seenProductIds.add(pid);
    }

    // Optional link to an approved POS Branch Stock Request: validate remaining allocatable qty
    let linkedBranchRequestId: number | null = null;
    if (branchRequestId !== undefined && branchRequestId !== null && branchRequestId !== "") {
      const parsedBrId = Number(branchRequestId);
      if (!Number.isSafeInteger(parsedBrId) || parsedBrId <= 0) {
        return refuse("Invalid branch stock request reference.");
      }

      const branchReq = await tx.branchRequests.findUnique({
        where: { BranchRequestId: parsedBrId },
        include: {
          BranchRequestItems: true,
          StockTransferRequests: {
            include: {
              StockTransferRequestItems: true,
              StockTransfers: true,
            },
          },
        },
      });

      if (!branchReq) {
        return refuse("Linked branch stock request not found.");
      }
      if (
        branchReq.Status === "Submitted" ||
        branchReq.Status === "Pending" ||
        branchReq.Status === "Rejected" ||
        branchReq.Status === "Cancelled"
      ) {
        return refuse(`Branch stock request ${branchReq.RequestNumber} is not approved for transfer.`);
      }
      if (Number(toLocationId) !== branchReq.BranchId) {
        const destLocation = await tx.locations.findUnique({
          where: { LocationId: Number(toLocationId) },
        });
        const namesMatch =
          Boolean(destLocation?.LocationName) &&
          Boolean(branchReq.BranchName) &&
          destLocation!.LocationName.trim().toLowerCase() === branchReq.BranchName!.trim().toLowerCase();
        if (!namesMatch) {
          return refuse("Destination branch must match the linked branch stock request.");
        }
        // Self-heal historical BranchRequests whose BranchId collided with a system/factory location
        await tx.branchRequests.update({
          where: { BranchRequestId: parsedBrId },
          data: { BranchId: destLocation!.LocationId },
        });
      }

      const alloc = computeBranchRequestAllocation(
        branchReq.Status,
        branchReq.BranchRequestItems,
        branchReq.StockTransferRequests
      );
      const remainingByProd = new Map(alloc.items.map((a) => [a.productId, a.remainingQuantity]));

      for (const itm of items) {
        const pid = Number(itm.productId);
        const qty = Number(itm.requestedQuantity);
        const rem = remainingByProd.get(pid);
        if (rem === undefined) {
          return refuse(`Selected product is not part of branch stock request ${branchReq.RequestNumber}.`);
        }
        if (qty > rem) {
          return refuse(
            `Requested quantity (${qty}) exceeds remaining approved quantity (${rem}) for branch stock request ${branchReq.RequestNumber}.`
          );
        }
      }

      linkedBranchRequestId = parsedBrId;
    }

    // Identify Commissary source locations
    const commissaryLocations = await tx.locations.findMany({
      where: {
        OR: [
          { LocationName: { contains: "Finished", mode: "insensitive" } },
          { LocationType: { contains: "Finished", mode: "insensitive" } },
          { LocationName: { contains: "Commissary", mode: "insensitive" } },
          { LocationType: { contains: "Commissary", mode: "insensitive" } },
          { LocationName: { contains: "Warehouse", mode: "insensitive" } },
          { LocationType: { contains: "Warehouse", mode: "insensitive" } },
          { LocationName: { contains: "Factory", mode: "insensitive" } },
          { IsSystemLocation: true },
        ],
        NOT: [
          { LocationType: { in: ["Branch", "Bazaar", "In Transit", "Disposal", "Quarantine"] } },
          { LocationName: { contains: "Branch", mode: "insensitive" } },
          { LocationName: { contains: "Bazaar", mode: "insensitive" } },
          { LocationName: { contains: "Transit", mode: "insensitive" } },
        ],
      },
      select: { LocationId: true },
    });
    const commissaryIds = commissaryLocations.map((l) => l.LocationId);

    // Process items and check availability + FEFO lots
    const preparedItems = await Promise.all(
      items.map(async (itm: { productId: number; requestedQuantity: number; notes?: string }) => {
        const qty = Number(itm.requestedQuantity);
        if (isNaN(qty) || qty <= 0) {
          throw new Error("Item quantity must be greater than zero.");
        }

        const product = await tx.finishedProducts.findUnique({
          where: { ProductId: itm.productId },
          include: { Items: true },
        });

        if (!product) {
          throw new Error(`Finished product with ID ${itm.productId} not found.`);
        }

        // Available lots in commissary
        let availableQty = 0;
        const suggestedLots: Array<{ lotId: number; lotCode: string; expiryDate: string | null; qty: number }> = [];

        let lots = await tx.inventoryLots.findMany({
          where: {
            ItemId: product.ItemId,
            ProductionBatches: {
              some: { ProductId: product.ProductId },
            },
            ...(commissaryIds.length > 0 ? { LocationId: { in: commissaryIds } } : {}),
            OR: [{ ExpiryDate: null }, { ExpiryDate: { gt: new Date() } }],
            Status: { in: ["Active", "Available"] },
            QuantityRemaining: { gt: 0 },
          },
          orderBy: [{ ExpiryDate: "asc" }, { LotId: "asc" }],
        });

        if (lots.length === 0) {
          lots = await tx.inventoryLots.findMany({
            where: {
              ItemId: product.ItemId,
              ProductionBatches: {
                some: { ProductId: product.ProductId },
              },
              OR: [{ ExpiryDate: null }, { ExpiryDate: { gt: new Date() } }],
              Status: { in: ["Active", "Available"] },
              QuantityRemaining: { gt: 0 },
            },
            orderBy: [{ ExpiryDate: "asc" }, { LotId: "asc" }],
          });
        }

        if (lots.length === 0) {
          lots = await tx.inventoryLots.findMany({
            where: {
              ItemId: product.ItemId,
              ...(commissaryIds.length > 0 ? { LocationId: { in: commissaryIds } } : {}),
              OR: [{ ExpiryDate: null }, { ExpiryDate: { gt: new Date() } }],
              Status: { in: ["Active", "Available"] },
              QuantityRemaining: { gt: 0 },
            },
            orderBy: [{ ExpiryDate: "asc" }, { LotId: "asc" }],
          });
        }

        if (lots.length === 0) {
          lots = await tx.inventoryLots.findMany({
            where: {
              ItemId: product.ItemId,
              OR: [{ ExpiryDate: null }, { ExpiryDate: { gt: new Date() } }],
              Status: { in: ["Active", "Available"] },
              QuantityRemaining: { gt: 0 },
            },
            orderBy: [{ ExpiryDate: "asc" }, { LotId: "asc" }],
          });
        }

        let remainingToAllocate = qty;
        for (const lot of lots) {
          if (lot.ExpiryDate && new Date(lot.ExpiryDate).getTime() <= Date.now()) {
            continue;
          }
          const rem = Math.max(0, Number(lot.QuantityRemaining) - Number(lot.ReservedQuantity || 0));
          availableQty += rem;

          if (remainingToAllocate > 0 && rem > 0) {
            const alloc = Math.min(rem, remainingToAllocate);
            suggestedLots.push({
              lotId: lot.LotId,
              lotCode: (lot.LotCode || "").replace(/^FG-/i, ""),
              expiryDate: lot.ExpiryDate?.toISOString() || null,
              qty: alloc,
            });
            remainingToAllocate -= alloc;
          }
        }

        const isInsufficient = availableQty < qty;

        return {
          productId: itm.productId,
          requestedQuantity: qty,
          availableQuantity: availableQty,
          suggestedLots,
          isInsufficient,
          notes: itm.notes || null,
        };
      })
    );

    const shortageItem = preparedItems.find((itm) => itm.isInsufficient);
    if (shortageItem) {
      return refuse(
        `Requested quantity (${shortageItem.requestedQuantity}) exceeds available commissary stock (${shortageItem.availableQuantity}).`
      );
    }

    // Generate Request Number (STR-YYYY-XXXX), avoiding duplications
    const year = new Date().getFullYear();
    let requestNumber = typeof body.requestNumber === "string" && body.requestNumber.trim().startsWith("STR-")
      ? body.requestNumber.trim()
      : null;

    if (requestNumber) {
      const exists = await tx.stockTransferRequests.findUnique({
        where: { RequestNumber: requestNumber },
      });
      if (exists) {
        requestNumber = null;
      }
    }

    if (!requestNumber) {
      const seq = await tx.documentSequences.upsert({
        where: { DocType_Year: { DocType: "STR", Year: year } },
        update: { LastNumber: { increment: 1 } },
        create: { DocType: "STR", Year: year, LastNumber: 1 },
      });
      requestNumber = `STR-${year}-${String(seq.LastNumber).padStart(4, "0")}`;
    } else {
      const parts = requestNumber.split("-");
      const numPart = parseInt(parts[2], 10);
      if (!isNaN(numPart)) {
        const currentSeq = await tx.documentSequences.findUnique({
          where: { DocType_Year: { DocType: "STR", Year: year } },
        });
        const prevMax = currentSeq ? Number(currentSeq.LastNumber) : 0;
        const nextMax = Math.max(prevMax, numPart, 1);
        await tx.documentSequences.upsert({
          where: { DocType_Year: { DocType: "STR", Year: year } },
          update: { LastNumber: { set: nextMax } },
          create: { DocType: "STR", Year: year, LastNumber: nextMax },
        });
      }
    }

    // Create record with items
    const createdRequest = await tx.stockTransferRequests.create({
      data: {
        RequestNumber: requestNumber,
        ToLocationId: Number(toLocationId),
        ...(linkedBranchRequestId ? { BranchRequestId: linkedBranchRequestId } : {}),
        RequestedBy: staff.username,
        RequestDate: new Date(),
        RequiredDate: new Date(requiredDate),
        Priority: priority,
        Reason: reason || null,
        Status: "Pending Approval",
        StockTransferRequestItems: {
          create: preparedItems.map((pi) => ({
            ProductId: pi.productId,
            RequestedQuantity: pi.requestedQuantity,
            AvailableQuantity: pi.availableQuantity,
            SuggestedLots: pi.suggestedLots,
            IsInsufficient: pi.isInsufficient,
            Notes: pi.notes,
          })),
        },
      },
      include: {
        Locations: true,
        StockTransferRequestItems: {
          include: {
            FinishedProducts: {
              include: { Items: true },
            },
          },
        },
      },
    });

    // Reserve lots for this request so other transfers or kitchen batches cannot take them
    for (const pi of preparedItems) {
      if (pi.suggestedLots && Array.isArray(pi.suggestedLots)) {
        for (const sLot of pi.suggestedLots) {
          if (sLot.lotId && sLot.qty > 0) {
            await tx.inventoryLots.update({
              where: { LotId: sLot.lotId },
              data: {
                ReservedQuantity: { increment: sLot.qty },
              },
            });
          }
        }
      }
    }

    return saved(
      staff,
      "stock-transfer-request",
      createdRequest.RequestId,
      createdRequest.RequestNumber || String(createdRequest.RequestId),
      "stock_transfer.requested",
      resourceResult({
        success: true,
        message: "Stock transfer request created successfully.",
        data: {
          requestId: createdRequest.RequestId,
          requestNumber: createdRequest.RequestNumber,
          status: createdRequest.Status,
        },
      }),
      () =>
        notifyApprovalRequested(staff, createdRequest.RequestNumber, {
          fields: [
            { label: "Destination", value: createdRequest.Locations?.LocationName },
            { label: "Priority", value: createdRequest.Priority },
            { label: "Required date", value: formatEmailDate(createdRequest.RequiredDate) },
            { label: "Reason", value: createdRequest.Reason },
          ],
          items: Array.isArray(createdRequest.StockTransferRequestItems)
            ? createdRequest.StockTransferRequestItems.map((item) => ({
                name: [item.FinishedProducts?.Items?.ItemName, item.FinishedProducts?.Variant]
                  .filter(Boolean)
                  .join(" — ") || `Product #${item.ProductId}`,
                quantity: Number(item.RequestedQuantity),
              }))
            : [],
        })
    );
  }, { module: "Stock Transfer", action: "stock_transfer.requested", target: { type: "operation", id: "createRequest", name: "createRequest" }, description: "Validation refused for createRequest", version: auditVersion([body]) });
}
