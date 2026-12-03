"use client";
import { FilterRow, StatusTabs } from "@/components/shared/StatusTabs";
import { FilterSelect } from "@/components/shared/FilterSelect";
import { useTrackedTransition } from "@/hooks/use-loading-bar";
import React, { useState, useMemo } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { OrdersSkeleton } from "@/components/orders-procurement/OrdersSkeleton";
import { Plus, RefreshCw, History } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SearchInput } from "@/components/shared/SearchInput";
import { Delivery, DeliveryStatus, PurchaseOrderPO } from "../types";
import { DeliveryTable } from "./DeliveryTable";
import { CreateDeliveryForm } from "./CreateDeliveryModal";
import { DeliveryDetailsView } from "./DeliveryDetailsModal";
import { MarkArrivedView } from "./MarkArrivedModal";
import { CancelDeliveryModal } from "./CancelDeliveryModal";
import Pagination from "@/components/Pagination";
import { useStaff } from "@/context/StaffContext";
import { isAdminStaff } from "@/lib/auth-roles";
import { useRouter } from "next/navigation";

const STATUS_TABS: (DeliveryStatus | "All")[] = [
  "All",
  "Scheduled",
  "Arrived",
  "Cancelled",
];

interface DeliveryTabProps {
  initialDeliveries: Delivery[];
  orders?: PurchaseOrderPO[];
  onCreateDelivery?: () => void;
  onViewDelivery?: (delivery: Delivery) => void;
  onArriveDelivery?: (delivery: Delivery) => void;
}

export function DeliveryTab({
  initialDeliveries,
  orders = [],
  onCreateDelivery,
  onViewDelivery,
  onArriveDelivery,
}: DeliveryTabProps) {
  const router = useRouter();
  const staff = useStaff();
  const isAdmin = isAdminStaff(staff);

  const deliveries = initialDeliveries;
  const [loading, startRefresh] = useTrackedTransition();
  const [activeTab, setActiveTab] = useState<string>("All");
  const [search, setSearch] = useState("");
  const [supplierFilter, setSupplierFilter] = useState("");
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">("newest");
  const [page, setPage] = useState(1);
  const pageSize = 10;

  const uniqueSuppliers = useMemo(() => {
    const suppliers = new Set(deliveries.map((d) => d.supplierName).filter(Boolean));
    return Array.from(suppliers).sort();
  }, [deliveries]);

  // Local fallback states when DeliveryTab is rendered standalone without ViewOrdersProcurement callbacks
  const [selectedDelivery, setSelectedDelivery] = useState<Delivery | null>(null);
  const [openCreateModal, setOpenCreateModal] = useState(false);
  const [arriveDelivery, setArriveDelivery] = useState<Delivery | null>(null);
  const [cancelDelivery, setCancelDelivery] = useState<{ delivery: Delivery; returnToDetails?: boolean } | null>(null);

  const fetchDeliveries = () => startRefresh(() => router.refresh());

  // Counts per tab
  const counts = useMemo(() => {
    const map: Record<string, number> = { All: deliveries.length };
    STATUS_TABS.forEach((t) => {
      map[t] = 0;
    });
    deliveries.forEach((d) => {
      const st = d.status;
      if (map[st] !== undefined) map[st]++;
    });
    map.All = deliveries.length;
    return map;
  }, [deliveries]);

  // Filtered & sorted deliveries
  const filteredDeliveries = useMemo(() => {
    const filtered = deliveries.filter((d) => {
      if (activeTab !== "All" && d.status !== activeTab) {
        return false;
      }

      if (supplierFilter && d.supplierName !== supplierFilter) {
        return false;
      }

      if (search.trim()) {
        const s = search.toLowerCase();
        return (
          d.deliveryNumber?.toLowerCase().includes(s) ||
          d.poNumber?.toLowerCase().includes(s) ||
          d.supplierName?.toLowerCase().includes(s) ||
          d.carrier?.toLowerCase().includes(s) ||
          d.driverName?.toLowerCase().includes(s) ||
          d.vehiclePlateNumber?.toLowerCase().includes(s) ||
          d.deliveryNoteNumber?.toLowerCase().includes(s) ||
          d.trackingNumber?.toLowerCase().includes(s)
        );
      }
      return true;
    });
    return [...filtered].sort((a, b) => {
      const diff = new Date(a.scheduledDate || 0).getTime() - new Date(b.scheduledDate || 0).getTime();
      const cmp = diff !== 0 ? diff : (a.deliveryId ?? 0) - (b.deliveryId ?? 0);
      return sortOrder === "newest" ? -cmp : cmp;
    });
  }, [deliveries, activeTab, search, supplierFilter, sortOrder]);

  const totalCount = filteredDeliveries.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const paginatedList = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredDeliveries.slice(start, start + pageSize);
  }, [filteredDeliveries, page, pageSize]);

  const handleCreateGrn = (d: Delivery) => {
    setSelectedDelivery(null);
    router.push(`/goods-receiving?deliveryId=${d.deliveryId}&poId=${d.poId}`);
  };

  const resolvePoTotalAmount = (d: Delivery | null): number | null => {
    if (!d || !orders.length) return null;
    const matched = orders.find(
      (o) => (d.poId && o.poId === d.poId) || (d.poNumber && o.poNumber === d.poNumber)
    );
    return matched ? Number(matched.totalAmount ?? 0) : null;
  };

  // Full-page inline fallbacks when rendered standalone
  if (openCreateModal) {
    return (
      <CreateDeliveryForm
        embedded
        onClose={() => setOpenCreateModal(false)}
        onSuccess={() => {
          setOpenCreateModal(false);
          toast.success("Saved successfully.");
          fetchDeliveries();
        }}
      />
    );
  }

  if (arriveDelivery) {
    return (
      <MarkArrivedView
        embedded
        delivery={arriveDelivery}
        poTotalAmount={resolvePoTotalAmount(arriveDelivery)}
        onClose={() => setArriveDelivery(null)}
        onSuccess={() => {
          setArriveDelivery(null);
          toast.success("Saved successfully.");
          fetchDeliveries();
        }}
      />
    );
  }

  if (selectedDelivery) {
    return (
      <>
        <DeliveryDetailsView
          embedded
          delivery={selectedDelivery}
          isAdmin={isAdmin}
          poTotalAmount={resolvePoTotalAmount(selectedDelivery)}
          onClose={() => setSelectedDelivery(null)}
          onArrive={(d) => {
            setSelectedDelivery(null);
            setArriveDelivery(d);
          }}
          onCancel={(d) => {
            setCancelDelivery({ delivery: d, returnToDetails: true });
          }}
          onGrnCreated={fetchDeliveries}
        />
        {cancelDelivery && (
          <CancelDeliveryModal
            delivery={cancelDelivery.delivery}
            onClose={() => setCancelDelivery(null)}
            onSuccess={() => {
              setCancelDelivery(null);
              setSelectedDelivery(null);
              toast.success("Saved successfully.");
              fetchDeliveries();
            }}
          />
        )}
      </>
    );
  }

  return (
    <div className="space-y-5 animate-page-in">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="type-page-title text-ink">Delivery Shipments</h2>
          <p className="mt-1 type-body text-ink-muted">
            Track planned consignments, carrier dispatch, and warehouse arrival milestones
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={fetchDeliveries}
            disabled={loading}
            className="flex items-center justify-center gap-1.5 rounded-control bg-surface border border-border px-3.5 py-2 type-label-button text-ink hover:bg-subtle transition-colors h-9 shadow-none cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" /> Refresh
          </Button>

          {isAdmin && (
            <Button
              asChild
              variant="outline"
              size="sm"
              className="flex items-center justify-center gap-1.5 rounded-control bg-surface border border-border px-3.5 py-2 type-label-button text-ink hover:bg-subtle transition-colors h-9 shadow-none cursor-pointer"
            >
              <Link href="/orders-procurement/logs">
                <History className="w-4 h-4" /> Transaction History
              </Link>
            </Button>
          )}

          {!isAdmin && (
            <Button
              type="button"
              onClick={() => (onCreateDelivery ? onCreateDelivery() : setOpenCreateModal(true))}
              className="flex items-center justify-center gap-1.5 rounded-control bg-primary px-3.5 py-2 type-label-button text-on-brand hover:bg-primary-hover transition-colors h-9 shadow-none cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Create Delivery Order
            </Button>
          )}
        </div>
      </div>

      {/* Status tabs with the search & filter row */}
      <StatusTabs
        label="Delivery status"
        active={activeTab}
        onSelect={(tab) => {
          setActiveTab(tab as typeof activeTab);
          setPage(1);
        }}
        tabs={STATUS_TABS.map((tab) => ({ key: tab as string, label: tab, count: counts[tab] || 0 }))}
      >
        <FilterRow>
          <SearchInput
            placeholder="Search delivery, purchase order, or supplier..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
          <FilterSelect
            label="Supplier"
            prefix="Supplier:"
            value={supplierFilter === "" ? "all" : supplierFilter}
            onChange={(val) => {
              setSupplierFilter(val === "all" ? "" : val);
              setPage(1);
            }}
            options={[{ value: "all", label: "All suppliers" }, ...uniqueSuppliers.map((sup) => ({ value: sup, label: sup }))]}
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


      {/* Padded Table Card */}
      {loading ? (
        <OrdersSkeleton />
      ) : (
        <div className="rounded-card border border-border bg-surface p-5">
          <DeliveryTable
            deliveries={paginatedList}
            onView={(d) => (onViewDelivery ? onViewDelivery(d) : setSelectedDelivery(d))}
            onArrive={
              !isAdmin
                ? (d) => (onArriveDelivery ? onArriveDelivery(d) : setArriveDelivery(d))
                : undefined
            }
            onCancel={!isAdmin ? (d) => setCancelDelivery({ delivery: d }) : undefined}
            onCreateGrn={!isAdmin ? (d) => handleCreateGrn(d) : undefined}
          />

          <Pagination
            currentPage={page}
            totalPages={totalPages}
            totalCount={totalCount}
            onPageChange={setPage}
            embedded
          />
        </div>
      )}

      {/* CANCEL DELIVERY MODAL */}
      {cancelDelivery && (
        <CancelDeliveryModal
          delivery={cancelDelivery.delivery}
          onClose={() => {
            if (cancelDelivery.returnToDetails) {
              setSelectedDelivery(cancelDelivery.delivery);
            }
            setCancelDelivery(null);
          }}
          onSuccess={() => {
            setCancelDelivery(null);
            toast.success("Saved successfully.");
            fetchDeliveries();
          }}
        />
      )}
    </div>
  );
}
