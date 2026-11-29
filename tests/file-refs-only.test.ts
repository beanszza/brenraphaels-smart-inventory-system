import { beforeEach, describe, expect, it, vi } from "vitest";
import { FileError, linkSavedFile, requireFileRef, TRANSFER_BOOKING_PROOF } from "@/lib/files";
import type { FilesPort } from "@/lib/gateway/files";

// Pictures and documents live only in file storage: records may hold a file id and nothing else.

const ID = "3f2b8c1e-5a4d-4c6e-9b7a-1d2e3f4a5b6c";
const staff = { id: "ims-mgr-1", name: "Vince Neil", username: "2026-VM-007", email: "v@example.com" };

const state = vi.hoisted(() => ({
  photos: [] as { PhotoId: number; FileId: string }[],
  uploadFails: false,
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/portal/staff", () => ({ requireModule: async () => staff }));
vi.mock("@/lib/auth-roles", () => ({ isAdminStaff: () => false, isImsManager: () => true }));
vi.mock("@/lib/audit", () => ({ recordAudit: vi.fn(async () => {}), auditVersion: () => "v" }));
vi.mock("@/lib/inventory/write-off-notify", () => ({}));
vi.mock("@/lib/inventory/ensure-tables", () => ({ ensureStockWriteOffTables: async () => {} }));
vi.mock("@/lib/file-routes", () => ({
  writeOffPhotoTarget: {
    kind: "write-off-photo", entityType: "stock-write-off-photo", role: "evidence photo",
    exists: async (id: number) => state.photos.some((p) => p.PhotoId === id),
    current: async (id: number) => state.photos.find((p) => p.PhotoId === id)?.FileId ?? null,
    save: async (id: number, fileId: string) => { state.photos.find((p) => p.PhotoId === id)!.FileId = fileId; },
  },
}));
vi.mock("@/lib/gateway/files", () => ({
  filesGateway: {
    requestUpload: async () => {
      if (state.uploadFails) throw new Error("file storage unreachable");
      return { id: "3f2b8c1e-5a4d-4c6e-9b7a-1d2e3f4a5b6c", uploadUrl: "https://storage.test/put", uploadUrlExpiresInSeconds: 600 };
    },
    confirm: async (id: string) => ({ id, status: "active", visibility: "private", retentionType: "permanent" }),
    addLink: async () => {},
    removeLink: async () => {},
  },
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    stockWriteOffItems: { findUnique: async () => ({ WriteOffItemId: 1, _count: { StockWriteOffPhotos: 0 } }) },
    stockWriteOffPhotos: {
      create: async ({ data }: { data: { FileId: string } }) => {
        const row = { PhotoId: state.photos.length + 1, ...data };
        state.photos.push(row);
        return row;
      },
      update: async ({ where, data }: { where: { PhotoId: number }; data: { FileId: string } }) => {
        Object.assign(state.photos.find((p) => p.PhotoId === where.PhotoId)!, data);
      },
      delete: async ({ where }: { where: { PhotoId: number } }) => {
        state.photos = state.photos.filter((p) => p.PhotoId !== where.PhotoId);
      },
    },
  },
}));

beforeEach(() => {
  state.photos = [];
  state.uploadFails = false;
  vi.restoreAllMocks();
});

describe("requireFileRef", () => {
  it("accepts a file id and treats empty as no file", () => {
    expect(requireFileRef(ID)).toBe(ID);
    expect(requireFileRef(`  ${ID} `)).toBe(ID);
    expect(requireFileRef("")).toBeNull();
    expect(requireFileRef("   ")).toBeNull();
    expect(requireFileRef(null)).toBeNull();
    expect(requireFileRef(undefined)).toBeNull();
  });

  it.each([
    "data:image/png;base64,iVBORw0KGgo=",
    "https://example.com/photo.jpg",
    "/uploads/proof.jpg",
    "proof.jpg",
    123,
    {},
  ])("refuses %s", (value) => {
    expect(() => requireFileRef(value)).toThrow(FileError);
  });
});

describe("linkSavedFile", () => {
  it("links the file to its record, and does nothing without a file", async () => {
    const addLink = vi.fn(async () => {});
    const port = { addLink } as unknown as FilesPort;
    await linkSavedFile(port, staff, TRANSFER_BOOKING_PROOF, 9, ID);
    await linkSavedFile(port, staff, TRANSFER_BOOKING_PROOF, 9, null);
    expect(addLink).toHaveBeenCalledTimes(1);
    expect(addLink).toHaveBeenCalledWith(ID, { system: "IMS", entityType: "stock-transfer", entityId: "9", role: "booking proof" }, staff.id);
  });

  it("never fails the caller when file storage refuses the link", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const port = { addLink: async () => { throw new Error("down"); } } as unknown as FilesPort;
    await expect(linkSavedFile(port, staff, TRANSFER_BOOKING_PROOF, 9, ID)).resolves.toBeUndefined();
    expect(error).toHaveBeenCalled();
  });
});

describe("write-off evidence photos", () => {
  const photo = () => {
    const form = new FormData();
    form.append("file", new File([new Uint8Array([1, 2, 3])], "evidence.png", { type: "image/png" }));
    return form;
  };

  it("stores only the file id when file storage accepts the photo", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 200 }));
    const { uploadWriteOffPhotoDirect } = await import("@/app/actions/inventory/write-offs");
    const result = await uploadWriteOffPhotoDirect(1, photo());
    expect(result).toMatchObject({ success: true, data: { fileId: ID } });
    expect(state.photos).toEqual([expect.objectContaining({ FileId: ID })]);
  });

  it("saves nothing, and never base64, when file storage is unreachable", async () => {
    state.uploadFails = true;
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { uploadWriteOffPhotoDirect } = await import("@/app/actions/inventory/write-offs");
    const result = await uploadWriteOffPhotoDirect(1, photo());
    expect(result).toMatchObject({ success: false });
    expect(state.photos).toEqual([]);
  });
});
