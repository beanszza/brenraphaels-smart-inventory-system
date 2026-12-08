"use client";

import React, { useRef } from "react";
import { Printer, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PurchaseOrderPO } from "../types";
import { formatReportDate, formatReportDateTime } from "@/lib/pdf/report-template";

interface PurchaseOrderPrintDocumentProps {
  po: PurchaseOrderPO | null;
  onClose: () => void;
}

export function PurchaseOrderPrintDocument({ po, onClose }: PurchaseOrderPrintDocumentProps) {
  const printRef = useRef<HTMLDivElement>(null);

  if (!po) return null;

  const handlePrint = () => {
    window.print();
  };

  const generatedAt = new Date();
  const formattedOrderDateTime = formatReportDateTime(po.orderDate || generatedAt);
  const formattedGeneratedDateTime = formatReportDateTime(generatedAt);
  const formattedGeneratedDate = formatReportDate(generatedAt);

  const isApproved =
    po.status === "Approved" ||
    po.status === "Ordered" ||
    po.status === "Partially Delivered" ||
    po.status === "Delivered";

  const supplierContact = [po.supplierContactPerson, po.supplierEmail]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs overflow-y-auto">
      {/* Container Card */}
      <div className="relative w-full max-w-4xl bg-card rounded-2xl shadow-2xl border border-border flex flex-col max-h-[92vh] overflow-hidden">
        {/* Top Control Bar (Hidden during print) */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border bg-muted/40 print:hidden">
          <div>
            <h2 className="text-base font-semibold text-foreground">
              Purchase Order Document Preview
            </h2>
            <p className="text-xs text-muted-foreground">
              Official document format for {po.poNumber}. Printable and downloadable.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              onClick={handlePrint}
              className="flex items-center gap-1.5 rounded-xl bg-primary text-primary-foreground px-4 py-2 text-xs font-semibold shadow-sm hover:bg-primary/90 transition-colors cursor-pointer"
            >
              <Printer className="w-4 h-4" /> Print / Save as PDF
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              className="rounded-xl border border-border px-3 py-2 text-xs font-semibold hover:bg-muted text-foreground cursor-pointer"
            >
              <X className="w-4 h-4" /> Close
            </Button>
          </div>
        </div>

        {/* Scrollable Printable Page Area */}
        <div className="overflow-y-auto p-6 md:p-10 flex justify-center bg-muted/20">
          {/* Printable Sheet (Standard A4 ratio matching Bren Raphael's cross-system report template) */}
          <div
            ref={printRef}
            className="w-full max-w-[760px] bg-white text-zinc-900 p-8 md:p-10 shadow-md border border-zinc-200 font-sans text-xs leading-relaxed print:shadow-none print:border-none print:p-0 print:m-0 print:w-full print:max-w-none print:bg-white print:text-zinc-900"
          >
            {/* Header: Logo Lockup Left, Document Title Right */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center pb-4 mb-5 border-b-[3px] border-[#5B2A86] gap-4">
              <div className="flex items-center gap-3">
                <div className="size-12 shrink-0 rounded-xl border border-zinc-200 bg-white p-1 flex items-center justify-center overflow-hidden">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/images/brand/logo-tile.png"
                    alt="Bren Raphael's"
                    className="size-full object-contain"
                  />
                </div>
                <div>
                  <h1 className="text-lg font-bold tracking-tight text-zinc-900 leading-tight">
                    Bren Raphael&apos;s
                  </h1>
                  <p className="text-[10px] font-medium uppercase tracking-widest text-zinc-500 mt-0.5">
                    INVENTORY MANAGEMENT SYSTEM
                  </p>
                </div>
              </div>
              <div className="text-left sm:text-right shrink-0">
                <div className="text-base font-bold text-zinc-900">Purchase Order</div>
                <div className="text-xs font-medium text-zinc-600 mt-0.5">{po.poNumber}</div>
                <div className="text-[11px] text-zinc-500 mt-0.5">Status: {po.status}</div>
              </div>
            </div>

            {/* Metadata Strip Card */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 rounded-xl border border-zinc-200 bg-white p-4 mb-6">
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  Vendor / Supplier
                </div>
                <div className="font-semibold text-zinc-900 mt-1">{po.supplierName || "-"}</div>
                {po.supplierAddress && (
                  <div className="text-[11px] text-zinc-600 mt-0.5">{po.supplierAddress}</div>
                )}
                {supplierContact && (
                  <div className="text-[11px] text-zinc-600 mt-0.5">{supplierContact}</div>
                )}
              </div>

              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  Order Date
                </div>
                <div className="font-semibold text-zinc-900 mt-1">{formattedOrderDateTime}</div>
                {po.prNumber && (
                  <div className="text-[11px] text-zinc-600 mt-0.5">PR Ref: {po.prNumber}</div>
                )}
                {po.expectedArrivalDate && (
                  <div className="text-[11px] text-zinc-600 mt-0.5">
                    Expected: {formatReportDate(po.expectedArrivalDate)}
                  </div>
                )}
              </div>

              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  Prepared By
                </div>
                <div className="font-semibold text-zinc-900 mt-1">
                  {po.requestedBy || "Vince Neil Madeja"}
                </div>
                <div className="text-[11px] text-zinc-600 mt-0.5">Inventory Management</div>
              </div>

              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  Generated
                </div>
                <div className="font-semibold text-zinc-900 mt-1">{formattedGeneratedDateTime}</div>
              </div>
            </div>

            {/* Section 1: Table of Particulars */}
            <div className="mb-5">
              <div className="mb-2.5">
                <h2 className="text-sm font-bold text-zinc-900">1. Order particulars</h2>
                <p className="text-[11px] text-zinc-500">
                  Requested supplies, quantities, unit pricing, and line totals
                </p>
              </div>
              <div className="rounded-xl border border-zinc-200 overflow-hidden">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-zinc-50 border-b border-zinc-200 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                      <th className="py-2.5 px-3 text-left">Particulars</th>
                      <th className="py-2.5 px-3 text-center">Quantity</th>
                      <th className="py-2.5 px-3 text-right">Unit Price</th>
                      <th className="py-2.5 px-3 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {po.items && po.items.length > 0 ? (
                      po.items.map((item, idx) => {
                        const unitPrice =
                          item.unitPrice ||
                          (item.poItemQuantity > 0 ? item.totalPrice / item.poItemQuantity : 0);
                        const hasPrice = unitPrice > 0;
                        return (
                          <tr key={idx} className="align-top">
                            <td className="py-2.5 px-3 font-medium text-zinc-900">
                              {item.itemName}
                              <span className="block text-[11px] font-normal text-zinc-500">
                                Unit of Measure: {item.purchaseUomName || "Unit"}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-center font-semibold text-zinc-900">
                              {Number(item.poItemQuantity).toLocaleString()} {item.purchaseUomName || ""}
                            </td>
                            <td className="py-2.5 px-3 text-right text-zinc-700">
                              {hasPrice
                                ? `PHP ${unitPrice.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                                : "Pending Confirmation"}
                            </td>
                            <td className="py-2.5 px-3 text-right font-semibold text-zinc-900">
                              {item.totalPrice > 0
                                ? `PHP ${Number(item.totalPrice).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                                : "-"}
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={4} className="py-6 text-center text-zinc-500 italic">
                          No order items specified.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Total Amount Due Bar */}
            <div className="rounded-lg border border-zinc-200 bg-zinc-100/80 px-4 py-3 mb-6 flex justify-between items-center">
              <span className="text-xs font-bold uppercase tracking-wider text-zinc-900">
                Total Amount Due
              </span>
              <span className="text-base font-bold text-[#5B2A86]">
                {po.totalAmount > 0
                  ? `PHP ${Number(po.totalAmount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                  : isApproved
                    ? "PHP 0.00"
                    : "Pending Confirmation"}
              </span>
            </div>

            {/* Notes Section */}
            <div className="border-t border-zinc-200 pt-4 mb-8 text-[11px] text-zinc-600 space-y-1">
              <div className="font-bold text-zinc-900 mb-1">Notes</div>
              <p>
                1. Official procurement document for Purchase Order {po.poNumber}
                {po.prNumber ? ` (PR Ref: ${po.prNumber})` : ""}.
              </p>
              <p>2. All amounts are in Philippine pesos (PHP).</p>
              <p>
                3. This is a system-generated report produced by Bren Raphael&apos;s Inventory
                Management System on {formattedGeneratedDateTime} (Asia/Manila).
              </p>
              <p>
                4. All figures and records reflect system data as of {formattedGeneratedDate}. For
                internal use only.
              </p>
            </div>

            {/* Signatures Section */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-8 pt-2 text-xs mb-8">
              <div>
                <div className="font-bold text-zinc-900 pb-1.5 border-b border-zinc-400">
                  {po.requestedBy || "Vince Neil Madeja"}
                </div>
                <div className="text-[11px] text-zinc-500 mt-1.5">
                  Prepared by (Inventory Management)
                </div>
                <div className="text-[10px] text-zinc-400">
                  Inventory Manager &middot; Bren Raphael&apos;s Ube Jam &amp; Halaya
                </div>
              </div>

              <div>
                <div className="font-bold text-zinc-900 pb-1.5 border-b border-zinc-400 min-h-[22px]">
                  {po.supplierApprovedBy || ""}
                </div>
                <div className="text-[11px] text-zinc-500 mt-1.5">
                  Approved by (Authorized Supplier Representative)
                </div>
                <div className="text-[10px] text-zinc-400">
                  Authorized Representative &middot; Date:{" "}
                  {po.supplierApprovedDate
                    ? formatReportDate(po.supplierApprovedDate)
                    : "Pending"}
                </div>
              </div>
            </div>

            {/* Document Footer */}
            <div className="pt-3 border-t border-zinc-200 flex items-center justify-between text-[10px] text-zinc-500">
              <span>
                Bren Raphael&apos;s &middot; Purchase Order &middot; System-generated (
                {formattedGeneratedDate}) &middot; For internal use
              </span>
              <span>Page 1 of 1</span>
            </div>
          </div>
        </div>
      </div>

      {/* Print-specific style rules */}
      <style jsx global>{`
        @media print {
          body * {
            visibility: hidden;
          }
          .print\\:hidden {
            display: none !important;
          }
          div[ref="printRef"],
          div:has(> div[ref="printRef"]) {
            visibility: visible;
          }
          @page {
            size: A4 portrait;
            margin: 15mm;
          }
        }
      `}</style>
    </div>
  );
}
