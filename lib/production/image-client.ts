import {
  confirmBatchImageUpload,
  confirmProductImageUpload,
  requestBatchImageUpload,
  requestProductImageUpload,
  resolveProductImage,
  resolveBatchImage,
  uploadBatchImageDirect,
  uploadProductImageDirect,
} from "@/app/actions/production/images";
import type { ImageVariant } from "@/lib/gateway/files";
import { FILE_PLACEHOLDER } from "@/lib/files";

function resolveImageContentType(file: File): string {
  let contentType = (file.type || "").toLowerCase().trim();
  if (contentType === "image/jpg") contentType = "image/jpeg";
  if (!contentType || contentType === "application/octet-stream") {
    const lower = (file.name || "").toLowerCase();
    if (lower.endsWith(".png")) contentType = "image/png";
    else if (lower.endsWith(".webp")) contentType = "image/webp";
    else contentType = "image/jpeg";
  }
  return contentType;
}

/**
 * Fast direct browser-to-storage upload for production images (batch proof / product photo):
 * 1. Mints a signed upload URL via a tiny JSON server action.
 * 2. PUTs the image bytes straight from the browser to object storage (single hop, no server proxy bottleneck).
 * 3. Confirms and links the file-storage UUID to the production record.
 * Falls back automatically to server-side uploadBatchImageDirect / uploadProductImageDirect if direct PUT fails (e.g. CORS).
 */
export async function uploadProductionImage(kind: "product" | "batch", id: number, file: File): Promise<string> {
  const filename = (file.name || (kind === "batch" ? "packaging-proof.jpg" : "product.jpg")).slice(0, 250);
  const contentType = resolveImageContentType(file);

  // Fast path: direct browser PUT to signed object-storage URL
  try {
    const req =
      kind === "batch"
        ? await requestBatchImageUpload(id, { filename, contentType, size: file.size })
        : await requestProductImageUpload(id, { filename, contentType, size: file.size });

    const reqData = req.success ? (req.data as { fileId?: string; uploadUrl?: string } | undefined) : undefined;
    if (reqData?.fileId && reqData.uploadUrl) {
      const putRes = await fetch(reqData.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": contentType },
        body: file,
        credentials: "omit",
      });

      if (putRes.ok) {
        let lastConfirmMsg = "";
        for (let attempt = 1; attempt <= 4; attempt++) {
          if (attempt > 1) {
            await new Promise((r) => setTimeout(r, attempt * 250));
          }
          const confirmed =
            kind === "batch"
              ? await confirmBatchImageUpload(id, reqData.fileId)
              : await confirmProductImageUpload(id, reqData.fileId);

          if (confirmed.success) {
            return reqData.fileId;
          }
          lastConfirmMsg = confirmed.message || "";
        }
        throw new Error(lastConfirmMsg || "Failed to confirm image with file storage.");
      }
    }
  } catch (directErr) {
    console.warn("Direct production image upload failed, falling back to server upload:", directErr);
  }

  // Reliable fallback via server action
  const formData = new FormData();
  formData.append("file", file);

  let lastError: Error | null = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res =
        kind === "batch"
          ? await uploadBatchImageDirect(id, formData)
          : await uploadProductImageDirect(id, formData);

      if (res.success && res.data?.fileId) {
        return res.data.fileId;
      }
      lastError = new Error(res.message || "Upload failed. Please try again.");
    } catch (err: any) {
      lastError = err instanceof Error ? err : new Error("Upload failed. Please try again.");
    }

    if (attempt < 2) {
      await new Promise((r) => setTimeout(r, 400));
    }
  }

  throw lastError || new Error("Upload failed. Please try again.");
}

export async function resolveProductionImage(kind: "product" | "batch", id: number, variant?: ImageVariant) {
  try {
    const result = await (kind === "product" ? resolveProductImage(id, variant) : resolveBatchImage(id, variant));
    return result.success ? (result.data.url as string) : FILE_PLACEHOLDER;
  } catch {
    return FILE_PLACEHOLDER;
  }
}
