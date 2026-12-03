"use client";

import { StatusTabs } from "@/components/shared/StatusTabs";
import { useRouter } from "next/navigation";
import React, { useState, useEffect, useMemo } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/shared/PageHeader";
import { PRTab } from "@/components/orders-procurement/pr/PRTab";
import { CreatePRForm } from "@/components/orders-procurement/pr/CreatePRForm";
import { PRDetailsView } from "@/components/orders-procurement/pr/PRDetailsModal";
import { PRActionModal, type PRActionType } from "@/components/orders-procurement/pr/PRActionModal";
import { POTab, mapPO } from "@/components/orders-procurement/po/POTab";
import { CreatePOForm } from "@/components/orders-procurement/po/CreatePOModal";
import { PODetailsView } from "@/components/orders-procurement/po/PODetailsModal";
import { POApprovalView } from "@/components/orders-procurement/po/POApprovalModal";
import { POActionModal, type POActionType } from "@/components/orders-procurement/po/POActionModal";
import { downloadPurchaseOrderPdf } from "@/components/orders-procurement/po/downloadPurchaseOrderPdf";
import { DeliveryTab } from "@/components/orders-procurement/delivery/DeliveryTab";
import { CreateDeliveryForm } from "@/components/orders-procurement/delivery/CreateDeliveryModal";
import { DeliveryDetailsView } from "@/components/orders-procurement/delivery/DeliveryDetailsModal";
import { MarkArrivedView } from "@/components/orders-procurement/delivery/MarkArrivedModal";
import { CancelDeliveryModal } from "@/components/orders-procurement/delivery/CancelDeliveryModal";
import { procurement } from "@/lib/orders/client";
import { useStaff } from "@/context/StaffContext";
import { isAdminStaff } from "@/lib/auth-roles";

import type { PurchaseRequisition, PurchaseOrderPO, Delivery } from "@/components/orders-procurement/types";

export default function OrdersProcurementPage({
  data,
}: {
  data: { requisitions: PurchaseRequisition[]; orders: PurchaseOrderPO[]; deliveries: Delivery[] };
}) {
  const router = useRouter();
  const staff = useStaff();
  const isAdmin = isAdminStaff(staff);
  const [mainTab, setMainTab] = useState<"pr" | "po" | "delivery">("pr");

  // Full-page Purchase Requisition form state (create / edit / prefill)
  const [prFormState, setPrFormState] = useState<{
    isEdit: boolean;
    initialData?: PurchaseRequisition;
  } | null>(null);

  // Full-page Purchase Requisition view state (all PR sub-tabs)
  const [viewingPrId, setViewingPrId] = useState<number | null>(null);
  const [prActionModal, setPrActionModal] = useState<{
    pr: PurchaseRequisition;
    type: PRActionType;
  } | null>(null);

  // Optimistic PO overrides so newly created or confirmed POs appear immediately across PO & Delivery before router.refresh() finishes
  const [recentOrderOverrides, setRecentOrderOverrides] = useState<Record<number, PurchaseOrderPO>>({});

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRecentOrderOverrides({});
  }, [data.orders]);

  const mergedOrders = useMemo(() => {
    const overrideEntries = Object.values(recentOrderOverrides);
    if (overrideEntries.length === 0) return data.orders;
    const baseById = new Map<number, PurchaseOrderPO>();
    for (const o of data.orders) baseById.set(o.poId, o);
    for (const ov of overrideEntries) {
      baseById.set(ov.poId, mapPO(ov as unknown as Record<string, unknown>));
    }
    return Array.from(baseById.values());
  }, [data.orders, recentOrderOverrides]);

  const recordOrderOverride = (po?: PurchaseOrderPO | null) => {
    if (!po || !po.poId) return;
    const normalized = mapPO(po as unknown as Record<string, unknown>);
    setRecentOrderOverrides((prev) => ({ ...prev, [normalized.poId]: normalized }));
  };

  // Full-page Delivery states
  const [showCreateDelivery, setShowCreateDelivery] = useState(false);
  const [viewingDeliveryId, setViewingDeliveryId] = useState<number | null>(null);
  const [arrivingDeliveryState, setArrivingDeliveryState] = useState<{
    deliveryId: number;
    returnToDetails: boolean;
  } | null>(null);
  const [cancellingDelivery, setCancellingDelivery] = useState<Delivery | null>(null);

  // Check for prefilled PR data from Inventory "Order Now" or Production Shortfall
  useEffect(() => {
    const rawPrefill = sessionStorage.getItem("prefill_pr");
    if (rawPrefill) {
      try {
        const parsed = JSON.parse(rawPrefill);
        sessionStorage.removeItem("prefill_pr");
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setMainTab("pr");
        setPrFormState({ isEdit: false, initialData: parsed as PurchaseRequisition });
      } catch (e) {
        console.error("Failed to parse prefill_pr:", e);
      }
    }
  }, []);

  // Cross-tab & Full-page PO states (matching PR & Delivery full-page pattern)
  const [createPOFromPR, setCreatePOFromPR] = useState<number | undefined>(undefined);
  const [showCreatePO, setShowCreatePO] = useState(false);
  const [editingPO, setEditingPO] = useState<PurchaseOrderPO | null>(null);
  const [viewingPoId, setViewingPoId] = useState<number | null>(null);
  const [approvingPO, setApprovingPO] = useState<PurchaseOrderPO | null>(null);
  const [poActionModal, setPoActionModal] = useState<{
    po: PurchaseOrderPO;
    type: POActionType;
  } | null>(null);
  const [deliveryFromPO, setDeliveryFromPO] = useState<PurchaseOrderPO | null>(null);

  const handleCreatePoFromPR = (prId: number) => {
    setViewingPrId(null);
    setCreatePOFromPR(prId);
    setEditingPO(null);
    setShowCreatePO(true);
    setMainTab("po");
  };

  const handlePoStatusUpdate = async (poId: number, status: string, adminNotes?: string) => {
    await procurement.setOrderStatus(poId, {
      status,
      adminNotes: adminNotes || null,
    });
    toast.success("Purchase order updated successfully.");
    setViewingPoId(null);
    router.refresh();
  };

  const handlePrStatusUpdate = async (prId: number, status: string, notes?: string) => {
    await procurement.setRequisitionStatus(prId, {
      status,
      adminNotes: notes || null,
    });
    toast.success("Status updated successfully.");
    setViewingPrId(null);
    router.refresh();
  };

  const resolvePoTotalAmount = (delivery: Delivery | null): number | null => {
    if (!delivery) return null;
    const matched = mergedOrders.find(
      (o) =>
        (delivery.poId && o.poId === delivery.poId) ||
        (delivery.poNumber && o.poNumber === delivery.poNumber)
    );
    return matched ? Number(matched.totalAmount ?? 0) : null;
  };

  const viewingPR = viewingPrId
    ? data.requisitions.find((r) => r.prId === viewingPrId) ?? null
    : null;

  if (viewingPR) {
    return (
      <div className="page-container px-4 sm:px-8 w-full min-h-full animate-page-in">
        <PRDetailsView
          embedded
          pr={viewingPR}
          isAdmin={isAdmin}
          onClose={() => setViewingPrId(null)}
          onApprove={(pr) => setPrActionModal({ pr, type: "approve" })}
          onReject={(pr) => setPrActionModal({ pr, type: "reject" })}
          onReturn={(pr) => setPrActionModal({ pr, type: "return" })}
          onCancel={(pr) => setPrActionModal({ pr, type: "cancel" })}
          onCreatePo={(pr) => handleCreatePoFromPR(pr.prId)}
        />

        {prActionModal && (
          <PRActionModal
            actionType={prActionModal.type}
            prNumber={prActionModal.pr.prNumber}
            onClose={() => setPrActionModal(null)}
            onConfirm={async (notes) => {
              const { pr, type } = prActionModal;
              if (type === "approve") {
                await handlePrStatusUpdate(pr.prId, "Approved", notes);
              } else if (type === "reject") {
                await handlePrStatusUpdate(pr.prId, "Rejected", notes);
              } else if (type === "return") {
                await handlePrStatusUpdate(pr.prId, "Returned", notes);
              } else if (type === "cancel") {
                await handlePrStatusUpdate(pr.prId, "Cancelled", notes);
              }
            }}
          />
        )}
      </div>
    );
  }

  if (prFormState) {
    return (
      <div className="page-container px-4 sm:px-8 w-full min-h-full animate-page-in">
        <CreatePRForm
          key={prFormState.initialData?.prId ?? "new"}
          embedded
          isEdit={prFormState.isEdit}
          initialData={prFormState.initialData}
          onClose={() => setPrFormState(null)}
          onSuccess={() => {
            setPrFormState(null);
            toast.success("Purchase requisition saved successfully.");
            router.refresh();
          }}
        />
      </div>
    );
  }

  if (showCreatePO || editingPO) {
    const isEditPo = !!editingPO;
    return (
      <div className="page-container px-4 sm:px-8 w-full min-h-full animate-page-in">
        <CreatePOForm
          embedded
          isEdit={isEditPo}
          initialPo={editingPO}
          initialPrId={isEditPo ? undefined : createPOFromPR}
          initialRequisitions={data.requisitions}
          initialOrders={mergedOrders}
          onClose={() => {
            setShowCreatePO(false);
            setEditingPO(null);
            setCreatePOFromPR(undefined);
          }}
          onDraftDiscarded={(poNumber) => {
            setShowCreatePO(false);
            setEditingPO(null);
            setCreatePOFromPR(undefined);
            router.refresh();
            if (poNumber) {
              toast.info(`${poNumber} was not sent. You can create and send it again.`);
            }
          }}
          onSuccess={(created) => {
            recordOrderOverride(created);
            setShowCreatePO(false);
            setEditingPO(null);
            setCreatePOFromPR(undefined);
            toast.success(
              created?.poNumber
                ? created.emailConfirmed === false
                  ? `${created.poNumber} saved in Pending Approval — open it to confirm Gmail send before approving.`
                  : `${created.poNumber} marked as sent — awaiting supplier confirmation.`
                : "Purchase order saved successfully."
            );
            router.refresh();
          }}
        />
      </div>
    );
  }

  // Full-page Supplier Confirmation view for PO
  if (approvingPO) {
    return (
      <div className="page-container px-4 sm:px-8 w-full min-h-full animate-page-in">
        <POApprovalView
          embedded
          po={approvingPO}
          onClose={() => setApprovingPO(null)}
          onSuccess={(updated) => {
            recordOrderOverride({ ...updated, status: "Approved", hasRemainingToSchedule: true });
            setApprovingPO(null);
            setViewingPoId(updated.poId);
            toast.success(`Purchase Order ${updated.poNumber} confirmed and moved to Approved.`);
            router.refresh();
          }}
        />
      </div>
    );
  }

  // Full-page Create Delivery Order triggered from PO Details "Schedule Delivery"
  if (deliveryFromPO) {
    return (
      <div className="page-container px-4 sm:px-8 w-full min-h-full animate-page-in">
        <CreateDeliveryForm
          embedded
          initialPo={deliveryFromPO}
          initialOrders={mergedOrders}
          initialDeliveries={data.deliveries}
          backLabel={deliveryFromPO.poNumber}
          onClose={() => setDeliveryFromPO(null)}
          onSuccess={() => {
            setDeliveryFromPO(null);
            setViewingPoId(null);
            toast.success("Delivery order scheduled successfully.");
            router.refresh();
          }}
        />
      </div>
    );
  }

  // Full-page Purchase Order Details view (all PO sub-tabs — matching PRDetailsView)
  const rawViewingPO = viewingPoId
    ? mergedOrders.find((o) => o.poId === viewingPoId) ?? null
    : null;
  const viewingPO = rawViewingPO ? mapPO(rawViewingPO as unknown as Record<string, unknown>) : null;

  if (viewingPO) {
    return (
      <div className="page-container px-4 sm:px-8 w-full min-h-full animate-page-in">
        <PODetailsView
          embedded
          po={viewingPO}
          isAdmin={isAdmin}
          onClose={() => setViewingPoId(null)}
          onPrint={(po) => {
            void downloadPurchaseOrderPdf(po);
          }}
          onConfirmEmailSent={async (po) => {
            await procurement.setOrderStatus(po.poId, {
              status: "Pending Approval",
              emailConfirmed: true,
            });
            toast.success(
              `${po.poNumber} email send confirmed — you can now confirm the order when the supplier replies.`
            );
            router.refresh();
          }}
          onApproveWithForm={(po) => setApprovingPO(po)}
          onCancel={(po) => setPoActionModal({ po, type: "cancel" })}
          onCreateDelivery={(po) => setDeliveryFromPO(po)}
        />

        {poActionModal && (
          <POActionModal
            actionType={poActionModal.type}
            poNumber={poActionModal.po.poNumber}
            onClose={() => setPoActionModal(null)}
            onConfirm={async (notes) => {
              const { po, type } = poActionModal;
              if (type === "cancel") {
                await handlePoStatusUpdate(po.poId, "Cancelled", notes);
              }
              setPoActionModal(null);
            }}
          />
        )}
      </div>
    );
  }

  // Full-page Create Delivery Order view
  if (showCreateDelivery) {
    return (
      <div className="page-container px-4 sm:px-8 w-full min-h-full animate-page-in">
        <CreateDeliveryForm
          embedded
          initialOrders={mergedOrders}
          initialDeliveries={data.deliveries}
          onClose={() => setShowCreateDelivery(false)}
          onSuccess={() => {
            setShowCreateDelivery(false);
            toast.success("Delivery order scheduled successfully.");
            router.refresh();
          }}
        />
      </div>
    );
  }

  // Full-page Confirm Delivery Arrival view
  const arrivingDelivery = arrivingDeliveryState
    ? data.deliveries.find((d) => d.deliveryId === arrivingDeliveryState.deliveryId) ?? null
    : null;

  if (arrivingDelivery && arrivingDeliveryState) {
    return (
      <div className="page-container px-4 sm:px-8 w-full min-h-full animate-page-in">
        <MarkArrivedView
          embedded
          delivery={arrivingDelivery}
          poTotalAmount={resolvePoTotalAmount(arrivingDelivery)}
          backLabel={
            arrivingDeliveryState.returnToDetails
              ? arrivingDelivery.deliveryNumber
              : "Delivery shipments"
          }
          onClose={() => {
            if (arrivingDeliveryState.returnToDetails) {
              setViewingDeliveryId(arrivingDelivery.deliveryId);
            }
            setArrivingDeliveryState(null);
          }}
          onSuccess={() => {
            setArrivingDeliveryState(null);
            setViewingDeliveryId(null);
            toast.success("Delivery arrival confirmed successfully.");
            router.refresh();
          }}
        />
      </div>
    );
  }

  // Full-page Delivery Order Details view
  const viewingDelivery = viewingDeliveryId
    ? data.deliveries.find((d) => d.deliveryId === viewingDeliveryId) ?? null
    : null;

  if (viewingDelivery) {
    return (
      <div className="page-container px-4 sm:px-8 w-full min-h-full animate-page-in">
        <DeliveryDetailsView
          embedded
          delivery={viewingDelivery}
          isAdmin={isAdmin}
          poTotalAmount={resolvePoTotalAmount(viewingDelivery)}
          onClose={() => setViewingDeliveryId(null)}
          onArrive={(d) => {
            setViewingDeliveryId(null);
            setArrivingDeliveryState({ deliveryId: d.deliveryId, returnToDetails: true });
          }}
          onCancel={(d) => {
            setCancellingDelivery(d);
          }}
          onGrnCreated={() => {
            setViewingDeliveryId(null);
            router.refresh();
          }}
        />

        {cancellingDelivery && (
          <CancelDeliveryModal
            delivery={cancellingDelivery}
            onClose={() => setCancellingDelivery(null)}
            onSuccess={() => {
              setCancellingDelivery(null);
              setViewingDeliveryId(null);
              toast.success("Delivery order cancelled successfully.");
              router.refresh();
            }}
          />
        )}
      </div>
    );
  }

  return (
    <div className="page-container px-4 sm:px-8 w-full min-h-full space-y-5 animate-page-in">
      {/* Page Header */}
      <PageHeader
        title="Orders & Procurement"
        description="End-to-end procurement lifecycle: requisition requests, purchase orders, and delivery management."
      />

      {/* 3 Main Process Tabs */}
      <StatusTabs
        plain
        label="Procurement sections"
        active={mainTab}
        onSelect={setMainTab}
        tabs={[
          { key: "pr", label: "Purchase Requisition" },
          { key: "po", label: "Purchase Order" },
          { key: "delivery", label: "Delivery" },
        ]}
      />

      {/* MAIN TAB 1: PRODUCT REQUISITION */}
      {mainTab === "pr" && (
        <PRTab
          initialRequisitions={data.requisitions}
          onCreatePo={handleCreatePoFromPR}
          onCreateNew={() => setPrFormState({ isEdit: false })}
          onEditPr={(pr) => setPrFormState({ isEdit: true, initialData: pr })}
          onViewPr={(pr) => setViewingPrId(pr.prId)}
        />
      )}

      {/* MAIN TAB 2: PRODUCT ORDER (new PO approval workflow) */}
      {mainTab === "po" && (
        <POTab
          initialOrders={mergedOrders}
          initialRequisitions={data.requisitions}
          onCreateNew={() => {
            setEditingPO(null);
            setCreatePOFromPR(undefined);
            setShowCreatePO(true);
          }}
          onEditPo={(po) => setEditingPO(po)}
          onViewPo={(po) => setViewingPoId(po.poId)}
        />
      )}

      {/* MAIN TAB 3: DELIVERY */}
      {mainTab === "delivery" && (
        <DeliveryTab
          initialDeliveries={data.deliveries}
          orders={mergedOrders}
          onCreateDelivery={() => setShowCreateDelivery(true)}
          onViewDelivery={(d) => setViewingDeliveryId(d.deliveryId)}
          onArriveDelivery={(d) =>
            setArrivingDeliveryState({ deliveryId: d.deliveryId, returnToDetails: false })
          }
        />
      )}
    </div>
  );
}
