import {
  confirmTransferAttachmentUpload,
  requestTransferAttachmentUpload,
  uploadTransferAttachmentDirect,
} from "@/app/actions/stock-transfer/transfer-files";

export interface FastUploadResult {
  fileId: string;
  filename: string;
}

/**
 * Fast file-storage upload for stock transfer proofs:
 * 1. Requests a signed upload URL via a tiny JSON server action.
 * 2. PUTs the file bytes directly from the browser to object storage (single hop, no server-action payload bottleneck).
 * 3. Confirms the file with the file gateway so it becomes active in file storage.
 * Falls back automatically to server-side uploadTransferAttachmentDirect if direct browser PUT fails (e.g. CORS).
 */
export async function uploadTransferAttachmentFast(file: File): Promise<FastUploadResult> {
  try {
    const req = await requestTransferAttachmentUpload({
      filename: file.name || "transfer-document",
      contentType: file.type || "",
      size: file.size,
    });

    if (req.success && req.data?.fileId && req.data?.uploadUrl) {
      const { fileId, uploadUrl, contentType, filename } = req.data;
      const putRes = await fetch(uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": contentType },
        body: file,
        credentials: "omit",
      });

      if (putRes.ok) {
        const confirmed = await confirmTransferAttachmentUpload(fileId);
        if (confirmed.success && confirmed.data?.fileId) {
          return { fileId: confirmed.data.fileId, filename };
        }
        throw new Error(confirmed.message || "Failed to confirm uploaded file in storage.");
      }
    }
  } catch (directErr) {
    console.warn("Direct browser upload failed, falling back to server upload:", directErr);
  }

  // Reliable fallback via server action
  const fd = new FormData();
  fd.append("file", file);
  const fallback = await uploadTransferAttachmentDirect(fd);
  if (!fallback.success || !fallback.data?.fileId) {
    throw new Error(fallback.message || "Failed to upload file to file storage.");
  }
  return {
    fileId: fallback.data.fileId,
    filename: fallback.data.filename || file.name,
  };
}
