import { redirect } from "next/navigation";

/** Production Requests moved to Production Operations; keep old links (with their prefill) working. */
export default async function MovedNewProductionRequestPage({ searchParams }: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
} = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries((await searchParams) ?? {})) {
    if (typeof value === "string") query.set(key, value);
  }
  const qs = query.toString();
  redirect(`/production-operations/requests/new${qs ? `?${qs}` : ""}`);
}
