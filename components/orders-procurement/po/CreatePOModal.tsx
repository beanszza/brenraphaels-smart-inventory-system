"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  RotateCcw,
  Trash2,
  AlertCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ModalCloseButton } from "@/components/shared/ModalCloseContext";
import { ActionConfirmModal } from "@/components/shared/ActionConfirmModal";
import ModalWrapper from "@/components/resources-suppliers/ModalWrapper";
import { PurchaseRequisition, PurchaseOrderPO } from "../types";
import { useStaff } from "@/context/StaffContext";
import { procurement } from "@/lib/orders/client";
import {
  supplierItemsForItems,
  supplierItemsBySupplier,
  getSupplierForOrder,
} from "@/app/actions/orders/catalog";
import { actionResponse } from "@/lib/resources/action-response";
import { downloadPurchaseOrderPdf } from "./downloadPurchaseOrderPdf";

interface ItemRow {
  itemId: number;
  itemName: string;
  uomName: string;
  purchaseUomId: number;
  alreadyOrdered: number;
  requestedQty: number;
  remaining: number;
  orderQty: string;
}

interface SupplierOption {
  supplierId: number;
  supplierName: string;
  email?: string;
  contactPerson?: string;
  phone?: string;
  address?: string;
}

export interface CreatePOFormProps {
  initialPrId?: number;
  initialPo?: PurchaseOrderPO | null;
  initialRequisitions?: PurchaseRequisition[];
  initialOrders?: PurchaseOrderPO[];
  isEdit?: boolean;
  onClose: () => void;
  onSuccess: (createdPo?: PurchaseOrderPO) => void;
  onDraftDiscarded?: (poNumber?: string) => void;
  /** When true, omits outer page-container padding (e.g. when embedded inside ViewOrdersProcurement). */
  embedded?: boolean;
}

export interface CreatePOModalProps {
  open: boolean;
  initialPrId?: number;
  initialPo?: PurchaseOrderPO | null;
  initialRequisitions?: PurchaseRequisition[];
  initialOrders?: PurchaseOrderPO[];
  isEdit?: boolean;
  onClose: () => void;
  onSuccess: (createdPo?: PurchaseOrderPO) => void;
  onDraftDiscarded?: (poNumber?: string) => void;
}

function computeOrderedByPr(orders: PurchaseOrderPO[]): Record<number, Record<number, number>> {
  const result: Record<number, Record<number, number>> = {};
  for (const order of orders) {
    if (!order.prId) continue;
    const st = String(order.status || "");
    if (st === "Cancelled" || st === "Rejected" || st === "Draft") continue;
    if (!result[order.prId]) result[order.prId] = {};
    for (const item of order.items || []) {
      result[order.prId][item.itemId] =
        (result[order.prId][item.itemId] || 0) + (Number(item.poItemQuantity) || 0);
    }
  }
  return result;
}

function computeNextPoNumberPreview(orders: PurchaseOrderPO[]): string {
  const year = new Date().getFullYear();
  let maxSeq = 0;
  for (const o of orders) {
    const match = String(o.poNumber || "").match(/PO-\d{4}-(\d+)/);
    if (match) {
      const num = parseInt(match[1], 10);
      if (num > maxSeq) maxSeq = num;
    }
  }
  return `PO-${year}-${String(maxSeq + 1).padStart(4, "0")}`;
}

interface POFormBodyProps extends CreatePOFormProps {
  active: boolean;
  variant: "page" | "modal";
}

function POFormBody({
  active,
  initialPrId,
  initialPo,
  initialRequisitions,
  initialOrders,
  isEdit = false,
  onClose,
  onSuccess,
  onDraftDiscarded,
  variant,
  embedded = false,
}: POFormBodyProps) {
  const staff = useStaff();

  // Cached ordered quantities per PR (avoids redundant orderedQuantities round-trips)
  const orderedByPrRef = useRef<Record<number, Record<number, number>>>({});
  // Cached supplier -> (itemId -> catalog entry) for the currently selected PR (instant item display)
  const supplierCatalogRef = useRef<
    Map<number, Map<number, { purchaseUomId?: number; purchaseUomName?: string }>>
  >(new Map());

  // Approved Purchase Requisitions
  const [approvedPRs, setApprovedPRs] = useState<PurchaseRequisition[]>([]);
  const [selectedPR, setSelectedPR] = useState<PurchaseRequisition | null>(null);
  const [loadingPRs, setLoadingPRs] = useState(false);

  // Eligible Suppliers for selected PR
  const [eligibleSuppliers, setEligibleSuppliers] = useState<SupplierOption[]>([]);
  const [selectedSupplierId, setSelectedSupplierId] = useState<number | null>(null);
  const [loadingSuppliers, setLoadingSuppliers] = useState(false);

  // Items & Quantities
  const [itemRows, setItemRows] = useState<ItemRow[]>([]);
  const [removedRows, setRemovedRows] = useState<ItemRow[]>([]);
  const [loadingItems, setLoadingItems] = useState(false);
  const [nextPoNumber, setNextPoNumber] = useState<string>(() =>
    initialOrders ? computeNextPoNumberPreview(initialOrders) : ""
  );
  const [notes, setNotes] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isReviewing, setIsReviewing] = useState(false);

  // Post-submit success state (Draft opened in Gmail)
  const [createdOrder, setCreatedOrder] = useState<PurchaseOrderPO | null>(null);
  const [gmailComposeUrl, setGmailComposeUrl] = useState<string>("");
  const [isConfirmedSent, setIsConfirmedSent] = useState(false);
  const [confirmSendOpen, setConfirmSendOpen] = useState(false);
  const [confirmDoneOpen, setConfirmDoneOpen] = useState(false);
  const [confirmLeaveOpen, setConfirmLeaveOpen] = useState(false);
  const [confirmDiscardWaitingOpen, setConfirmDiscardWaitingOpen] = useState(false);

  const [selectedSupplierDetails, setSelectedSupplierDetails] =
    useState<SupplierOption | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  // Keep latest initial lists in refs so background revalidatePath() updates never reset an active form or wipe createdOrder
  const initialRequisitionsRef = useRef(initialRequisitions);
  const initialOrdersRef = useRef(initialOrders);
  initialRequisitionsRef.current = initialRequisitions;
  initialOrdersRef.current = initialOrders;
  const initSessionKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!active) {
      initSessionKeyRef.current = null;
      return;
    }

    const sessionKey = isEdit ? `edit-${initialPo?.poId ?? "none"}` : "create";
    if (initSessionKeyRef.current === sessionKey) {
      return;
    }
    initSessionKeyRef.current = sessionKey;

    if (isEdit && initialPo) {
      setNextPoNumber(initialPo.poNumber);
      setSelectedSupplierId(initialPo.supplierId);
      if (initialPo.supplierId) {
        actionResponse(getSupplierForOrder(initialPo.supplierId)).then((res) => {
          if (res.data?.success && res.data.data) {
            setSelectedSupplierDetails(res.data.data);
          }
        });
      }
      setEligibleSuppliers([
        {
          supplierId: initialPo.supplierId,
          supplierName: initialPo.supplierName,
          email: initialPo.supplierEmail,
          contactPerson: initialPo.supplierContactPerson,
          phone: initialPo.supplierPhone,
          address: initialPo.supplierAddress,
        },
      ]);
      if (initialPo.prId) {
        setSelectedPR({
          prId: initialPo.prId,
          prNumber: initialPo.prNumber || `PR-${initialPo.prId}`,
          requestedBy: initialPo.requestedBy,
          department: "",
          requestDate: initialPo.orderDate,
          requiredDate: initialPo.expectedArrivalDate,
          status: "Approved",
          requestType: "",
          priority: "",
          purpose: "",
          items: [],
        });
      } else {
        setSelectedPR(null);
      }
      setItemRows(
        (initialPo.items || []).map((it) => ({
          itemId: it.itemId,
          itemName: it.itemName,
          uomName: it.purchaseUomName || "Unit",
          purchaseUomId: it.purchaseUomId || 0,
          alreadyOrdered: 0,
          requestedQty: it.poItemQuantity,
          remaining: it.poItemQuantity,
          orderQty: String(it.poItemQuantity),
        }))
      );
      setRemovedRows([]);
      setNotes(initialPo.adminNotes || "");
      setErrors({});
      setIsReviewing(false);
      setCreatedOrder(null);
      setIsConfirmedSent(false);
    } else {
      setSelectedPR(null);
      setEligibleSuppliers([]);
      setSelectedSupplierId(null);
      setSelectedSupplierDetails(null);
      setItemRows([]);
      setRemovedRows([]);
      setNotes("");
      setErrors({});
      setIsReviewing(false);
      setCreatedOrder(null);
      setIsConfirmedSent(false);
      supplierCatalogRef.current = new Map();

      const reqs = initialRequisitionsRef.current;
      const ords = initialOrdersRef.current;
      if (reqs && ords) {
        const orderedMapByPr = computeOrderedByPr(ords);
        orderedByPrRef.current = orderedMapByPr;
        const eligible = reqs.filter((pr) => {
          if (pr.status !== "Approved" || pr.isFullyConvertedToPo) return false;
          const items = pr.items || [];
          if (items.length === 0) return false;
          const orderedMap = orderedMapByPr[pr.prId] || {};
          return items.some(
            (item) => Number(item.requestedQuantity) - (orderedMap[item.itemId] || 0) > 0
          );
        });
        setApprovedPRs(eligible);
        setLoadingPRs(false);
        setNextPoNumber(computeNextPoNumberPreview(ords));
        // Quietly sync exact DB sequence in background without blocking UI
        fetchNextPoNumber();
      } else {
        fetchApprovedPRs();
        fetchNextPoNumber();
      }
    }
  }, [active, isEdit, initialPo]);

  // Pre-warm PDF generator chunks when user enters the review step so PDF download is instant on confirm
  useEffect(() => {
    if (!isReviewing) return;
    void import("jspdf").catch(() => {});
    void import("jspdf-autotable").catch(() => {});
  }, [isReviewing]);

  useEffect(() => {
    if (!isEdit && initialPrId && approvedPRs.length > 0 && !selectedPR) {
      const pr = approvedPRs.find((p) => p.prId === initialPrId);
      if (pr) {
        setSelectedPR(pr);
        fetchEligibleSuppliers(pr);
      }
    }
  }, [initialPrId, approvedPRs, isEdit, selectedPR]);

  const fetchApprovedPRs = async () => {
    setLoadingPRs(true);
    try {
      const res = await procurement.listRequisitions("Approved");
      if (res.data?.success) {
        const prs: PurchaseRequisition[] = res.data.data || [];
        // Ensure only PRs with remaining un-ordered balance > 0 are shown
        const checks = await Promise.all(
          prs.map(async (pr) => {
            const items = pr.items || [];
            if (items.length === 0) return null;
            try {
              const ordRes = await procurement.orderedQuantities(pr.prId);
              const orderedMap: Record<number, number> = {};
              if (ordRes.data?.success && Array.isArray(ordRes.data.data)) {
                (ordRes.data.data as { itemId: number; orderedQty?: number }[]).forEach((o) => {
                  orderedMap[o.itemId] = Number(o.orderedQty) || 0;
                });
              }
              orderedByPrRef.current[pr.prId] = orderedMap;
              const hasRemaining = items.some(
                (item) => Number(item.requestedQuantity) - (orderedMap[item.itemId] || 0) > 0
              );
              return hasRemaining ? pr : null;
            } catch {
              return pr;
            }
          })
        );
        setApprovedPRs(checks.filter((pr): pr is PurchaseRequisition => pr !== null));
      }
    } catch {
      setErrors((p) => ({
        ...p,
        general: "Purchase Requisitions could not be loaded. Please retry.",
      }));
    } finally {
      setLoadingPRs(false);
    }
  };

  const fetchNextPoNumber = async () => {
    try {
      const res = await procurement.nextOrderNumber();
      if (res.data?.success) {
        setNextPoNumber(res.data.data);
      }
    } catch {
      // Non-critical preview number
    }
  };

  const fetchEligibleSuppliers = async (pr: PurchaseRequisition) => {
    setLoadingSuppliers(true);
    setEligibleSuppliers([]);
    supplierCatalogRef.current = new Map();
    try {
      let orderedMap = orderedByPrRef.current[pr.prId];
      if (!orderedMap) {
        orderedMap = {};
        try {
          const ordRes = await procurement.orderedQuantities(pr.prId);
          if (ordRes.data?.success && Array.isArray(ordRes.data.data)) {
            (ordRes.data.data as { itemId: number; orderedQty?: number }[]).forEach((o) => {
              orderedMap[o.itemId] = Number(o.orderedQty) || 0;
            });
          }
          orderedByPrRef.current[pr.prId] = orderedMap;
        } catch {}
      }

      // Only look up suppliers for PR items that still have remaining un-ordered quantity > 0
      const remainingItemIds = (pr.items || [])
        .filter((i) => Number(i.requestedQuantity) - (orderedMap[i.itemId] || 0) > 0)
        .map((i) => i.itemId);
      const itemIds = remainingItemIds.length > 0 ? remainingItemIds : (pr.items || []).map((i) => i.itemId);

      // Single batched DB query for all PR items -> returns both supplier details and per-supplier item catalog
      const res = await actionResponse(supplierItemsForItems(itemIds));
      const supplierMap: Map<number, SupplierOption> = new Map();
      const catalogBySupplier: Map<
        number,
        Map<number, { purchaseUomId?: number; purchaseUomName?: string }>
      > = new Map();

      if (res.data?.success && Array.isArray(res.data.data)) {
        type BatchedSupplierItem = SupplierOption & {
          itemId: number;
          purchaseUomId?: number;
          purchaseUomName?: string;
          purchaseUomAbbr?: string;
        };
        (res.data.data as BatchedSupplierItem[]).forEach((s) => {
          if (!supplierMap.has(s.supplierId)) {
            supplierMap.set(s.supplierId, {
              supplierId: s.supplierId,
              supplierName: s.supplierName,
              email: s.email,
              contactPerson: s.contactPerson,
              phone: s.phone,
              address: s.address,
            });
          }
          let itemsForSup = catalogBySupplier.get(s.supplierId);
          if (!itemsForSup) {
            itemsForSup = new Map();
            catalogBySupplier.set(s.supplierId, itemsForSup);
          }
          if (!itemsForSup.has(Number(s.itemId))) {
            itemsForSup.set(Number(s.itemId), {
              purchaseUomId: s.purchaseUomId,
              purchaseUomName: s.purchaseUomName || s.purchaseUomAbbr,
            });
          }
        });
      }

      supplierCatalogRef.current = catalogBySupplier;
      setEligibleSuppliers(Array.from(supplierMap.values()));
    } catch {
      setErrors((p) => ({
        ...p,
        general: "Supplier choices could not be loaded. Please retry.",
      }));
    } finally {
      setLoadingSuppliers(false);
    }
  };

  const fetchItemsForSupplier = async (supplierId: number, pr: PurchaseRequisition) => {
    setLoadingItems(true);
    try {
      const [catalogRes, orderedRes] = await Promise.all([
        actionResponse(supplierItemsBySupplier(supplierId)),
        procurement.orderedQuantities(pr.prId),
      ]);

      const catalog: { itemId: number; purchaseUomName?: string; purchaseUomId?: number }[] =
        catalogRes.data?.success && Array.isArray(catalogRes.data.data) ? catalogRes.data.data : [];
      const suppliedItemIds = new Set(catalog.map((c) => Number(c.itemId)));
      const orderedMap: Record<number, number> = {};
      if (orderedRes.data?.success && Array.isArray(orderedRes.data.data)) {
        (orderedRes.data.data as { itemId: number; orderedQty?: number }[]).forEach((o) => {
          orderedMap[o.itemId] = Number(o.orderedQty) || 0;
        });
      }

      // Show only PR items that this supplier actually supplies (and still need ordering or are in their catalog)
      const rows: ItemRow[] = (pr.items || [])
        .filter((prItem) => suppliedItemIds.has(Number(prItem.itemId)))
        .map((prItem) => {
          const catalogEntry = catalog.find((c) => Number(c.itemId) === Number(prItem.itemId));
          const alreadyOrdered = orderedMap[prItem.itemId] || 0;
          const remaining = Math.max(0, prItem.requestedQuantity - alreadyOrdered);

          return {
            itemId: prItem.itemId,
            itemName: prItem.itemName,
            uomName: prItem.uomName || catalogEntry?.purchaseUomName || "Unit",
            purchaseUomId: prItem.purchaseUomId || catalogEntry?.purchaseUomId || 1,
            alreadyOrdered,
            requestedQty: prItem.requestedQuantity,
            remaining,
            orderQty: remaining > 0 ? String(remaining) : "0",
          };
        });

      setItemRows(rows);
      setRemovedRows([]);
    } catch {
      setErrors((p) => ({ ...p, general: "Items could not be loaded. Please retry." }));
    } finally {
      setLoadingItems(false);
    }
  };

  const handleSelectPR = (prIdValue: string) => {
    const id = Number(prIdValue);
    const pr = approvedPRs.find((p) => p.prId === id) || null;
    setSelectedPR(pr);
    setSelectedSupplierId(null);
    setSelectedSupplierDetails(null);
    setEligibleSuppliers([]);
    setItemRows([]);
    setRemovedRows([]);
    setErrors({});
    if (pr) {
      fetchEligibleSuppliers(pr);
    }
  };

  const handleSelectSupplier = async (supplierIdValue: string) => {
    const supplierId = Number(supplierIdValue);
    if (!supplierId) {
      setSelectedSupplierId(null);
      setSelectedSupplierDetails(null);
      setItemRows([]);
      setRemovedRows([]);
      return;
    }

    setSelectedSupplierId(supplierId);
    setErrors({});
    const quickSup = eligibleSuppliers.find((s) => s.supplierId === supplierId) || null;
    setSelectedSupplierDetails(quickSup);

    // Instant item population from the batched supplier-item catalog (0ms, zero extra DB calls!)
    if (selectedPR) {
      const cachedCatalog = supplierCatalogRef.current.get(supplierId);
      const cachedOrdered = orderedByPrRef.current[selectedPR.prId];
      if (cachedCatalog && cachedOrdered) {
        const rows: ItemRow[] = (selectedPR.items || [])
          .filter((prItem) => cachedCatalog.has(Number(prItem.itemId)))
          .map((prItem) => {
            const catalogEntry = cachedCatalog.get(Number(prItem.itemId));
            const alreadyOrdered = cachedOrdered[prItem.itemId] || 0;
            const remaining = Math.max(0, prItem.requestedQuantity - alreadyOrdered);
            return {
              itemId: prItem.itemId,
              itemName: prItem.itemName,
              uomName: prItem.uomName || catalogEntry?.purchaseUomName || "Unit",
              purchaseUomId: prItem.purchaseUomId || catalogEntry?.purchaseUomId || 1,
              alreadyOrdered,
              requestedQty: prItem.requestedQuantity,
              remaining,
              orderQty: remaining > 0 ? String(remaining) : "0",
            };
          });
        setItemRows(rows);
        setRemovedRows([]);
      } else {
        void fetchItemsForSupplier(supplierId, selectedPR);
      }
    }

    // Only fetch full supplier details if missing from eligibleSuppliers
    if (!quickSup || (!quickSup.email && !quickSup.contactPerson && !quickSup.phone)) {
      try {
        const res = await actionResponse(getSupplierForOrder(supplierId));
        if (res.data?.success && res.data.data) {
          setSelectedSupplierDetails(res.data.data);
        }
      } catch {
        // Fallback already assigned from eligibleSuppliers
      }
    }
  };

  const updateRow = (idx: number, value: string) => {
    if (value !== "" && !/^\d*\.?\d{0,3}$/.test(value)) return;
    const targetRow = itemRows[idx];
    setItemRows((prev) => prev.map((row, i) => (i === idx ? { ...row, orderQty: value } : row)));
    setErrors((prev) => {
      const copy = { ...prev };
      delete copy.items;
      const qty = parseFloat(value);
      if (value === "" || isNaN(qty) || qty < 0) {
        copy[`qty_${idx}`] = "Required";
      } else if (!isEdit && targetRow && qty > targetRow.remaining) {
        copy[`qty_${idx}`] = `Cannot exceed remaining (${targetRow.remaining})`;
      } else {
        delete copy[`qty_${idx}`];
      }
      return copy;
    });
  };

  const handleRemoveRow = (idx: number) => {
    setItemRows((prev) => {
      const target = prev[idx];
      if (target) {
        setRemovedRows((r) => (r.some((x) => x.itemId === target.itemId) ? r : [...r, target]));
      }
      return prev.filter((_, i) => i !== idx);
    });
    setErrors({});
  };

  const handleRestoreRemovedRows = () => {
    if (removedRows.length === 0) return;
    setItemRows((prev) => {
      const existingIds = new Set(prev.map((r) => r.itemId));
      const toAdd = removedRows.filter((r) => !existingIds.has(r.itemId));
      return [...prev, ...toAdd];
    });
    setRemovedRows([]);
    setErrors({});
  };

  const validate = () => {
    const errs: Record<string, string> = {};
    if (!isEdit && !selectedPR) {
      errs.pr = "Please select an approved Purchase Requisition.";
    }
    if (!selectedSupplierId) {
      errs.supplier = "Please select a Supplier.";
    }
    const hasAnyQty = itemRows.some((row) => (parseFloat(row.orderQty) || 0) > 0);
    if (!hasAnyQty) {
      errs.items = "Please enter an order quantity greater than 0 for at least one item.";
    }
    itemRows.forEach((row, idx) => {
      const qty = parseFloat(row.orderQty);
      if (row.orderQty === "" || isNaN(qty) || qty < 0) {
        errs[`qty_${idx}`] = "Required";
      } else if (!isEdit && qty > row.remaining) {
        errs[`qty_${idx}`] = `Cannot exceed remaining (${row.remaining})`;
      }
    });
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const isFormValid = useMemo(() => {
    if (!isEdit && !selectedPR) return false;
    if (!selectedSupplierId) return false;
    const activeRows = itemRows.filter((r) => (parseFloat(r.orderQty) || 0) > 0);
    if (activeRows.length === 0) return false;
    return activeRows.every((r) => {
      const qty = parseFloat(r.orderQty) || 0;
      if (!isEdit && qty > r.remaining) return false;
      return true;
    });
  }, [selectedPR, selectedSupplierId, itemRows, isEdit]);

  const selectedSupplier: SupplierOption | null =
    selectedSupplierDetails ||
    eligibleSuppliers.find((s) => s.supplierId === selectedSupplierId) ||
    (initialPo
      ? {
          supplierId: initialPo.supplierId,
          supplierName: initialPo.supplierName,
          email: initialPo.supplierEmail,
          contactPerson: initialPo.supplierContactPerson,
          phone: initialPo.supplierPhone,
          address: initialPo.supplierAddress,
        }
      : null);

  const handleDownloadCreatedPdf = async (order: PurchaseOrderPO) => {
    setDownloadingPdf(true);
    try {
      await downloadPurchaseOrderPdf(order);
    } catch (e) {
      console.error("Download PDF failed:", e);
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleConfirmSendToSupplier = async () => {
    setSubmitting(true);
    setErrors({});
    // Open tab synchronously on click so the browser never blocks it as a popup,
    // and render an immediate loading screen instead of a blank white tab while saving.
    const gmailTab = typeof window !== "undefined" ? window.open("", "_blank") : null;
    if (gmailTab && !gmailTab.closed) {
      try {
        gmailTab.document.open();
        gmailTab.document.write(
          `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Preparing Gmail Draft — Bren Raphael's</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#faf9fc;color:#1f1b24}.card{text-align:center;padding:32px 36px;border-radius:14px;background:#fff;border:1px solid #e7e3ee;box-shadow:0 6px 24px rgba(17,12,28,.06);max-width:380px;width:calc(100% - 32px)}.spinner{width:34px;height:34px;border:3px solid #ece8f3;border-top-color:#6d28d9;border-radius:50%;animation:spin .75s linear infinite;margin:0 auto 18px}@keyframes spin{to{transform:rotate(360deg)}}h1{font-size:16px;font-weight:600;margin:0 0 8px}p{font-size:13px;color:#6b6475;margin:0;line-height:1.55}</style></head><body><div class="card"><div class="spinner"></div><h1>Preparing your Gmail draft...</h1><p>Saving your Purchase Order and opening Gmail. You will be redirected automatically in a moment.</p></div></body></html>`
        );
        gmailTab.document.close();
      } catch {
        // Ignore browser restrictions on newly opened window document
      }
    }

    try {
      const activeRows = itemRows.filter((row) => (parseFloat(row.orderQty) || 0) > 0);
      const payload = {
        prId: selectedPR?.prId ?? initialPo?.prId ?? null,
        supplierId: selectedSupplierId,
        expectedArrivalDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
        paymentType: "Cash",
        requestedBy: staff.name,
        initialStatus: "Pending Approval",
        emailConfirmed: false,
        items: activeRows.map((row) => ({
          itemId: row.itemId,
          poItemQuantity: parseFloat(row.orderQty),
          purchaseUomId: row.purchaseUomId || undefined,
        })),
      };

      const res =
        isEdit && initialPo?.poId
          ? await procurement.updateOrder(initialPo.poId, payload)
          : await procurement.createOrder(payload);

      if (res.data?.success) {
        const created: PurchaseOrderPO = res.data.data;
        const poNum = created?.poNumber || nextPoNumber || "Purchase Order";
        const prRef = selectedPR?.prNumber || initialPo?.prNumber || "N/A";

        // Build clean, formal email body (direct questions, no brackets/underscores/dots)
        const orderDetailsLines = activeRows
          .map((r, i) => `${i + 1}. ${r.itemName} - ${r.orderQty} ${r.uomName}`)
          .join("\n");

        const contactName = selectedSupplier?.contactPerson
          ? `Mr./Ms. ${selectedSupplier.contactPerson}`
          : selectedSupplier?.supplierName || "Valued Supplier Partner";
        const supplierCompany = selectedSupplier?.supplierName || "your company";

        const notesSection = notes.trim()
          ? `\nAdditional Notes / Instructions:\n${notes.trim()}\n`
          : "";

        const supplierEmail = selectedSupplier?.email?.trim() || "";
        const emailSubject = `Purchase Order ${poNum} - Bren Raphael's Ube Jam & Halaya`;
        const emailBody =
          `Dear ${contactName},\n\n` +
          `Good day!\n\n` +
          `On behalf of Bren Raphael's Ube Jam & Halaya, we would like to formally place Purchase Order No. ${poNum} (Ref. ${prRef}) with ${supplierCompany}. Please find the official Purchase Order document (${poNum}.pdf) attached to this email for your reference.\n\n` +
          `Requested Order Particulars:\n` +
          `${orderDetailsLines}\n` +
          `${notesSection}\n` +
          `To confirm this order, kindly reply to this email with the following details:\n` +
          `1. The exact quantity you can accommodate for each requested item.\n` +
          `2. The total price for each item and the overall total order amount.\n` +
          `3. Your committed delivery date.\n` +
          `4. The full name, position, and contact number of the authorized representative confirming this order.\n\n` +
          `Should you have any questions, please feel free to reach out to us.\n\n` +
          `Thank you very much, and we look forward to your confirmation.\n\n` +
          `Respectfully,\n\n` +
          `${staff.name || "Vince Neil Madeja"}\n` +
          `Inventory Management & Procurement\n` +
          `Bren Raphael's Ube Jam & Halaya`;

        const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(supplierEmail)}&su=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(emailBody)}`;

        if (gmailTab && !gmailTab.closed) {
          gmailTab.location.replace(gmailUrl);
        } else if (typeof window !== "undefined") {
          window.open(gmailUrl, "_blank");
        }

        // Transition immediately to the confirmation view so the user never waits on PDF generation
        setGmailComposeUrl(gmailUrl);
        setCreatedOrder(created);
        setIsConfirmedSent(false);
        setIsReviewing(false);

        // Auto-download the printable Purchase Order PDF in parallel so the user can attach it
        void handleDownloadCreatedPdf(created);
      } else {
        if (gmailTab && !gmailTab.closed) gmailTab.close();
        setErrors((p) => ({
          ...p,
          general: res.data?.message || "Failed to create Purchase Order.",
        }));
      }
    } catch (e: unknown) {
      if (gmailTab && !gmailTab.closed) gmailTab.close();
      setErrors((p) => ({
        ...p,
        general: e instanceof Error ? e.message : "Failed to create Purchase Order.",
      }));
    } finally {
      setSubmitting(false);
    }
  };

  const handleMarkAsSentInGmail = async () => {
    if (!createdOrder) return;
    setSubmitting(true);
    try {
      const res = await procurement.setOrderStatus(createdOrder.poId, {
        status: "Pending Approval",
        emailConfirmed: true,
      });
      const updatedOrder: PurchaseOrderPO = res.data?.data || {
        ...createdOrder,
        status: "Pending Approval",
        emailConfirmed: true,
      };
      setIsConfirmedSent(true);
      onSuccess(updatedOrder);
      setCreatedOrder(null);
      onClose();
    } catch (e: unknown) {
      setErrors((p) => ({
        ...p,
        general: e instanceof Error ? e.message : "Failed to mark Purchase Order as sent.",
      }));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelOrCloseWhileWaiting = async () => {
    const pendingOrder = createdOrder && !isConfirmedSent ? createdOrder : null;
    setIsReviewing(false);
    setCreatedOrder(null);
    setIsConfirmedSent(false);
    if (pendingOrder) {
      // Keep the PO in Pending Approval (no Draft rollback); user can confirm email send later from PO Details
      onSuccess({ ...pendingOrder, status: "Pending Approval", emailConfirmed: false });
    }
    onClose();
  };

  const handleCloseAction = () => {
    if (createdOrder && !isConfirmedSent) {
      setConfirmDiscardWaitingOpen(true);
      return;
    }
    if (variant === "page") {
      setConfirmLeaveOpen(true);
      return;
    }
    setIsReviewing(false);
    setCreatedOrder(null);
    setIsConfirmedSent(false);
    onClose();
  };

  const executeLeaveForm = () => {
    setConfirmLeaveOpen(false);
    setIsReviewing(false);
    setCreatedOrder(null);
    setIsConfirmedSent(false);
    onClose();
  };

  const reviewItems = itemRows.filter((row) => (parseFloat(row.orderQty) || 0) > 0);
  const sentOrderItems =
    createdOrder && createdOrder.items && createdOrder.items.length > 0
      ? createdOrder.items.map((it) => ({
          itemName: it.itemName,
          uomName: it.purchaseUomName || "Unit",
          orderQty: String(it.poItemQuantity),
        }))
      : reviewItems;
  const resolvedSupplierName =
    createdOrder?.supplierName ||
    selectedSupplier?.supplierName ||
    initialPo?.supplierName ||
    "—";
  const resolvedSupplierEmail =
    createdOrder?.supplierEmail ||
    selectedSupplier?.email ||
    initialPo?.supplierEmail ||
    "";
  const resolvedContactPerson =
    createdOrder?.supplierContactPerson ||
    selectedSupplier?.contactPerson ||
    initialPo?.supplierContactPerson ||
    "";
  const resolvedSupplierPhone =
    createdOrder?.supplierPhone ||
    selectedSupplier?.phone ||
    initialPo?.supplierPhone ||
    "";
  const resolvedSupplierAddress =
    createdOrder?.supplierAddress ||
    selectedSupplier?.address ||
    initialPo?.supplierAddress ||
    "";

  const containerClasses =
    variant === "page"
      ? embedded
        ? "space-y-6 pb-12 animate-page-in"
        : "page-container px-4 sm:px-8 w-full space-y-6 pb-12 animate-page-in"
      : "w-full min-w-0 space-y-5";

  return (
    <div className={containerClasses}>
      {/* Page Header & Top-Right Action Bar (Page Mode — matching CreateGrnForm) */}
      {variant === "page" && (
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="type-page-title text-ink">
                {createdOrder
                  ? "Confirm purchase order sent"
                  : isReviewing
                  ? "Review purchase order"
                  : isEdit
                  ? `Edit purchase order — ${initialPo?.poNumber}`
                  : "New purchase order"}
              </h1>
              {createdOrder && (
                <span className="inline-flex items-center rounded-pill bg-status-amber-bg px-2.5 py-0.5 type-badge text-status-amber-fg">
                  Awaiting Gmail confirmation
                </span>
              )}
            </div>
            <p className="type-body text-ink-muted">
              {createdOrder
                ? `Attach ${createdOrder.poNumber}.pdf in Gmail, send the email to ${resolvedSupplierName}, then confirm sent.`
                : isReviewing
                ? "Verify the supplier, recipient email, and order quantities before preparing the Gmail draft and PDF."
                : "Order ingredients, packaging or tools from a supplier."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {createdOrder ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  disabled={submitting}
                  onClick={() => setConfirmDiscardWaitingOpen(true)}
                  className="rounded-control border border-border bg-surface px-3.5 h-9 type-label-button-sm text-ink hover:bg-subtle shadow-none cursor-pointer"
                >
                  Leave for Now
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={downloadingPdf}
                  onClick={() => void handleDownloadCreatedPdf(createdOrder)}
                  className="rounded-control border border-border bg-surface px-3.5 h-9 type-label-button-sm text-ink hover:bg-subtle shadow-none cursor-pointer"
                >
                  {downloadingPdf ? "Downloading..." : "Download PDF"}
                </Button>
                <a
                  href={gmailComposeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center rounded-control border border-border bg-surface px-3.5 h-9 type-label-button-sm text-ink hover:bg-subtle transition-colors cursor-pointer"
                >
                  Open Gmail Draft
                </a>
                <Button
                  type="button"
                  disabled={submitting}
                  onClick={() => setConfirmDoneOpen(true)}
                  className="rounded-control bg-primary text-on-brand px-4 h-9 type-label-button-sm hover:bg-primary-hover shadow-none cursor-pointer disabled:opacity-50"
                >
                  {submitting ? "Confirming..." : "Confirm Sent"}
                </Button>
              </>
            ) : isReviewing ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsReviewing(false)}
                  disabled={submitting}
                  className="rounded-control border border-border bg-surface px-3.5 h-9 type-label-button-sm text-ink hover:bg-subtle shadow-none cursor-pointer"
                >
                  Back to Edit
                </Button>
                <Button
                  type="button"
                  disabled={submitting}
                  onClick={() => setConfirmSendOpen(true)}
                  className="rounded-control bg-primary text-on-brand px-4 h-9 type-label-button-sm hover:bg-primary-hover shadow-none cursor-pointer disabled:opacity-50"
                >
                  {submitting ? "Preparing Gmail Draft..." : "Confirm & Send to Supplier"}
                </Button>
              </>
            ) : (
              <>
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleCloseAction}
                  disabled={submitting}
                  className="rounded-control border border-border bg-surface px-3.5 h-9 type-label-button-sm text-ink hover:bg-subtle shadow-none cursor-pointer"
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  disabled={submitting || !isFormValid}
                  onClick={() => {
                    if (validate()) {
                      setIsReviewing(true);
                    }
                  }}
                  className="rounded-control bg-primary text-on-brand px-4 h-9 type-label-button-sm hover:bg-primary-hover shadow-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Send order
                </Button>
              </>
            )}
          </div>
        </div>
      )}

      {/* General Error Banner */}
      {errors.general && (
        <div
          role="alert"
          className="rounded-control border border-notice-danger-border bg-notice-danger-bg px-4 py-3 type-caption text-notice-danger-text flex items-center justify-between gap-3"
        >
          <span className="font-medium">{errors.general}</span>
          <button
            type="button"
            onClick={() =>
              setErrors((prev) => {
                const c = { ...prev };
                delete c.general;
                return c;
              })
            }
            className="font-semibold underline ml-2 shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {createdOrder ? (
        /* Post-Submit Waiting for Gmail Send Confirmation View */
        <div
          className={
            variant === "page"
              ? "grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_300px] 2xl:grid-cols-[minmax(0,1fr)_360px] gap-6 items-start"
              : "space-y-5"
          }
        >
          {/* Left Column: Checklist + Ordered Items */}
          <div className="min-w-0 space-y-6">
            {/* Gmail Send Steps Card */}
            <div className="rounded-card border border-border bg-surface p-6 space-y-4">
              <div>
                <h2 className="type-subsection text-ink">
                  Complete sending {createdOrder.poNumber} in Gmail
                </h2>
                <p className="mt-1 type-caption text-ink-muted">
                  Your purchase order has been saved and Gmail has opened in a new tab. Complete
                  these steps before clicking Confirm Sent.
                </p>
              </div>

              <ol className="divide-y divide-divider">
                <li className="flex items-start gap-3 py-3 first:pt-1 last:pb-1">
                  <span className="type-body-secondary text-ink-muted shrink-0 w-5">1.</span>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="type-body-secondary font-medium text-ink">
                      Attach the official Purchase Order PDF
                    </p>
                    <p className="type-caption text-ink-muted">
                      Attach {createdOrder.poNumber}.pdf from your downloads folder to the Gmail
                      draft.{" "}
                      <button
                        type="button"
                        disabled={downloadingPdf}
                        onClick={() => void handleDownloadCreatedPdf(createdOrder)}
                        className="font-medium text-primary hover:underline cursor-pointer disabled:opacity-50"
                      >
                        {downloadingPdf ? "Downloading..." : "Download PDF again"}
                      </button>
                    </p>
                  </div>
                </li>

                <li className="flex items-start gap-3 py-3 first:pt-1 last:pb-1">
                  <span className="type-body-secondary text-ink-muted shrink-0 w-5">2.</span>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="type-body-secondary font-medium text-ink">
                      Review and send the email in Gmail
                    </p>
                    <p className="type-caption text-ink-muted">
                      Check the pre-filled message and supplier questionnaire for{" "}
                      {resolvedSupplierName}, then click Send in Gmail.
                    </p>
                  </div>
                </li>

                <li className="flex items-start gap-3 py-3 first:pt-1 last:pb-1">
                  <span className="type-body-secondary text-ink-muted shrink-0 w-5">3.</span>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="type-body-secondary font-medium text-ink">
                      Confirm that the email has been sent
                    </p>
                    <p className="type-caption text-ink-muted">
                      Once sent in Gmail, click Confirm Sent above to unlock order approval when
                      the supplier replies.
                    </p>
                  </div>
                </li>
              </ol>
            </div>

            {/* Ordered Items Card */}
            <div className="rounded-card border border-border bg-surface p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="type-subsection text-ink">Ordered items</h2>
                <span className="type-caption font-medium text-ink-muted">
                  {sentOrderItems.length} {sentOrderItems.length === 1 ? "item" : "items"}
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-divider">
                      <th className="pb-2.5 pt-1 pr-3 type-table-header text-ink-muted font-medium">
                        Item
                      </th>
                      <th className="pb-2.5 pt-1 px-3 type-table-header text-ink-muted font-medium">
                        Unit
                      </th>
                      <th className="pb-2.5 pt-1 pl-3 type-table-header text-ink-muted font-medium text-right">
                        Order quantity
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-divider">
                    {sentOrderItems.map((row, idx) => (
                      <tr key={idx} className="hover:bg-page transition-colors">
                        <td className="py-3 pr-3 type-body-secondary font-medium text-ink">
                          {row.itemName}
                        </td>
                        <td className="py-3 px-3 type-body-secondary text-ink-muted">
                          {row.uomName}
                        </td>
                        <td className="py-3 pl-3 text-right type-body-secondary font-medium text-ink">
                          {Number(row.orderQty).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Right Column: Order Summary + Supplier Recipient */}
          <div className="space-y-6 xl:sticky xl:top-5">
            <div className="rounded-card border border-border bg-surface p-6 space-y-4">
              <h2 className="type-subsection text-ink">Order summary</h2>
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3 type-body-secondary">
                  <span className="text-ink-muted">Purchase Order No.</span>
                  <span className="font-medium text-ink text-right select-all">
                    {createdOrder.poNumber}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 type-body-secondary">
                  <span className="text-ink-muted">Purchase Requisition</span>
                  <span className="font-medium text-ink text-right">
                    {createdOrder.prNumber || selectedPR?.prNumber || initialPo?.prNumber || "—"}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 type-body-secondary">
                  <span className="text-ink-muted">Status</span>
                  <span className="font-medium text-ink text-right">Pending Approval</span>
                </div>
              </div>
            </div>

            <div className="rounded-card border border-border bg-surface p-6 space-y-4">
              <h2 className="type-subsection text-ink">Supplier recipient</h2>
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3 type-body-secondary">
                  <span className="text-ink-muted shrink-0">Supplier</span>
                  <span className="font-medium text-ink text-right break-words">
                    {resolvedSupplierName}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-3 type-body-secondary">
                  <span className="text-ink-muted shrink-0">Contact person</span>
                  <span className="font-medium text-ink text-right break-words">
                    {resolvedContactPerson || "—"}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-3 type-body-secondary">
                  <span className="text-ink-muted shrink-0">Email</span>
                  <span className="font-medium text-ink text-right break-all">
                    {resolvedSupplierEmail || "No email registered"}
                  </span>
                </div>
                {resolvedSupplierPhone && (
                  <div className="flex items-start justify-between gap-3 type-body-secondary">
                    <span className="text-ink-muted shrink-0">Phone</span>
                    <span className="font-medium text-ink text-right">
                      {resolvedSupplierPhone}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Modal Mode Footer */}
          {variant === "modal" && (
            <div className="flex flex-wrap items-center justify-end gap-2 pt-4 border-t border-divider">
              <Button
                type="button"
                variant="outline"
                disabled={submitting}
                onClick={() => setConfirmDiscardWaitingOpen(true)}
                className="rounded-control border border-border bg-surface px-3.5 h-9 type-label-button-sm text-ink hover:bg-subtle shadow-none cursor-pointer"
              >
                Leave for Now
              </Button>
              <a
                href={gmailComposeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center rounded-control border border-border bg-surface px-3.5 h-9 type-label-button-sm text-ink hover:bg-subtle transition-colors cursor-pointer"
              >
                Open Gmail Draft
              </a>
              <Button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmDoneOpen(true)}
                className="rounded-control bg-primary text-on-brand px-4 h-9 type-label-button-sm hover:bg-primary-hover shadow-none cursor-pointer disabled:opacity-50"
              >
                {submitting ? "Confirming..." : "Confirm Sent"}
              </Button>
            </div>
          )}
        </div>
      ) : isReviewing ? (
        /* Review Purchase Order Step */
        <div
          className={
            variant === "page"
              ? "grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_300px] 2xl:grid-cols-[minmax(0,1fr)_360px] gap-6 items-start"
              : "space-y-5"
          }
        >
          {/* Left Column: Order Summary + Items to Order */}
          <div className="min-w-0 space-y-6">
            {/* Card 1: Order Details Summary */}
            <div className="rounded-card border border-border bg-surface p-6 space-y-5">
              <h2 className="type-subsection text-ink">Purchase order summary</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <span className="mb-1.5 block type-label-field text-ink-strong">
                    Purchase Order Number
                  </span>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink select-all">
                    {nextPoNumber || "Auto-assigned"}
                  </div>
                </div>
                <div>
                  <span className="mb-1.5 block type-label-field text-ink-strong">
                    Purchase Requisition
                  </span>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink">
                    {selectedPR?.prNumber || initialPo?.prNumber || "—"}
                  </div>
                </div>
                <div>
                  <span className="mb-1.5 block type-label-field text-ink-strong">
                    Prepared by
                  </span>
                  <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink truncate">
                    {staff.name || "—"}
                  </div>
                </div>
              </div>

              {notes.trim() && (
                <div>
                  <span className="mb-1.5 block type-label-field text-ink-strong">
                    Notes for supplier
                  </span>
                  <div className="rounded-control border border-input bg-page px-3.5 py-2.5 type-body-secondary text-ink whitespace-pre-wrap">
                    {notes.trim()}
                  </div>
                </div>
              )}
            </div>

            {/* Card 2: Items to Order */}
            <div className="rounded-card border border-border bg-surface p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="type-subsection text-ink">Items to order</h2>
                  <p className="mt-1 type-caption text-ink-muted">
                    Confirm the item list and quantities before generating the PDF and Gmail draft.
                  </p>
                </div>
                <span className="type-caption font-medium text-ink-muted shrink-0">
                  {reviewItems.length} {reviewItems.length === 1 ? "item" : "items"}
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-divider">
                      <th className="pb-2.5 pt-1 pr-3 type-table-header text-ink-muted font-medium">
                        Item
                      </th>
                      <th className="pb-2.5 pt-1 px-3 type-table-header text-ink-muted font-medium">
                        Unit
                      </th>
                      <th className="pb-2.5 pt-1 pl-3 type-table-header text-ink-muted font-medium text-right">
                        Order quantity
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-divider">
                    {reviewItems.map((row, idx) => (
                      <tr key={row.itemId ?? idx} className="hover:bg-page transition-colors">
                        <td className="py-3 pr-3 type-body-secondary font-medium text-ink">
                          {row.itemName}
                        </td>
                        <td className="py-3 px-3 type-body-secondary text-ink-muted">
                          {row.uomName}
                        </td>
                        <td className="py-3 pl-3 text-right type-body-secondary font-medium text-ink">
                          {Number(row.orderQty).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Right Column: Supplier Recipient + What Happens Next */}
          <div className="space-y-6 xl:sticky xl:top-5">
            {/* Card 1: Supplier & Email Recipient */}
            <div className="rounded-card border border-border bg-surface p-6 space-y-4">
              <h2 className="type-subsection text-ink">Supplier recipient</h2>

              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3 type-body-secondary">
                  <span className="text-ink-muted shrink-0">Supplier</span>
                  <span className="font-medium text-ink text-right break-words">
                    {resolvedSupplierName}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-3 type-body-secondary">
                  <span className="text-ink-muted shrink-0">Contact person</span>
                  <span className="font-medium text-ink text-right break-words">
                    {resolvedContactPerson || "—"}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-3 type-body-secondary">
                  <span className="text-ink-muted shrink-0">Email</span>
                  <span className="font-medium text-ink text-right break-all">
                    {resolvedSupplierEmail || "No email registered"}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-3 type-body-secondary">
                  <span className="text-ink-muted shrink-0">Phone</span>
                  <span className="font-medium text-ink text-right">
                    {resolvedSupplierPhone || "—"}
                  </span>
                </div>
                {resolvedSupplierAddress && (
                  <div className="flex items-start justify-between gap-3 type-body-secondary">
                    <span className="text-ink-muted shrink-0">Address</span>
                    <span className="font-medium text-ink text-right break-words">
                      {resolvedSupplierAddress}
                    </span>
                  </div>
                )}
              </div>

              {!resolvedSupplierEmail && (
                <div className="flex items-start gap-2 rounded-control border border-status-amber-border bg-status-amber-bg p-3 type-caption text-status-amber-fg">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    No supplier email is on file. You will need to enter the recipient email
                    manually in Gmail.
                  </span>
                </div>
              )}
            </div>

            {/* Card 2: What Happens Next */}
            <div className="rounded-card border border-border bg-surface p-6 space-y-3.5">
              <h2 className="type-subsection text-ink">What happens next</h2>
              <ol className="space-y-2.5 type-caption text-ink-secondary leading-relaxed">
                <li className="flex items-start gap-2">
                  <span className="text-ink-muted shrink-0">1.</span>
                  <span>Saves this purchase order as Pending Approval.</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-ink-muted shrink-0">2.</span>
                  <span>Downloads {nextPoNumber || "the official"}.pdf for you to attach.</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-ink-muted shrink-0">3.</span>
                  <span>
                    Opens Gmail in a new tab with the formal email and supplier questionnaire ready
                    to send.
                  </span>
                </li>
              </ol>
            </div>
          </div>

          {variant === "modal" && (
            <div className="flex justify-end gap-2 pt-4 border-t border-divider">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsReviewing(false)}
                disabled={submitting}
                className="rounded-control border border-border bg-surface px-3.5 h-9 type-label-button-sm text-ink hover:bg-subtle shadow-none cursor-pointer"
              >
                Back to Edit
              </Button>
              <Button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmSendOpen(true)}
                className="rounded-control bg-primary text-on-brand px-4 h-9 type-label-button-sm hover:bg-primary-hover shadow-none cursor-pointer disabled:opacity-50"
              >
                {submitting ? "Preparing Gmail Draft..." : "Confirm & Send to Supplier"}
              </Button>
            </div>
          )}
        </div>
      ) : (
        /* Main Single-Page Layout (Form · New purchase order) */
        <>
          <div
            className={
              variant === "page"
                ? "grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_300px] 2xl:grid-cols-[minmax(0,1fr)_360px] gap-6 items-start"
                : "space-y-5"
            }
          >
            {/* Main Column: Purchase order details + Items */}
            <div className="min-w-0 space-y-6">
              {/* Card 1: Purchase order details */}
              <div className="rounded-card border border-border bg-surface p-6 space-y-5">
                <h2 className="type-subsection text-ink">Purchase order details</h2>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-4">
                  {/* Purchase Order Number (read-only) */}
                  <div>
                    <label className="mb-1.5 block type-label-field text-ink-strong">
                      Purchase Order Number
                    </label>
                    <div className="flex items-center h-10 px-3.5 rounded-control border border-input bg-page type-body-secondary text-ink-secondary select-all">
                      {nextPoNumber || "Assigned on save"}
                    </div>
                  </div>

                  {/* Select Purchase Requisition * */}
                  <div>
                    <label
                      htmlFor="po-select-pr"
                      className={`mb-1.5 block type-label-field ${
                        errors.pr ? "text-destructive" : "text-ink-strong"
                      }`}
                    >
                      Select Purchase Requisition <span className="text-destructive">*</span>
                    </label>
                    <Select
                      disabled={isEdit || loadingPRs || (approvedPRs.length === 0 && !isEdit)}
                      value={selectedPR ? String(selectedPR.prId) : ""}
                      onValueChange={(value) => handleSelectPR(value)}
                    >
                      <SelectTrigger
                        id="po-select-pr"
                        aria-label="Select Purchase Requisition"
                        className={`w-full h-10 rounded-control border ${
                          errors.pr ? "!border-destructive" : "border-input"
                        } bg-surface px-3.5 type-body-secondary text-ink shadow-none cursor-pointer`}
                      >
                        <SelectValue
                          placeholder={
                            loadingPRs
                              ? "Loading requisitions..."
                              : approvedPRs.length === 0 && !isEdit
                              ? "No approved requisitions available"
                              : "Select purchase requisition"
                          }
                        />
                      </SelectTrigger>
                      <SelectContent className="bg-surface border-border text-ink type-body-secondary">
                        {isEdit &&
                          selectedPR &&
                          !approvedPRs.some((p) => p.prId === selectedPR.prId) && (
                            <SelectItem
                              value={String(selectedPR.prId)}
                              className="type-body-secondary"
                            >
                              {selectedPR.prNumber}
                            </SelectItem>
                          )}
                        {approvedPRs.map((pr) => (
                          <SelectItem
                            key={pr.prId}
                            value={String(pr.prId)}
                            className="type-body-secondary"
                          >
                            {pr.prNumber}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {errors.pr && (
                      <p className="mt-1 type-caption text-destructive">{errors.pr}</p>
                    )}
                  </div>

                  {/* Supplier * */}
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="po-select-supplier"
                      className={`mb-1.5 block type-label-field ${
                        errors.supplier ? "text-destructive" : "text-ink-strong"
                      }`}
                    >
                      Supplier <span className="text-destructive">*</span>
                    </label>
                    <Select
                      disabled={
                        isEdit ||
                        !selectedPR ||
                        loadingSuppliers ||
                        eligibleSuppliers.length === 0
                      }
                      value={selectedSupplierId ? String(selectedSupplierId) : ""}
                      onValueChange={(value) => void handleSelectSupplier(value)}
                    >
                      <SelectTrigger
                        id="po-select-supplier"
                        aria-label="Supplier"
                        className={`w-full h-10 rounded-control border ${
                          errors.supplier ? "!border-destructive" : "border-input"
                        } bg-surface px-3.5 type-body-secondary text-ink shadow-none cursor-pointer`}
                      >
                        <SelectValue
                          placeholder={
                            !selectedPR && !isEdit
                              ? "Select a purchase requisition first"
                              : loadingSuppliers
                              ? "Loading suppliers..."
                              : eligibleSuppliers.length === 0
                              ? "No active suppliers found for this requisition"
                              : "Select supplier"
                          }
                        />
                      </SelectTrigger>
                      <SelectContent className="bg-surface border-border text-ink type-body-secondary">
                        {eligibleSuppliers.map((sup) => (
                          <SelectItem
                            key={sup.supplierId}
                            value={String(sup.supplierId)}
                            className="type-body-secondary"
                          >
                            {sup.supplierName}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {errors.supplier && (
                      <p className="mt-1 type-caption text-destructive">{errors.supplier}</p>
                    )}
                  </div>
                </div>
              </div>

              {/* Card 2: Items (Loaded from PR — no Add Item, only remove via trash icon) */}
              <div className="rounded-card border border-border bg-surface p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="type-subsection text-ink">Items</h2>
                    <p className="mt-1 type-caption text-ink-muted">
                      Items loaded from the selected Purchase Requisition. Remove items not included
                      in this order.
                    </p>
                  </div>
                  {removedRows.length > 0 && (
                    <button
                      type="button"
                      onClick={handleRestoreRemovedRows}
                      className="inline-flex items-center gap-1.5 type-label-button-sm text-primary hover:underline cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Restore removed ({removedRows.length})</span>
                    </button>
                  )}
                </div>

                {errors.items && (
                  <div className="p-3 rounded-control bg-notice-danger-bg border border-notice-danger-border type-caption text-notice-danger-text">
                    {errors.items}
                  </div>
                )}

                {!selectedPR && !isEdit ? (
                  <div className="rounded-control border border-dashed border-border bg-page px-4 py-8 text-center type-body-secondary text-ink-muted">
                    Select a Purchase Requisition and Supplier above to load items.
                  </div>
                ) : !selectedSupplierId && !isEdit ? (
                  <div className="rounded-control border border-dashed border-border bg-page px-4 py-8 text-center type-body-secondary text-ink-muted">
                    Select a Supplier to load items and remaining quantities for{" "}
                    <span className="font-medium text-ink">{selectedPR?.prNumber}</span>.
                  </div>
                ) : loadingItems ? (
                  <div className="py-8 text-center type-body-secondary text-ink-muted">
                    Loading items...
                  </div>
                ) : itemRows.length === 0 ? (
                  <div className="rounded-control border border-dashed border-border bg-page px-4 py-8 text-center type-body-secondary text-ink-muted">
                    No items remaining in this order.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <div className="min-w-[560px] space-y-2.5">
                      {/* Column Headers: Items, Unit, Requested, Already Ordered, Order Quantity */}
                      <div className="grid grid-cols-[minmax(0,2.4fr)_minmax(0,0.75fr)_minmax(0,0.9fr)_minmax(0,1.1fr)_minmax(0,1.15fr)_32px] gap-3 items-center pb-2 border-b border-divider">
                        <div className="type-table-header text-ink-muted font-medium">Items</div>
                        <div className="type-table-header text-ink-muted font-medium">Unit</div>
                        <div className="type-table-header text-ink-muted font-medium text-right">
                          Requested
                        </div>
                        <div className="type-table-header text-ink-muted font-medium text-right">
                          Already Ordered
                        </div>
                        <div className="type-table-header text-ink-muted font-medium text-right">
                          Order Quantity
                        </div>
                        <div />
                      </div>

                      {/* Item Rows */}
                      {itemRows.map((row, idx) => {
                        const isFullyOrdered = !isEdit && row.remaining <= 0;
                        const parsedQty = parseFloat(row.orderQty);
                        const liveRowError =
                          errors[`qty_${idx}`] ||
                          (row.orderQty === "" || isNaN(parsedQty) || parsedQty < 0
                            ? "Required"
                            : !isEdit && parsedQty > row.remaining
                            ? `Cannot exceed remaining (${row.remaining})`
                            : "");
                        return (
                          <div key={row.itemId} className="space-y-1">
                            <div
                              className={`grid grid-cols-[minmax(0,2.4fr)_minmax(0,0.75fr)_minmax(0,0.9fr)_minmax(0,1.1fr)_minmax(0,1.15fr)_32px] gap-3 items-center ${
                                isFullyOrdered ? "opacity-55" : ""
                              }`}
                            >
                              {/* Items (Read-only display) */}
                              <div
                                title={row.itemName}
                                className="flex items-center h-9 px-3 rounded-control border border-input bg-page type-body-secondary font-medium text-ink truncate"
                              >
                                {row.itemName}
                              </div>

                              {/* Unit */}
                              <div className="type-body-secondary text-ink-secondary truncate">
                                {row.uomName}
                              </div>

                              {/* Requested */}
                              <div className="flex items-center justify-end h-9 px-3 rounded-control border border-input bg-page type-body-secondary text-ink-secondary">
                                {Number(row.requestedQty).toLocaleString()}
                              </div>

                              {/* Already Ordered */}
                              <div className="flex items-center justify-end h-9 px-3 rounded-control border border-input bg-page type-body-secondary text-ink-secondary">
                                {Number(row.alreadyOrdered).toLocaleString()}
                              </div>

                              {/* Order Quantity */}
                              <div className="min-w-0">
                                <Input
                                  aria-label={`Order quantity for ${row.itemName}`}
                                  aria-invalid={!!liveRowError}
                                  type="number"
                                  min={0}
                                  max={isEdit ? undefined : row.remaining}
                                  step="any"
                                  value={row.orderQty}
                                  disabled={isFullyOrdered}
                                  onChange={(e) => updateRow(idx, e.target.value)}
                                  className={`h-9 w-full text-right font-medium type-body-secondary bg-surface rounded-control text-ink shadow-none ${
                                    liveRowError
                                      ? "!border-destructive focus-visible:!ring-destructive"
                                      : "border-input"
                                  }`}
                                />
                              </div>

                              {/* Remove Row */}
                              <div className="flex justify-end">
                                <button
                                  type="button"
                                  onClick={() => handleRemoveRow(idx)}
                                  className="p-1.5 rounded-control text-ink-muted hover:text-destructive hover:bg-subtle transition-colors cursor-pointer"
                                  title={`Remove ${row.itemName}`}
                                  aria-label={`Remove ${row.itemName}`}
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                            {liveRowError && (
                              <p
                                role="alert"
                                className="type-caption font-medium text-destructive text-right pr-10"
                              >
                                {liveRowError}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Side Column: Supplier information + Notes */}
            <div className="space-y-6 xl:sticky xl:top-5">
              {/* Card 1: Supplier information */}
              <div className="rounded-card border border-border bg-surface p-6 space-y-4">
                <h2 className="type-subsection text-ink">Supplier information</h2>

                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3 type-body-secondary">
                    <span className="text-ink-muted shrink-0">Supplier</span>
                    <span className="font-medium text-ink text-right break-words">
                      {selectedSupplier?.supplierName || "—"}
                    </span>
                  </div>
                  <div className="flex items-start justify-between gap-3 type-body-secondary">
                    <span className="text-ink-muted shrink-0">Contact person</span>
                    <span className="font-medium text-ink text-right break-words">
                      {selectedSupplier?.contactPerson || "—"}
                    </span>
                  </div>
                  <div className="flex items-start justify-between gap-3 type-body-secondary">
                    <span className="text-ink-muted shrink-0">Email</span>
                    <span className="font-medium text-ink text-right break-all">
                      {selectedSupplier?.email || "—"}
                    </span>
                  </div>
                  <div className="flex items-start justify-between gap-3 type-body-secondary">
                    <span className="text-ink-muted shrink-0">Phone</span>
                    <span className="font-medium text-ink text-right">
                      {selectedSupplier?.phone || "—"}
                    </span>
                  </div>
                  {selectedSupplier?.address && (
                    <div className="flex items-start justify-between gap-3 type-body-secondary">
                      <span className="text-ink-muted shrink-0">Address</span>
                      <span className="font-medium text-ink text-right break-words">
                        {selectedSupplier.address}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Card 2: Notes */}
              <div className="rounded-card border border-border bg-surface p-6 space-y-3.5">
                <div className="flex items-center justify-between">
                  <h2 className="type-subsection text-ink">
                    Notes{" "}
                    <span className="type-caption font-normal text-ink-muted">(Optional)</span>
                  </h2>
                  <span className="type-caption text-ink-muted">{notes.length}/300</span>
                </div>
                <Textarea
                  rows={4}
                  maxLength={300}
                  placeholder="Add delivery instructions or notes for the supplier..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-control border border-input bg-surface px-3.5 py-2.5 type-body-secondary text-ink shadow-none focus:ring-1 focus:ring-ring resize-none"
                />
              </div>
            </div>
          </div>

          {/* Bottom Action Bar (Modal Mode only; Page Mode renders actions in the top-right header) */}
          {variant === "modal" && (
            <div className="flex flex-wrap justify-end gap-2 pt-4 border-t border-divider mt-4">
              <div className="flex flex-wrap items-center gap-2 ml-auto">
                <ModalCloseButton
                  type="button"
                  variant="outline"
                  fallbackOnClose={handleCloseAction}
                  className="rounded-control border border-border bg-surface px-3.5 h-9 type-label-button-sm text-ink hover:bg-subtle shadow-none cursor-pointer"
                >
                  Cancel
                </ModalCloseButton>
                <Button
                  type="button"
                  disabled={submitting || !isFormValid}
                  onClick={() => {
                    if (validate()) {
                      setIsReviewing(true);
                    }
                  }}
                  className="rounded-control bg-primary text-on-brand px-4 h-9 type-label-button-sm hover:bg-primary-hover shadow-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Send order
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      <ActionConfirmModal
        open={confirmSendOpen}
        title="Confirm & Send Purchase Order"
        subtitle={`Purchase Order Number: ${nextPoNumber || initialPo?.poNumber || "Auto-assigned"} • Supplier: ${selectedSupplier?.supplierName || initialPo?.supplierName || "—"}`}
        description="Are you sure you want to generate this Purchase Order PDF and open Gmail to send the order to the supplier?"
        confirmLabel="Confirm & Send"
        submitting={submitting}
        onCancel={() => setConfirmSendOpen(false)}
        onConfirm={() => {
          setConfirmSendOpen(false);
          void handleConfirmSendToSupplier();
        }}
      />

      <ActionConfirmModal
        open={confirmDoneOpen}
        title="Confirm Email Sent to Supplier"
        subtitle={`${createdOrder?.poNumber || "—"} • ${resolvedSupplierName}`}
        description={`Have you attached ${createdOrder?.poNumber || "the Purchase Order"}.pdf and clicked Send in Gmail? Confirming will unlock Approve Order once the supplier replies.`}
        confirmLabel="Yes, Email Sent"
        cancelLabel="Not Yet"
        submitting={submitting}
        onCancel={() => setConfirmDoneOpen(false)}
        onConfirm={() => {
          setConfirmDoneOpen(false);
          void handleMarkAsSentInGmail();
        }}
      />

      <ActionConfirmModal
        open={confirmLeaveOpen}
        title="Discard Unsaved Changes?"
        subtitle={
          nextPoNumber
            ? `Purchase Order Number: ${nextPoNumber}`
            : initialPo?.poNumber
            ? `Purchase Order Number: ${initialPo.poNumber}`
            : undefined
        }
        description="Are you sure you want to leave this page? Any unsaved selections or quantities for this purchase order will be lost."
        confirmLabel="Discard & Leave"
        cancelLabel="Stay"
        onCancel={() => setConfirmLeaveOpen(false)}
        onConfirm={executeLeaveForm}
      />

      <ActionConfirmModal
        open={confirmDiscardWaitingOpen}
        title="Leave Without Confirming Email?"
        subtitle={createdOrder?.poNumber ? `Purchase Order Number: ${createdOrder.poNumber}` : undefined}
        description={`${createdOrder?.poNumber || "This Purchase Order"} will remain in Pending Approval, but you will not be able to approve the order until you confirm that the email has been sent to the supplier.`}
        confirmLabel="Leave for Now"
        cancelLabel="Stay"
        submitting={submitting}
        onCancel={() => setConfirmDiscardWaitingOpen(false)}
        onConfirm={() => {
          setConfirmDiscardWaitingOpen(false);
          void handleCancelOrCloseWhileWaiting();
        }}
      />
    </div>
  );
}

/**
 * Full-page Purchase Order creation / editing form matching Figma "Form · New purchase order".
 */
export function CreatePOForm(props: CreatePOFormProps) {
  return <POFormBody {...props} active={true} variant="page" />;
}

/**
 * Backward-compatible modal wrapper for tests or modal triggers.
 */
export function CreatePOModal({
  open,
  initialPrId,
  initialPo,
  initialRequisitions,
  initialOrders,
  isEdit = false,
  onClose,
  onSuccess,
  onDraftDiscarded,
}: CreatePOModalProps) {
  return (
    <ModalWrapper
      open={open}
      title={isEdit ? `Edit Purchase Order — ${initialPo?.poNumber}` : "New purchase order"}
      onClose={onClose}
      size="max-w-[760px]"
    >
      <POFormBody
        active={open}
        initialPrId={initialPrId}
        initialPo={initialPo}
        initialRequisitions={initialRequisitions}
        initialOrders={initialOrders}
        isEdit={isEdit}
        onClose={onClose}
        onSuccess={onSuccess}
        onDraftDiscarded={onDraftDiscarded}
        variant="modal"
      />
    </ModalWrapper>
  );
}
