"use client";
import { useTrackedTransition } from "@/hooks/use-loading-bar";
import { createIssuance } from "@/app/actions/production/issuances";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { History } from "lucide-react";
import { toast } from "sonner";
import type { ProductionTab } from "@/lib/production/screen-data";
// The action boundary preserves the existing serializable production DTOs.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useStaff, useIsAdmin } from "@/context/StaffContext";
import { PRODUCTION_AREAS, type ProductionArea } from "@/lib/production/areas";
import { PageHeader } from "@/components/shared/PageHeader";
import { Button } from "@/components/ui/button";
import ProductionRequestsTab from "@/components/production/ProductionRequestsTab";
import MaterialIssuanceTab from "@/components/production/MaterialIssuanceTab";
import ProductionTrackingTab from "@/components/production/ProductionTrackingTab";
import ProductionQaTab from "@/components/production/ProductionQaTab";
import ProductionStockInTab from "@/components/production/ProductionStockInTab";
import ConfigurationTab from "@/components/production/ConfigurationTab";
import LossTab from "@/components/production/LossTab";
import { ProductionSkeleton } from "@/components/production/ProductionSkeleton";

export default function ProductionPage({ area, activeTab, initialRows, initialItems, initialBatchId, initialIssuanceId }: {
  area: ProductionArea; activeTab: ProductionTab; initialRows: any[]; initialItems: any[];
  initialBatchId: number | null; initialIssuanceId: number | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTrackedTransition();
  const navigate = (href: string) => startTransition(() => router.push(href));
  const staff = useStaff();
  const isAdmin = useIsAdmin();
  // Each sidebar tab (Production Operations, Kitchen Operations, Quality Control) shows only its own tabs.
  const { basePath, title, description, tabs: allowedTabs } = PRODUCTION_AREAS[area];

  // Navigate from Production Requests -> Material Issuance
  const handleNavigateToIssuance = async (prodReqId?: number) => {
    if (prodReqId) {
      try {
        const data = await createIssuance({ prodReqId });
        if (data?.success && data?.data) {
          navigate(`${PRODUCTION_AREAS.operations.basePath}?tab=issuance&issuance=${data.data.issuanceId}`);
          return;
        } else {
          toast.error(data?.message || "Failed to open material issuance.");
          return;
        }
      } catch (err) {
        console.error("Failed to auto-open issuance session:", err);
        toast.error("Failed to open material issuance.");
        return;
      }
    }
    navigate(`${PRODUCTION_AREAS.operations.basePath}?tab=issuance`);
  };

  // Navigate from Production Requests (Start Batch) -> Production Tracking
  const handleStartBatchAndTrack = (batchId: number) => {
    navigate(`${PRODUCTION_AREAS.kitchen.basePath}?tab=tracking&batch=${batchId}`);
  };

  const hideAreaChrome = area === "kitchen" || area === "quality";

  return (
    <div className="page-container px-4 sm:px-8 w-full min-h-full space-y-5 animate-page-in">
      {!hideAreaChrome && (
        <>
          <PageHeader
            title={title}
            description={description}
            actions={
              isAdmin ? (
                <Button
                  asChild
                  variant="outline"
                  size="sm"
                  className="flex items-center gap-1.5 rounded-control bg-surface border border-border px-3.5 py-2 type-label-button text-ink hover:bg-subtle transition-colors h-9 cursor-pointer shadow-none"
                >
                  <Link href="/production-quality/logs">
                    <History className="w-4 h-4" /> Transaction History
                  </Link>
                </Button>
              ) : undefined
            }
          />

          {/* Main Tab Bar matching Resources & Suppliers styling */}
          <div className="border-b border-divider">
            <div className="flex items-center gap-2 overflow-x-auto">
              {allowedTabs.map((tab) => {
                const isActive = activeTab === tab.key;
                return (
                  <Link
                    key={tab.key}
                    href={`${basePath}?tab=${tab.key}`}
                    prefetch={true}
                    aria-current={isActive ? "page" : undefined}
                    className={`flex items-center gap-2 px-4 py-2.5 type-label-tab font-semibold border-b-2 transition-all cursor-pointer whitespace-nowrap outline-none ${
                      isActive
                        ? "border-primary text-primary -mb-px"
                        : "border-transparent text-ink-muted hover:text-ink"
                    }`}
                  >
                    <span>{tab.label.toUpperCase()}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        </>
      )}

      <div className={`transition-opacity duration-150 ${pending ? "opacity-60 pointer-events-none" : "opacity-100"}`}>
      {activeTab === "requests" && (
        <ProductionRequestsTab initialRows={initialRows}
          onNavigateToIssuance={handleNavigateToIssuance}
          onStartBatchAndTrack={handleStartBatchAndTrack}
          onNavigateToRequest={(prodReqId) => navigate(`${PRODUCTION_AREAS.operations.basePath}/requests/${prodReqId}`)}
          currentUser={staff.username}
        />
      )}

      {activeTab === "issuance" && (
        <MaterialIssuanceTab initialRows={initialRows} initialIssuanceId={initialIssuanceId} />
      )}

      {activeTab === "tracking" && (
        <ProductionTrackingTab initialRows={initialRows}
          initialBatchId={initialBatchId}
          onNavigateToBatches={() => router.push(basePath)}
          currentUser={staff.username}
        />
      )}

      {activeTab === "qa" && <ProductionQaTab initialRows={initialRows} currentUser={staff.username} />}

      {activeTab === "stockin" && (
        <ProductionStockInTab initialRows={initialRows} initialItems={initialItems} currentUser={staff.username} />
      )}

      {activeTab === "configuration" && <ConfigurationTab initialRows={initialRows} />}

      {activeTab === "loss" && <LossTab initialRows={initialRows} />}
      </div>
    </div>
  );
}
