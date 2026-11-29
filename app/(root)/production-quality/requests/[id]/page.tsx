import { redirect } from "next/navigation";

/** Production Requests moved to Production Operations; keep old links working. */
export default async function MovedProductionRequestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/production-operations/requests/${encodeURIComponent(id)}`);
}
