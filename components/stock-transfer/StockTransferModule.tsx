"use client";
import { FilterRow, StatusTabs } from "@/components/shared/StatusTabs";
import { FilterSelect } from "@/components/shared/FilterSelect";
import { useTrackedTransition } from "@/hooks/use-loading-bar";
import { actionResponse } from "@/lib/resources/action-response";
import { listTransfers, getTransfer } from "@/app/actions/stock-transfer/transfers";
import { listFinishedProducts } from "@/app/actions/stock-transfer/products";
import { cancelRequest } from "@/app/actions/stock-transfer/request-cancel";
import { reviewRequest } from "@/app/actions/stock-transfer/request-status";

import type { StockTransferScreen } from "@/lib/stock-transfer/screen-data";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import React, { useState, useMemo } from "react";
import { Plus, RefreshCw, History } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/PageHeader";
import { SearchInput } from "@/components/shared/SearchInput";
import {
  StockTransferRequest,
  StockTransfer,
  STRActionType,
  CreateSTRPrefill,
  FinishedProductOption,
} from "./types";
import StockTransferSummaryCards from "./StockTransferSummaryCards";
import { STRTable } from "./STRTable";
import { LocationsTab } from "./LocationsTab";
import { STRDetailsView } from "./STRDetailsModal";
import { CreateSTRForm } from "./CreateSTRModal";
import { ScheduleTransferForm } from "./ScheduleTransferModal";
import { DispatchTransferForm } from "./DispatchTransferModal";
import { STRActionModal } from "./STRActionModal";
import Pagination from "@/components/Pagination";
import { useIsAdmin, useIsImsManager } from "@/context/StaffContext";

const STATUS_TABS = [
  "All",
  "Pending Approval",
  "Approved",
  "Scheduled",
  "Dispatched",
  "Completed",
  "Cancelled",
  "Rejected",
];

export default function StockTransferModule({
  requests,
  metrics,
  locations,
  activeMainTab,
  initialCreateStrPrefill = null,
}: StockTransferScreen & {
  activeMainTab: "transfers" | "locations";
  initialCreateStrPrefill?: CreateSTRPrefill | null;
}) {
  const router = useRouter();
  const isAdmin = useIsAdmin();
  const isImsManager = useIsImsManager();
  const canOperate = !isAdmin;
  const [loading, startTransition] = useTrackedTransition();
  const [prefetchedProducts, setPrefetchedProducts] = useState<FinishedProductOption[] | null>(null);

  // Prefetch finished products + active FEFO lots in background so Create Transfer Request opens & checks stock in 0ms
  React.useEffect(() => {
    if (!canOperate) return;
    let cancelled = false;
    actionResponse(listFinishedProducts())
      .then((res) => {
        if (!cancelled && res.data?.success && Array.isArray(res.data.data)) {
          setPrefetchedProducts(res.data.data);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [canOperate, requests]);

  const refreshAll = () => startTransition(() => router.refresh());

  // Status Filter within Transfers tab (can be "Requests" for Admin or standard statuses)
  const [rawStatusTab, setActiveStatusTab] = useState<string>("All");
  const activeStatusTab = !isAdmin && rawStatusTab === "Requests" ? "All" : rawStatusTab;

  // Search, Sort & Pagination
  const [search, setSearch] = useState("");
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">("newest");
  const [page, setPage] = useState(1);
  const pageSize = 10;

  // Modal Visibility States
  const [openCreateSTR, setOpenCreateSTR] = useState(Boolean(initialCreateStrPrefill));
  const [createStrPrefill, setCreateStrPrefill] = useState<CreateSTRPrefill | null>(
    initialCreateStrPrefill
  );
  const [scheduleTargetReq, setScheduleTargetReq] = useState<StockTransferRequest | null>(null);
  const [selectedSTRForDetails, setSelectedSTRForDetails] = useState<StockTransferRequest | null>(null);
  const [dispatchTargetTransfer, setDispatchTargetTransfer] = useState<StockTransfer | null>(null);

  const [strAction, setStrAction] = useState<{
    request: StockTransferRequest;
    type: STRActionType;
  } | null>(null);

  React.useEffect(() => {
    if (initialCreateStrPrefill && canOperate) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCreateStrPrefill(initialCreateStrPrefill);
      setOpenCreateSTR(true);
    }
  }, [initialCreateStrPrefill, canOperate]);

  const closeCreateSTR = (submitted = false) => {
    const hadPrefill = Boolean(createStrPrefill);
    setOpenCreateSTR(false);
    setCreateStrPrefill(null);
    if (hadPrefill) {
      startTransition(() => router.replace("/stock-transfer"));
    }
    if (submitted) {
      refreshAll();
    }
  };

  // Compute status counts for tab badges
  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {
      Requests: 0,
      All: requests.length,
    };
    requests.forEach((r) => {
      counts[r.status] = (counts[r.status] || 0) + 1;
      if (r.status === "Pending Approval") {
        counts.Requests = (counts.Requests || 0) + 1;
      }
    });
    return counts;
  }, [requests]);

  // Filtered & Sorted List
  const filteredRequests = useMemo(() => {
    const filtered = requests.filter((r) => {
      // Tab filter
      if (activeStatusTab === "Requests") {
        if (r.status !== "Pending Approval") return false;
      } else if (activeStatusTab !== "All") {
        if (r.status !== activeStatusTab) return false;
      }

      // Search filter
      if (search.trim()) {
        const s = search.trim().toLowerCase();
        const matchReqNum = r.requestNumber?.toLowerCase().includes(s);
        const matchTransferNum = r.transfers?.some((t) => t.transferNumber?.toLowerCase().includes(s));
        const matchLoc = r.toLocationName?.toLowerCase().includes(s);
        const matchUser = r.requestedBy?.toLowerCase().includes(s);
        const matchCourier = r.transfers?.some(
          (t) => t.courierName?.toLowerCase().includes(s) || t.driverName?.toLowerCase().includes(s)
        );
        const matchItem = r.items?.some(
          (i) => i.productName?.toLowerCase().includes(s) || i.sku?.toLowerCase().includes(s)
        );
        return matchReqNum || matchTransferNum || matchLoc || matchUser || matchCourier || matchItem;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      const aTime = new Date(a.createdAt || a.requestDate || 0).getTime();
      const bTime = new Date(b.createdAt || b.requestDate || 0).getTime();
      const cmp = aTime !== bTime ? aTime - bTime : (a.requestId ?? 0) - (b.requestId ?? 0);
      return sortOrder === "newest" ? -cmp : cmp;
    });
  }, [requests, activeStatusTab, search, sortOrder]);

  // Paginated List
  const totalCount = filteredRequests.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const paginatedRequests = useMemo(() => {
    const start = (Math.min(page, totalPages) - 1) * pageSize;
    return filteredRequests.slice(start, start + pageSize);
  }, [filteredRequests, page, pageSize, totalPages]);

  // STR Action Handlers
  const handleSTRActionConfirm = async (notes?: string) => {
    if (!strAction) return;
    const { request, type } = strAction;

    if (type === "approve" || type === "reject") {
      const res = await actionResponse(reviewRequest(request.requestId, {
        action: type === "approve" ? "Approve" : "Reject", adminNotes: notes,
      }));
      if (!res.data?.success) {
        throw new Error(res.data?.message || "Unable to review request.");
      }
      toast.success(type === "approve" ? "Request approved successfully." : "Request rejected.");
    } else {
      const res = await actionResponse(cancelRequest(request.requestId, { reason: notes }));
      if (!res.data?.success) {
        throw new Error(res.data?.message || "Unable to cancel request.");
      }
      toast.success("Request cancelled successfully and reserved stock released.");
    }
    setSelectedSTRForDetails(null);
    refreshAll();
  };

  const handleOpenDispatch = (req: StockTransferRequest, explicitTransferId?: number) => {
    const targetTransfer = explicitTransferId
      ? req.transfers?.find((t) => t.transferId === explicitTransferId)
      : req.transfers?.find((transfer) => transfer.status === "Scheduled");

    if (!targetTransfer) {
      toast.error("No scheduled transfer is available to dispatch.");
      return;
    }

    // Fast path: build the StockTransfer object immediately from req + targetTransfer (0ms open, no network wait)
    const matchedItem = req.items?.find((i) => i.productId === targetTransfer.productId) || req.items?.[0];
    const immediateTransfer: StockTransfer = {
      transferId: targetTransfer.transferId,
      transferNumber: targetTransfer.transferNumber || req.requestNumber,
      requestId: req.requestId,
      requestNumber: req.requestNumber,
      productId: targetTransfer.productId ?? matchedItem?.productId ?? 0,
      productName: matchedItem?.productName || "",
      variant: matchedItem?.variant || "",
      sku: matchedItem?.sku || "",
      sourceLocationId: 0,
      sourceLocationName: "Commissary",
      destLocationId: req.toLocationId,
      destLocationName: req.toLocationName,
      transferQuantity: Number(targetTransfer.transferQuantity || matchedItem?.requestedQuantity || 0),
      status: targetTransfer.status,
      scheduledDate: targetTransfer.scheduledDate || req.requiredDate,
      transferDate: targetTransfer.scheduledDate || req.requestDate,
      dispatchedDate: targetTransfer.dispatchedDate || null,
      receivedDate: null,
      driverName: targetTransfer.driverName || "",
      vehiclePlate: targetTransfer.vehiclePlate || "",
      courierName: targetTransfer.courierName || "",
      proofOfReceipt: targetTransfer.proofOfReceipt || "",
      priority: req.priority || "Medium",
      notes: targetTransfer.notes || "",
      receivedBy: "",
      createdAt: req.createdAt || null,
    };

    if (immediateTransfer.transferId > 0 && immediateTransfer.status === "Scheduled") {
      setSelectedSTRForDetails(null);
      setDispatchTargetTransfer(immediateTransfer);
      return;
    }

    startTransition(async () => {
      try {
        const directRes = await actionResponse(getTransfer(targetTransfer.transferId));
        if (directRes.data?.success && directRes.data?.data) {
          setSelectedSTRForDetails(null);
          setDispatchTargetTransfer(directRes.data.data);
          return;
        }

        const result = await actionResponse(
          listTransfers(
            new URLSearchParams({ search: targetTransfer.transferNumber, pageSize: "100" }).toString()
          )
        );
        const transfer: StockTransfer | undefined = result.data.data?.find(
          (row: StockTransfer) => row.transferId === targetTransfer.transferId
        );
        if (!transfer || transfer.status !== "Scheduled")
          throw new Error("This transfer is no longer scheduled. Refresh and retry.");
        setSelectedSTRForDetails(null);
        setDispatchTargetTransfer(transfer);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Unable to load transfer.");
      }
    });
  };

  // Full-page views (replacing popup modals while preserving 100% of workflow & fields)
  if (openCreateSTR) {
    return (
      <CreateSTRForm
        prefill={createStrPrefill}
        initialLocations={locations}
        initialRequests={requests}
        initialProducts={prefetchedProducts}
        onClose={() => closeCreateSTR(false)}
        onSuccess={() => closeCreateSTR(true)}
      />
    );
  }

  if (scheduleTargetReq) {
    return (
      <ScheduleTransferForm
        request={scheduleTargetReq}
        onClose={() => setScheduleTargetReq(null)}
        onSuccess={() => {
          setScheduleTargetReq(null);
          refreshAll();
        }}
      />
    );
  }

  if (dispatchTargetTransfer) {
    return (
      <DispatchTransferForm
        transfer={dispatchTargetTransfer}
        request={
          requests.find((r) => r.requestId === dispatchTargetTransfer.requestId) || null
        }
        onClose={() => setDispatchTargetTransfer(null)}
        onSuccess={() => {
          setDispatchTargetTransfer(null);
          refreshAll();
        }}
      />
    );
  }

  if (selectedSTRForDetails) {
    const latestReq =
      requests.find((r) => r.requestId === selectedSTRForDetails.requestId) ||
      selectedSTRForDetails;
    return (
      <>
        <STRDetailsView
          request={latestReq}
          isAdmin={isAdmin}
          isImsManager={isImsManager || canOperate}
          onClose={() => setSelectedSTRForDetails(null)}
          onApprove={isAdmin ? (req) => setStrAction({ request: req, type: "approve" }) : undefined}
          onReject={isAdmin ? (req) => setStrAction({ request: req, type: "reject" }) : undefined}
          onSchedule={
            canOperate
              ? (req) => {
                  setSelectedSTRForDetails(null);
                  setScheduleTargetReq(req);
                }
              : undefined
          }
          onDispatch={canOperate ? (req, transferId) => handleOpenDispatch(req, transferId) : undefined}
          onCancel={canOperate ? (req) => setStrAction({ request: req, type: "cancel" }) : undefined}
        />

        {strAction && (
          <STRActionModal
            actionType={strAction.type}
            requestNumber={strAction.request.requestNumber}
            onConfirm={handleSTRActionConfirm}
            onClose={() => setStrAction(null)}
          />
        )}
      </>
    );
  }

  return (
    <div className="page-container px-4 sm:px-8 w-full min-h-full space-y-5 animate-page-in">
      {/* Top Page Header */}
      <PageHeader
        title="Stock Transfers"
        description="Monitor, approve, schedule, and dispatch stock replenishment to branch stores"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={refreshAll}
              disabled={loading}
              className="h-9 px-3.5 py-2 rounded-control gap-1.5 bg-surface border border-border type-button text-ink hover:bg-subtle shadow-none cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </Button>

            {isAdmin && (
              <Button
                asChild
                variant="outline"
                size="sm"
                className="h-9 px-3.5 py-2 rounded-control gap-1.5 bg-surface border border-border type-button text-ink hover:bg-subtle shadow-none cursor-pointer"
              >
                <Link href="/stock-transfer/logs">
                  <History className="w-3.5 h-3.5" /> Transaction History
                </Link>
              </Button>
            )}

            {canOperate && (
              <Button
                type="button"
                onClick={() => {
                  setCreateStrPrefill(null);
                  setOpenCreateSTR(true);
                }}
                className="h-9 px-3.5 py-2 rounded-control gap-1.5 bg-primary type-button text-on-brand hover:bg-primary-hover shadow-none cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Create Transfer Request
              </Button>
            )}
          </div>
        }
      />

      {/* 3 Summary Cards with SVG Sparklines */}
      <StockTransferSummaryCards metrics={metrics} />

      {/* Primary Section Tabs (Stock Transfers vs Locations) */}
      <StatusTabs
        plain
        label="Stock transfer sections"
        active={activeMainTab}
        onSelect={(key) =>
          startTransition(() => router.push(key === "locations" ? "/stock-transfer?tab=locations" : "/stock-transfer"))
        }
        tabs={[
          { key: "transfers", label: "Stock Transfers", count: statusCounts.All > 0 ? statusCounts.All : undefined },
          { key: "locations", label: "Locations" },
        ]}
      />

      {/* Content based on Primary Tab */}
      {activeMainTab === "locations" ? (
        <LocationsTab locations={locations} loading={loading} onRefresh={refreshAll} />
      ) : (
        <div className="space-y-4">
          {/* Status tabs with the search row */}
          <StatusTabs
            label="Transfer status"
            active={activeStatusTab}
            onSelect={(tab) => {
              setActiveStatusTab(tab);
              setPage(1);
            }}
            tabs={[
              ...(isAdmin ? [{ key: "Requests", label: "Requests", count: statusCounts.Requests || 0 }] : []),
              ...STATUS_TABS.map((tab) => ({ key: tab as string, label: tab, count: statusCounts[tab] || 0 })),
            ]}
          >
            <FilterRow>
              <SearchInput
                placeholder="Search request, branch, or product..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
              />
              <FilterSelect
                label="Sort"
                prefix="Sort:"
                value={sortOrder}
                onChange={(val) => {
                  setSortOrder(val as "newest" | "oldest");
                  setPage(1);
                }}
                options={[
                  { value: "newest", label: "Newest to oldest" },
                  { value: "oldest", label: "Oldest to newest" },
                ]}
              />
            </FilterRow>
          </StatusTabs>


          {/* Unified Table Section with Embedded Pagination */}
          <STRTable
            requests={paginatedRequests}
            loading={loading}
            isAdmin={isAdmin}
            activeStatusTab={activeStatusTab}
            onView={(req) => setSelectedSTRForDetails(req)}
            onApprove={(req) => setStrAction({ request: req, type: "approve" })}
            onReject={(req) => setStrAction({ request: req, type: "reject" })}
            onSchedule={(req) => setScheduleTargetReq(req)}
            onDispatch={(req) => handleOpenDispatch(req)}
            onCancel={(req) => setStrAction({ request: req, type: "cancel" })}
            footer={
              totalCount > 0 ? (
                <Pagination
                  currentPage={Math.min(page, totalPages)}
                  totalPages={totalPages}
                  totalCount={totalCount}
                  itemsPerPage={pageSize}
                  onPageChange={(p) => setPage(p)}
                  embedded
                />
              ) : null
            }
          />
        </div>
      )}

      {/* STR Action Confirmation Modal (Approve / Reject / Cancel) */}
      {strAction && (
        <STRActionModal
          actionType={strAction.type}
          requestNumber={strAction.request.requestNumber}
          onConfirm={handleSTRActionConfirm}
          onClose={() => setStrAction(null)}
        />
      )}
    </div>
  );
}
