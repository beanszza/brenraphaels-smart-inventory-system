/**
 * Static description of the IMS modules and their standard procedures, sent to the IMS Advisor model so it can
 * answer "how do I…" and "what is this screen for" questions without inventing screens or steps.
 * Holds no data and no numbers; live figures come only from the stored AI Insights snapshot.
 */

/** IMS screens the Advisor may link to. Keys are the real page paths; labels are the button text. */
export const ADVISOR_ACTIONS: Record<string, { label: string; href: string }> = {
  "/": { label: "Open Dashboard", href: "/" },
  "/ai-insights": { label: "Open AI Insights", href: "/ai-insights" },
  "/resources-suppliers": { label: "Open Resources & Suppliers", href: "/resources-suppliers" },
  "/orders-procurement": { label: "Open Orders & Procurement", href: "/orders-procurement" },
  "/orders-procurement/create-pr": { label: "Go to Create PR", href: "/orders-procurement/create-pr" },
  "/mrp": { label: "Open MRP", href: "/mrp" },
  "/goods-receiving": { label: "Open Goods Receiving", href: "/goods-receiving" },
  "/inbound-processing": { label: "Open Inbound Processing", href: "/inbound-processing" },
  "/production-operations": { label: "Open Production Operations", href: "/production-operations" },
  "/kitchen-operations": { label: "Open Kitchen Operations", href: "/kitchen-operations" },
  "/quality-control": { label: "Open Quality Control", href: "/quality-control" },
  "/inventory/raw-materials": { label: "Open Raw Materials", href: "/inventory/raw-materials" },
  "/inventory/finished-products": { label: "Open Finished Products", href: "/inventory/finished-products" },
  "/inventory/write-off": { label: "Go to Stock Write-Off", href: "/inventory/write-off" },
  "/cycle-counts": { label: "Open Cycle Counts", href: "/cycle-counts" },
  "/traceability": { label: "Open Traceability", href: "/traceability" },
  "/valuation": { label: "Open Valuation", href: "/valuation" },
  "/branch-requests": { label: "Open Branch Requests", href: "/branch-requests" },
  "/stock-transfer": { label: "Open Stock Transfers", href: "/stock-transfer" },
};

export const IMS_GUIDE = `IMS GUIDE (Bren Raphael's Inventory Management System: ube jam, halaya and other food products made in a central kitchen/commissary and sent to branches)

Screens (path: what it is for):
- Dashboard (/): live operational totals for the day.
- AI Insights (/ai-insights): this page. Daily rule-based insight cards (stock-out watch, expiry risk, supplier alerts, batch QC pass rate, branch demand) for the last 7 or 30 days, each with evidence records. Admin only.
- Resources & Suppliers (/resources-suppliers): foundation data: item categories, suppliers and what each supplier supplies. Recipes (bill of materials) are kept under it.
- Orders & Procurement (/orders-procurement): the full buying cycle: Purchase Requisition (PR) -> Purchase Order (PO) -> deliveries.
  - Create a PR at /orders-procurement/create-pr; it is reviewed and approved before it becomes a PO.
  - A PO is generated as a PDF and emailed to the supplier; after confirming the email was sent, "Approve Order" unlocks once the supplier replies with final prices and quantities.
  - Deliveries are scheduled against a PO and marked arrived, which produces a Delivery Arrival Report.
- MRP (/mrp): material requirements planning. Set a planning horizon, optionally add planned production runs, run the plan to get gross/net requirements and reorder suggestions.
- Goods Receiving (/goods-receiving): receive arrived deliveries with a GRN (Goods Received Note): physical counts plus QA review of what arrived.
- Inbound Processing (/inbound-processing): put-away of received stock into storage, resolving delivery discrepancies (short, over, damaged), supplier returns, and inventory loss.
- Production Operations (/production-operations): production requests for finished products. Shortfall ingredients can be turned into a prefilled PR. Materials are issued by scanning lot QR codes (this deducts the reserved lots), then the batch moves to tracking.
- Kitchen Operations (/kitchen-operations): track active kitchen batches through cooking stages and packaging; a rejected batch records a reason and generates a loss report.
- Quality Control (/quality-control): QA inspections of incoming materials and production batches (pass/reject), and non-conformance reports (NCR) against suppliers.
- Raw Materials (/inventory/raw-materials), Finished Products (/inventory/finished-products), Tools (/inventory/tools): stock on hand per item and per lot, with expiry dates. QA retention (keep) samples are stored separately and are not sellable or transferable.
- Stock Write-Off (/inventory/write-off): request a write-off for expired, spoiled or damaged stock; the request goes to an administrator for approval. Only Admin and IMS Manager see it.
- Cycle Counts (/cycle-counts): physical inventory audits per location. Start a count, enter counted quantities, then reconcile; reconciling posts ledger adjustments for every variance and cannot be undone.
- Traceability (/traceability): trace a raw-material lot forward into production batches, or a finished-goods lot/batch backward to its raw-material suppliers.
- Valuation (/valuation): moving average cost (MAC) value of inventory by category.
- Branch Requests (/branch-requests): stock requests coming from branches; reviewed and approved by the Admin.
- Stock Transfer (/stock-transfer): stock transfer requests (STR) to branches: submit (routed to Admin for approval), schedule with courier and driver, then dispatch, which deducts commissary stock.

Standard practices:
- FEFO (First Expired, First Out): issue the lot with the nearest expiry date first. Expired lots must not be issued; quarantine them and record a Stock Write-Off.
- Reorder: when an item's days of cover (stock / average daily use) is shorter than the supplier lead time or below its minimum stock, raise a PR. Check for an open PO first, and confirm the bin count before ordering.
- Supplier performance: on-time % = deliveries on time / all deliveries. Repeated late or rejected deliveries and open NCRs are reasons to talk to the supplier or use another one.
- Batch QC: a falling pass rate means checking recipes, raw-material lots used, and kitchen stages of the rejected batches.
- Cycle count variance: a large difference between system and counted quantity means checking receiving, issuance and write-off records before reconciling.

The Advisor is read-only: it cannot create, approve, change or delete anything. People do every action on the screens above.`;
