import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export class SerializationConflictError extends Error {
  constructor(message = "Someone else just changed this record. Please refresh and try again.") {
    super(message);
    this.name = "SerializationConflictError";
    Object.setPrototypeOf(this, SerializationConflictError.prototype);
  }
}

export function isSerializationConflict(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = "code" in error ? (error as { code?: unknown }).code : undefined;
  return code === "P2034";
}

export async function withSerializableRetry<T>(
  work: (tx: Prisma.TransactionClient) => Promise<T>,
  options: { maxAttempts?: number; maxWait?: number; timeout?: number } = {},
): Promise<T> {
  const maxAttempts = options.maxAttempts ?? 4;
  const maxWait = options.maxWait ?? 15000;
  const timeout = options.timeout ?? 30000;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      return await prisma.$transaction(work, {
        isolationLevel: "Serializable",
        maxWait,
        timeout,
      });
    } catch (error) {
      if (!isSerializationConflict(error)) throw error;
      if (attempt === maxAttempts - 1) {
        throw new SerializationConflictError();
      }
      const backoffMs = 25 * Math.pow(2, attempt) + Math.floor(Math.random() * 40);
      await new Promise((resolve) => setTimeout(resolve, backoffMs));
    }
  }

  throw new SerializationConflictError();
}
