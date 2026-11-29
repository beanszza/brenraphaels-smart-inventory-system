"use server";
import { auditVersion } from "@/lib/audit";

/* eslint-disable @typescript-eslint/no-explicit-any -- Retain existing transfer DTOs during migration. */
import { prisma } from "@/lib/prisma";
import { requireModule } from "@/lib/portal/staff";
import { resourceResult } from "@/lib/resources/result";
import { read, mutate, refuse, positiveId, validateInput, saved, safeIsoDate } from "@/lib/stock-transfer/operations";
import { ensureUbeJamHavaneroStock } from "@/lib/inventory/seed-stock";
import { resolveStaffName } from "@/lib/orders/dto";
import { isAdminStaff } from "@/lib/auth-roles";
import { FileError, linkSavedFile, requireFileRef, TRANSFER_BOOKING_PROOF } from "@/lib/files";
import { filesGateway } from "@/lib/gateway/files";

/** A transfer's proof is a file-storage id; base64, URLs and paths are refused. */
function proofFileId(...candidates: unknown[]): string | null {
  let found: string | null = null;
  for (const value of candidates) {
    let id: string | null;
    try {
      id = requireFileRef(value);
    } catch (error) {
      refuse(error instanceof FileError ? error.message : "Invalid attachment.");
    }
    found ??= id;
  }
  return found;
}

const TRANSFER_INCLUDE = {
  FinishedProducts: { include: { Items: true } },
  Locations_StockTransfers_SourceLocationIdToLocations: true,
  Locations_StockTransfers_DestLocationIdToLocations: true,
  StockTransferRequests: true,
};

function mapTransfer(t: any) {
  const unifiedNumber = t.StockTransferRequests?.RequestNumber || t.TransferNumber || "";
  return {
    transferId: t.TransferId,
    transferNumber: unifiedNumber,
    requestId: t.RequestId ?? null,
    requestNumber: t.StockTransferRequests?.RequestNumber ?? null,
    productId: t.ProductId,
    productName: t.FinishedProducts?.Items?.ItemName ?? "Unknown Product",
    variant: t.FinishedProducts?.Variant ?? "",
    sku: t.FinishedProducts?.Sku ?? "",
    sourceLocationId: t.SourceLocationId,
    sourceLocationName: t.Locations_StockTransfers_SourceLocationIdToLocations?.LocationName ?? "Commissary",
    destLocationId: t.DestLocationId,
    destLocationName: t.Locations_StockTransfers_DestLocationIdToLocations?.LocationName ?? "",
    transferQuantity: Number(t.TransferQuantity || 0),
    status: t.Status,
    scheduledDate: safeIsoDate(t.ScheduledDate),
    transferDate: safeIsoDate(t.TransferDate),
    dispatchedDate: safeIsoDate(t.DispatchedDate),
    receivedDate: safeIsoDate(t.ReceivedDate),
    driverName: t.DriverName ?? "",
    vehiclePlate: t.VehiclePlate ?? "",
    courierName: t.CourierName ?? "",
    proofOfReceipt: t.ProofOfReceipt ?? "",
    priority: t.Priority ?? "Normal",
    notes: t.Notes ?? "",
    receivedBy: resolveStaffName(t.ReceivedBy) || t.ReceivedBy || "",
    createdAt: safeIsoDate(t.CreatedAt) ?? safeIsoDate(t.TransferDate) ?? new Date().toISOString(),
  };
}

export async function listTransfers(query = "") {
  await requireModule("Stock Transfer");
  await ensureUbeJamHavaneroStock();
  return read(async () => {
    const searchParams = new URLSearchParams(query);
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1);
    const pageSize = Math.min(100, Math.max(1, parseInt(searchParams.get("pageSize") || "10", 10) || 10));
    const status = searchParams.get("status")?.trim() || "";
    const search = searchParams.get("search")?.trim() || "";

    const where: any = {};

    if (status && status !== "All") {
      where.Status = status;
    }

    if (search) {
      where.OR = [
        { TransferNumber: { contains: search, mode: "insensitive" } },
        { DriverName: { contains: search, mode: "insensitive" } },
        { VehiclePlate: { contains: search, mode: "insensitive" } },
        { CourierName: { contains: search, mode: "insensitive" } },
        {
          FinishedProducts: {
            Items: {
              ItemName: { contains: search, mode: "insensitive" },
            },
          },
        },
        {
          Locations_StockTransfers_DestLocationIdToLocations: {
            LocationName: { contains: search, mode: "insensitive" },
          },
        },
        {
          StockTransferRequests: {
            RequestNumber: { contains: search, mode: "insensitive" },
          },
        },
      ];
    }

    const [total, transfers] = await Promise.all([
      prisma.stockTransfers.count({ where }),
      prisma.stockTransfers.findMany({
        where,
        include: TRANSFER_INCLUDE,
        orderBy: { TransferId: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return resourceResult({
      success: true,
      data: transfers.map(mapTransfer),
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
      },
    });
  });
}

export async function getTransfer(idInput: number) {
  await requireModule("Stock Transfer");
  await ensureUbeJamHavaneroStock();
  return read(async () => {
    const transferId = positiveId(idInput);
    const transfer = await prisma.stockTransfers.findUnique({
      where: { TransferId: transferId },
      include: TRANSFER_INCLUDE,
    });
    if (!transfer) return refuse("Transfer not found.");
    return resourceResult({ success: true, data: mapTransfer(transfer) });
  });
}

export async function scheduleTransfer(body: any = {}) {
  await ensureUbeJamHavaneroStock();
  const staff = await requireModule("Stock Transfer");
  return mutate(staff, async (tx) => {
    if (isAdminStaff(staff)) {
      return refuse("Admin accounts have view and approval access only and cannot schedule stock transfers.");
    }
    validateInput(body);
    const {
      requestId,
      productId,
      transferQuantity,
      scheduledDate,
      driverName,
      vehiclePlate,
      courierName,
      proofOfReceipt,
      notes,
    } = body;

    if (!requestId || !productId || !transferQuantity || !scheduledDate) {
      return refuse("Request ID, Product, Quantity, and Scheduled Date are required.");
    }

    if (driverName !== undefined && driverName !== null && String(driverName).trim() !== "") {
      if (!/^[A-Za-zÀ-ÖØ-öø-ÿ\s'\-.]+$/.test(String(driverName).trim())) {
        return refuse("Driver name must contain only letters and valid name characters (no numbers).");
      }
    }

    if (vehiclePlate !== undefined && vehiclePlate !== null && String(vehiclePlate).trim() !== "") {
      if (!/^[A-Za-z0-9\s\-]{1,10}$/.test(String(vehiclePlate).trim())) {
        return refuse("Plate number must contain only letters, numbers, spaces, or dashes (max 10 characters).");
      }
    }

    let parsedNotes: any = null;
    if (notes && typeof notes === "string") {
      try {
        parsedNotes = JSON.parse(notes);
      } catch {
        parsedNotes = null;
      }
      if (parsedNotes && typeof parsedNotes === "object") {
        if (parsedNotes.driverContact && !/^09\d{9}$/.test(String(parsedNotes.driverContact).trim())) {
          return refuse("Driver contact number must be a valid 11-digit PH mobile number starting with 09.");
        }
        if (parsedNotes.bookingReference && !/^[A-Za-z0-9\-]{1,40}$/.test(String(parsedNotes.bookingReference).trim())) {
          return refuse("Booking reference must contain only letters, numbers, or dashes.");
        }
        if (parsedNotes.transferFee !== undefined && parsedNotes.transferFee !== null && parsedNotes.transferFee !== "") {
          const feeNum = Number(parsedNotes.transferFee);
          if (!Number.isFinite(feeNum) || feeNum < 0) {
            return refuse("Transfer fee must be a valid non-negative number.");
          }
        }
        if ("attachmentName" in parsedNotes && !parsedNotes.attachmentName) {
          return refuse("Proof of Booking / Transaction Receipt is required.");
        }
      }
    }

    // Every copy of the proof must be a file id, including the one kept in the notes JSON.
    const proofId = proofFileId(proofOfReceipt, parsedNotes?.attachmentFileId, parsedNotes?.attachmentData);

    const str = await tx.stockTransferRequests.findUnique({
      where: { RequestId: Number(requestId) },
      include: {
        StockTransferRequestItems: true,
      },
    });

    if (!str) {
      return refuse("Stock Transfer Request not found.");
    }

    if (str.Status !== "Approved" && str.Status !== "Scheduled") {
      return refuse(`Only Approved or Scheduled requests can be scheduled. Current request status is '${str.Status}'.`);
    }

    const requested = str.StockTransferRequestItems.filter((item) => item.ProductId === Number(productId));
    if (!requested.length) refuse("The product is not part of this request.");
    const scheduled = await tx.stockTransfers.aggregate({
      where: { RequestId: str.RequestId, ProductId: Number(productId), Status: { not: "Cancelled" } },
      _sum: { TransferQuantity: true },
    });
    const limit = requested.reduce((sum, item) => sum + Number(item.RequestedQuantity), 0);
    const alreadyScheduled = Number(scheduled._sum.TransferQuantity || 0);
    const requestedQty = Number(transferQuantity);

    if (alreadyScheduled + requestedQty > limit) {
      refuse("The quantity exceeds the unscheduled request quantity.");
    }

    // Identify Commissary source location
    const commissary = (await tx.locations.findFirst({
      where: {
        OR: [
          { LocationName: { contains: "Finished", mode: "insensitive" } },
          { LocationType: { contains: "Finished", mode: "insensitive" } },
          { IsSystemLocation: true },
          { LocationName: { contains: "Factory", mode: "insensitive" } },
          { LocationType: { contains: "Commissary", mode: "insensitive" } },
          { LocationName: { contains: "Commissary", mode: "insensitive" } },
          { LocationType: { contains: "Warehouse", mode: "insensitive" } },
          { LocationName: { contains: "Warehouse", mode: "insensitive" } },
        ],
      },
      orderBy: { LocationId: "asc" },
    })) || (await tx.locations.findFirst({ orderBy: { LocationId: "asc" } }));

    if (!commissary) {
      return refuse("Source commissary location not found.");
    }

    // Use the parent STR RequestNumber as the unified TransferNumber (no separate STF code)
    const transferNumber = str.RequestNumber || `STR-${new Date().getFullYear()}-${String(str.RequestId).padStart(4, "0")}`;

    const transfer = await tx.stockTransfers.create({
      data: {
        TransferNumber: transferNumber,
        RequestId: str.RequestId,
        ...(str.BranchRequestId ? { BranchRequestId: str.BranchRequestId } : {}),
        ProductId: Number(productId),
        SourceLocationId: commissary.LocationId,
        DestLocationId: str.ToLocationId,
        TransferQuantity: requestedQty,
        Status: "Scheduled",
        ScheduledDate: new Date(scheduledDate),
        TransferDate: new Date(),
        DriverName: driverName || null,
        VehiclePlate: vehiclePlate || null,
        CourierName: courierName || null,
        ProofOfReceipt: proofId,
        Priority: str.Priority,
        Notes: notes || null,
        CreatedBy: staff.username,
      },
      include: TRANSFER_INCLUDE,
    });

    // Update parent request status to "Scheduled"
    await tx.stockTransferRequests.update({
      where: { RequestId: str.RequestId },
      data: { Status: "Scheduled" },
    });

    return saved(
      staff,
      "stock-transfer",
      transfer.TransferId,
      transfer.TransferNumber || String(transfer.TransferId),
      "record.created",
      resourceResult({
        success: true,
        message: "Stock transfer scheduled successfully.",
        data: mapTransfer(transfer),
      }),
      () => linkSavedFile(filesGateway, staff, TRANSFER_BOOKING_PROOF, transfer.TransferId, proofId),
    );
  }, { module: "Stock Transfer", action: "record.updated", target: { type: "operation", id: "scheduleTransfer", name: "scheduleTransfer" }, description: "Validation refused for scheduleTransfer", version: auditVersion([body]) });
}
