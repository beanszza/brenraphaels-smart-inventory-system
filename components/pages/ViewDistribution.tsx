"use client";
import { FilterSelect } from "@/components/shared/FilterSelect";
import { FilterCard, FilterRow, StatusTabs } from "@/components/shared/StatusTabs";
import { useTrackedTransition } from "@/hooks/use-loading-bar";
import { cancelTransfer } from "@/app/actions/stock-transfer/transfer-cancel";
import { dispatchTransfer } from "@/app/actions/stock-transfer/dispatch";

import { updateTransferStatus } from "@/app/actions/stock-transfer/transfer-status";

import { createLocation, updateLocation } from "@/app/actions/stock-transfer/locations";
import { actionResponse } from "@/lib/resources/action-response";

import type { DistributionScreen } from "@/lib/stock-transfer/screen-data";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { TransferSkeleton } from "@/components/stock-transfer/TransferSkeleton";

import React, { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SearchInput } from "@/components/shared/SearchInput";
import Pagination from "@/components/Pagination";
import { TransferItem, LocationItem } from "@/components/distribution/types";
import DistributionSummaryCards from "@/components/distribution/DistributionSummaryCards";
import StockTransferTable from "@/components/distribution/StockTransferTable";
import LocationTable from "@/components/distribution/LocationTable";
import CreateTransferModal from "@/components/distribution/CreateTransferModal";
import LocationModal from "@/components/distribution/LocationModal";
import LocationDetailsModal from "@/components/distribution/LocationDetailsModal";
import { PageHeader } from "@/components/shared/PageHeader";

export default function DistributionPage({ transfers: initialTransfers, locations: initialLocations, stats }: DistributionScreen) {
  const router = useRouter();
  const [pending, startTransition] = useTrackedTransition();
  const fetchData = () => startTransition(() => router.refresh());
  const [activeTab, setActiveTab] = useState<"Stock Transfer" | "Locations">("Stock Transfer");
  const transfers: TransferItem[] = initialTransfers.map(t => ({
    id: t.transferNumber, transferId: t.transferId, product: t.productName,
    from: t.sourceLocationName, to: t.destLocationName, quantity: t.transferQuantity,
    date: t.transferDate ? new Date(t.transferDate).toLocaleDateString("en-PH", { timeZone: "Asia/Manila" }) : "",
    status: t.status,
  }));
  const locations: LocationItem[] = initialLocations.map(l => ({ id: String(l.locationId), locationId: l.locationId,
    name: l.locationName, type: l.locationType, address: l.address || "", status: l.status }));
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [page, setPage] = useState(1);
  const filtered = transfers.filter(t => (statusFilter === "All" || t.status === statusFilter) &&
    [t.id, t.product, t.from, t.to].some(value => value.toLowerCase().includes(search.trim().toLowerCase())));
  const totalPages = Math.max(1, Math.ceil(filtered.length / 10));
  const currentPage = Math.min(page, totalPages);
  const visibleTransfers = filtered.slice((currentPage - 1) * 10, currentPage * 10);

  const [showCreateTransfer, setShowCreateTransfer] = useState(false);
  const [showLocationModal, setShowLocationModal] = useState(false);
  const [editingLocation, setEditingLocation] = useState<LocationItem | null>(null);
  const [viewLocation, setViewLocation] = useState<LocationItem | null>(null);

  const updateStatus = async (t: TransferItem, status: string) => {
    try {
      if (status === "Dispatched") await actionResponse(dispatchTransfer(t.transferId!));
      else if (status === "Cancelled") await actionResponse(cancelTransfer(t.transferId!));
      else await actionResponse(updateTransferStatus(t.transferId!, { status }));
      toast.success("Transfer updated successfully.");
      fetchData();
    } catch (error) { toast.error(error instanceof Error ? error.message : "Failed to update transfer status."); }
  };

  const handleSaveLocation = async (data: { name: string; type: string; address: string; isActive: boolean }) => {
    const body = { locationName: data.name, locationType: data.type, address: data.address,
      isActive: data.isActive, status: data.isActive ? "Active" : "Inactive" };
    if (editingLocation?.locationId) await actionResponse(updateLocation(editingLocation.locationId, body));
    else await actionResponse(createLocation(body));
    toast.success("Location saved.");
    setShowLocationModal(false);
    setEditingLocation(null);
    fetchData();
  };

  return (
    <div className="w-full min-h-full py-6 px-4 sm:py-8 sm:px-6 md:px-8 space-y-6 animate-page-in">
      <PageHeader
        title="Stock Transfer"
        description="Manage internal stock transfers, warehouse movements, and facility locations."
        actions={
          activeTab === "Stock Transfer" ? (
            <Button size="sm" onClick={() => setShowCreateTransfer(true)} className="gap-1.5 type-button font-semibold rounded-control bg-primary text-primary-foreground hover:bg-primary-hover shadow-sm">
              <Plus className="w-4 h-4" /> New Request
            </Button>
          ) : (
            <Button size="sm" onClick={() => { setEditingLocation(null); setShowLocationModal(true); }} className="gap-1.5 type-button font-semibold rounded-control bg-primary text-primary-foreground hover:bg-primary-hover shadow-sm">
              <Plus className="w-4 h-4" /> Add Location
            </Button>
          )
        }
      />

      {pending ? <TransferSkeleton /> : <DistributionSummaryCards stats={stats} />}

      {/* Process Tabs */}
      <StatusTabs
        plain
        label="Distribution sections"
        active={activeTab}
        onSelect={(id) => { setActiveTab(id); setPage(1); }}
        tabs={[
          { key: "Stock Transfer", label: "Stock Transfers" },
          { key: "Locations", label: "Locations" },
        ]}
      />

      {activeTab === "Stock Transfer" && (
        <>
          <FilterCard className="mb-6">
            <FilterRow>
              <SearchInput
                placeholder="Search by Transfer ID (e.g. TR-...), Item, or Location..."
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              />
              <FilterSelect
                label="Status"
                value={statusFilter}
                onChange={(val) => { setStatusFilter(val); setPage(1); }}
                options={["All", "Scheduled", "Dispatched", "Received", "Cancelled"].map((s) => ({
                  value: s,
                  label: s === "All" ? "All statuses" : s,
                }))}
              />
            </FilterRow>
          </FilterCard>

          <StockTransferTable transfers={visibleTransfers} onDispatch={(t) => updateStatus(t, "Dispatched")} onReceive={(t) => updateStatus(t, "Received")} onCancel={(t) => updateStatus(t, "Cancelled")} />
          <Pagination currentPage={currentPage} totalPages={totalPages} totalCount={filtered.length} onPageChange={setPage} />
        </>
      )}

      {activeTab === "Locations" && (
        <LocationTable locations={locations} onEdit={(l) => { setEditingLocation(l); setShowLocationModal(true); }} onView={(l) => setViewLocation(l)} />
      )}

      <CreateTransferModal open={showCreateTransfer} locations={locations} onClose={() => setShowCreateTransfer(false)} onCreated={fetchData} />
      <LocationModal open={showLocationModal} editingLocation={editingLocation} onClose={() => { setShowLocationModal(false); setEditingLocation(null); }} onSave={handleSaveLocation} />
      <LocationDetailsModal location={viewLocation} onClose={() => setViewLocation(null)} />
    </div>
  );
}
