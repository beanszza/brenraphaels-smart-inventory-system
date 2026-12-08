/**
 * Security & anti-hallucination guardrails for IMS AI Insights & Ask IMS Advisor.
 * - PII masking before any text reaches an LLM
 * - Number-grounding validator (rejects AI text that invents numbers not in the computed facts)
 * - Prompt-injection sanitization for Admin chat questions
 * - Mutation-intent detector (refuses write requests and points to the exact IMS screen)
 */

const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const PHONE_RE = /(?:\+63|0)9\d{2}[\s-]?\d{3}[\s-]?\d{4}\b/g;
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export function maskText(input: string): string {
  return input
    .replace(CONTROL_RE, " ")
    .replace(EMAIL_RE, "[redacted-email]")
    .replace(PHONE_RE, "[redacted-phone]")
    .trim();
}

/** Extracts normalized numeric tokens (integers/decimals) from text, ignoring commas & peso/percent signs. */
export function extractNumbers(text: string): string[] {
  const cleaned = text.replace(/(\d),(\d)/g, "$1$2");
  const matches = cleaned.match(/\d+(?:\.\d+)?/g);
  return matches ? matches.map((m) => String(Number(m))) : [];
}

/**
 * Anti-hallucination guard (mirrors epic-crms quotesOnlyAlertFacts):
 * Returns true ONLY if every number quoted in `candidate` appears in the allowed `sourceText` or `allowedNumbers`.
 */
export function quotesOnlyFactNumbers(
  candidate: string,
  sourceText: string,
  allowedNumbers: Record<string, number> = {},
): boolean {
  const allowed = new Set<string>(extractNumbers(sourceText));
  for (const val of Object.values(allowedNumbers)) {
    if (Number.isFinite(val)) allowed.add(String(Number(val)));
  }
  for (const n of extractNumbers(candidate)) {
    if (!allowed.has(n)) return false;
  }
  return true;
}

export const MAX_ADVISOR_QUESTION_CHARS = 500;

export function sanitizeAdminQuestion(raw: string): string {
  return maskText(raw)
    .replace(/<\/?user_question>/gi, "")
    .replace(/\s+/g, " ")
    .slice(0, MAX_ADVISOR_QUESTION_CHARS)
    .trim();
}

export interface MutationRefusal {
  message: string;
  action: { label: string; href: string };
}

const MUTATION_RULES: { pattern: RegExp; refusal: MutationRefusal }[] = [
  {
    pattern: /\b(write[\s-]?off|dispose|discard|scrap)\b/i,
    refusal: {
      message:
        "I can only give advice and cannot modify stock or post write-offs. Record this manually in Stock Write-Off.",
      action: { label: "Go to Stock Write-Off", href: "/inventory/write-off" },
    },
  },
  {
    pattern: /\b(create|make|submit|place|approve|cancel|delete)\s+(a\s+)?(po|pr|purchase\s+order|purchase\s+requisition|order)\b/i,
    refusal: {
      message:
        "I can only give advice and cannot create, approve, or cancel procurement documents. Create it directly in Orders & Procurement.",
      action: { label: "Go to Create PR", href: "/orders-procurement/create-pr" },
    },
  },
  {
    pattern: /\b(adjust|update|change|deduct|add|set|edit|delete|drop)\s+(the\s+)?(stock|inventory|lot|quantity|qty|database|table|record)\b/i,
    refusal: {
      message:
        "I am strictly read-only and cannot change inventory levels or database records. Make adjustments directly in Inventory.",
      action: { label: "Open Raw Materials", href: "/inventory/raw-materials" },
    },
  },
  {
    pattern: /\b(approve|reject|dispatch|send|transfer)\s+(a\s+|the\s+)?(branch\s+request|transfer|batch|shipment)\b/i,
    refusal: {
      message:
        "I can only give advice and cannot approve or dispatch transfers or batches. Complete this action in IMS directly.",
      action: { label: "Open Branch Requests", href: "/branch-requests" },
    },
  },
];

/**
 * Deterministic pre-LLM check for mutation requests so the Advisor always refuses writes
 * cleanly and links the Admin to the right IMS screen — even without calling an LLM.
 */
export function detectMutationIntent(question: string): MutationRefusal | null {
  for (const rule of MUTATION_RULES) {
    if (rule.pattern.test(question)) return rule.refusal;
  }
  return null;
}

const OTHER_SYSTEM_RE =
  /\b(hrms|hr\b|payroll|salary|salaries|payslip|attendance|timecard|leave\s+request|employee\s+record|recruitment|hiring|creoms|crms|pos\b|point\s+of\s+sale|cashier|checkout|customer\s+(order|ticket|complaint|refund|account|support)|online\s+shop|storefront|gcash|maya|payment\s+gateway)\b/i;

const IMS_TOPIC_RE =
  /\b(ims|inventory|stock|stock[-\s]?out|reorder|low\s+stock|out\s+of\s+stock|raw\s+material|finished\s+(good|product)|item|items|sku|uom|min\s+stock|lot|lots|fefo|expir\w*|spoil\w*|waste|write[-\s]?off|dispos\w*|quarantine|procurement|pr\b|po\b|purchase\s+(order|requisition)|supplier|suppliers|vendor|vendors|delivery|deliveries|on[-\s]?time|lead\s+time|grn|goods\s+receiv\w*|inbound|put[-\s]?away|ncr|non[-\s]?conformance|qa\b|qc\b|quality|inspect\w*|batch|batches|production|kitchen|recipe|bom|mrp|branch|branches|transfer|transfers|dispatch|distribution|demand|request|requests|cycle\s+count|variance|warehouse|storage|bin|retention|valuation|traceability|insight|insights|alert|alerts|priorit\w*|summary|overview)\b/i;

export const OUT_OF_SCOPE_MESSAGE =
  "I can only assist with Inventory Management System (IMS) data and procedures — such as stock levels, expiring lots (FEFO), procurement (PR/PO/suppliers), QA inspections, write-offs, cycle counts, and stock transfers.";

/**
 * Deterministic pre-LLM scope guard: refuses questions about other systems (HR/Payroll, POS/CREOMS)
 * or unrelated off-topic subjects so IMS Advisor only replies on IMS procedures and data.
 */
export function detectOutOfScopeIntent(question: string): string | null {
  if (OTHER_SYSTEM_RE.test(question)) return OUT_OF_SCOPE_MESSAGE;
  if (!IMS_TOPIC_RE.test(question)) return OUT_OF_SCOPE_MESSAGE;
  return null;
}
