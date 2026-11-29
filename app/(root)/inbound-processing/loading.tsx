import ViewInboundProcessing from "@/components/pages/ViewInboundProcessing";
import { ReceivingSkeleton } from "@/components/receiving/ReceivingSkeleton";

export default function Loading() {
  return (
    <ViewInboundProcessing activeTab="stockin">
      <ReceivingSkeleton />
    </ViewInboundProcessing>
  );
}
