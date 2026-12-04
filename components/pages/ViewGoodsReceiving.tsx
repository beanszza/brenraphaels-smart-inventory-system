import type { ReactNode } from "react";
import { ReceivingFullPageProvider } from "@/components/receiving/ReceivingFullPageContext";

/** Goods Receiving: single unified header and Pending Receiving / Posted GRNs tabs live in GrnTab. */
export default function ViewGoodsReceiving({
  children,
}: {
  isAdmin?: boolean;
  children: ReactNode;
}) {
  return <ReceivingFullPageProvider header={null}>{children}</ReceivingFullPageProvider>;
}
