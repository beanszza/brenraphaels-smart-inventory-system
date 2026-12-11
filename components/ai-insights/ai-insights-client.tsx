"use client";

import { StatusTabs } from "@/components/shared/StatusTabs";
import {
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  Clock,
  Download,
  Factory,
  FileSpreadsheet,
  FileText,
  Package,
  RefreshCw,
  ShieldAlert,
  ThumbsDown,
  ThumbsUp,
  Truck,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import {
  downloadAiInsightsExcel,
  downloadAiInsightsPdf,
} from "./exportAiInsightsReport";
import {
  CATEGORY_LABELS,
  PRIORITY_LABELS,
  type AdvisorMessage,
  type Category,
  type EvidenceRecord,
  type Insight,
  type InsightRun,
  type PeriodDays,
  type Priority,
} from "@/lib/ai-insights/types";

/** Custom minimal icon for the IMS Advisor launcher and drawer header. */
function AdvisorIcon({ className = "size-4" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M12 3a7 7 0 0 1 7 7v3a3 3 0 0 1-3 3h-1.5L12 19.5 9.5 16H8a3 3 0 0 1-3-3v-3a7 7 0 0 1 7-7Z" />
      <path d="M9.5 10.5h5" />
      <path d="M9.5 13h3" />
    </svg>
  );
}

const TABS: ("all" | Category)[] = [
  "all",
  "inventory",
  "expiry",
  "procurement",
  "production",
  "distribution",
];

const CATEGORY_ICON: Record<Category, typeof Package> = {
  inventory: Package,
  expiry: Clock,
  procurement: Truck,
  production: Factory,
  distribution: ArrowLeftRight,
};

const PRIORITY_CLASS: Record<Priority, string> = {
  high: "bg-badge-destructive text-badge-destructive-foreground",
  watch: "bg-badge-warning text-badge-warning-foreground",
  info: "bg-badge-neutral text-badge-neutral-foreground",
};

const TONE_CLASS = {
  up: "text-badge-success-foreground",
  down: "text-badge-destructive-foreground",
  warn: "text-badge-warning-foreground",
  accent: "text-primary",
} as const;

const SUGGESTED_QUESTIONS = [
  "What should I look at first today?",
  "What should I reorder today?",
  "Which expiring lots need FEFO first?",
  "Compare supplier on-time rates",
];

const HEADERS = {
  "content-type": "application/json",
  "x-ims-ai-insight": "1",
};

interface Props {
  initialRun: InsightRun;
  initialAnswers: Record<string, boolean>;
}

export function AiInsightsClient({ initialRun, initialAnswers }: Props) {
  const router = useRouter();
  const [run, setRun] = useState<InsightRun>(initialRun);
  const [cards, setCards] = useState<Insight[]>(initialRun.insights);
  const [answers, setAnswers] = useState<Record<string, boolean>>(initialAnswers);
  const [tab, setTab] = useState<(typeof TABS)[number]>("all");
  const [basisOpen, setBasisOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);

  // Evidence drawer state
  const [evidenceCard, setEvidenceCard] = useState<Insight | null>(null);
  const [evidenceLoading, setEvidenceLoading] = useState(false);
  const [evidenceRecords, setEvidenceRecords] = useState<EvidenceRecord[]>([]);

  // Floating Advisor side panel state (hidden by default)
  const [advisorOpen, setAdvisorOpen] = useState(false);
  const [messages, setMessages] = useState<AdvisorMessage[]>([]);
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [advisorError, setAdvisorError] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Keep the newest message and the typing indicator in view, like a messenger chat.
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, asking, advisorError]);

  const countFor = (t: (typeof TABS)[number]) =>
    t === "all" ? cards.length : cards.filter((c) => c.category === t).length;
  const shownCards = tab === "all" ? cards : cards.filter((c) => c.category === tab);

  function switchPeriod(days: PeriodDays) {
    if (days === run.days) return;
    router.push(`/ai-insights?days=${days}`);
  }

  async function handleRefresh() {
    setRefreshing(true);
    setBannerError(null);
    try {
      const res = await fetch("/api/ai-insights", {
        method: "POST",
        headers: HEADERS,
        body: JSON.stringify({ action: "refresh", days: run.days }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        reason?: string;
        run?: InsightRun;
        answers?: Record<string, boolean>;
      } | null;
      if (!res.ok || !data?.ok || !data.run) {
        setBannerError(data?.reason ?? "Could not refresh insights right now.");
        return;
      }
      setRun(data.run);
      setCards(data.run.insights);
      if (data.answers) setAnswers(data.answers);
    } catch {
      setBannerError("Network error while refreshing insights.");
    } finally {
      setRefreshing(false);
    }
  }

  async function handleDismiss(card: Insight) {
    const prev = cards;
    setBannerError(null);
    setCards(prev.filter((c) => c.key !== card.key));
    if (evidenceCard?.key === card.key) setEvidenceCard(null);
    try {
      const res = await fetch("/api/ai-insights", {
        method: "POST",
        headers: HEADERS,
        body: JSON.stringify({ action: "dismiss", days: run.days, key: card.key }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; reason?: string } | null;
      if (!res.ok || !data?.ok) throw new Error(data?.reason ?? "Could not dismiss.");
    } catch (err) {
      setCards(prev);
      setBannerError(err instanceof Error ? err.message : "Could not dismiss insight.");
    }
  }

  async function handleFeedback(card: Insight, helpful: boolean) {
    const prev = answers;
    setAnswers({ ...prev, [card.key]: helpful });
    try {
      const res = await fetch("/api/ai-insights", {
        method: "POST",
        headers: HEADERS,
        body: JSON.stringify({ action: "feedback", days: run.days, key: card.key, helpful }),
      });
      if (!res.ok) throw new Error("Failed");
    } catch {
      setAnswers(prev);
    }
  }

  async function openEvidence(card: Insight) {
    setEvidenceCard(card);
    setEvidenceLoading(true);
    setEvidenceRecords([]);
    try {
      const res = await fetch(
        `/api/ai-insights/evidence?days=${run.days}&key=${encodeURIComponent(card.key)}`,
      );
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        records?: EvidenceRecord[];
      } | null;
      if (res.ok && data?.ok && data.records) {
        setEvidenceRecords(data.records);
      }
    } finally {
      setEvidenceLoading(false);
    }
  }

  async function sendQuestion(text: string) {
    const trimmed = text.trim();
    if (!trimmed || asking) return;
    setAdvisorError(null);
    setAsking(true);
    setQuestion("");
    // The last few turns go with the question so follow-ups like "why?" keep their context.
    const history = messages.slice(-6).map(({ role, text: t }) => ({ role, text: t }));
    setMessages((prev) => [...prev, { role: "admin", text: trimmed }]);

    try {
      const res = await fetch("/api/ai-insights/chat", {
        method: "POST",
        headers: HEADERS,
        body: JSON.stringify({ days: run.days, question: trimmed, history }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        reason?: string;
        text?: string;
        model?: string | null;
        guardrail?: boolean;
        action?: { label: string; href: string } | null;
      } | null;

      if (!res.ok || !data?.ok || !data.text) {
        setAdvisorError(data?.reason ?? "Could not get a reply right now.");
        return;
      }
      setMessages((prev) => [
        ...prev,
        {
          role: "advisor",
          text: data.text as string,
          model: data.model ?? null,
          guardrail: Boolean(data.guardrail),
          action: data.action ?? null,
        },
      ]);
    } catch {
      setAdvisorError("Network error while contacting IMS Advisor.");
    } finally {
      setAsking(false);
    }
  }

  const statEntries = [
    { key: "stockWatch", label: "Stock-out watch", stat: run.stats.stockWatch },
    { key: "expiryRisk", label: "Expiry risk (14d)", stat: run.stats.expiryRisk },
    { key: "supplierAlerts", label: "Supplier alerts", stat: run.stats.supplierAlerts },
    { key: "batchQcPass", label: "QA pass rate", stat: run.stats.batchQcPass },
    { key: "branchDemand", label: "Branch demand", stat: run.stats.branchDemand },
  ];

  const updatedLabel = new Date(run.createdAt).toLocaleString("en-PH", {
    timeZone: "Asia/Manila",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

  async function handleExportPdf() {
    setExportOpen(false);
    setExportingPdf(true);
    try {
      await downloadAiInsightsPdf(run, cards);
    } finally {
      setExportingPdf(false);
    }
  }

  function handleExportExcel() {
    setExportOpen(false);
    downloadAiInsightsExcel(run, cards);
  }

  return (
    <>
    <div className="page-container px-4 sm:px-8 w-full min-h-full space-y-5 pb-24 animate-page-in">
      {/* Page Header (aligned with Dashboard layout & toolbar controls) */}
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="type-page-title text-ink tracking-tight">AI Insights</h1>
          <p className="mt-0.5 type-body-secondary text-ink-muted">
            Operational overview across inventory, expiry, procurement, QA, and distribution.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            role="group"
            aria-label="Time period"
            className="h-8 inline-flex items-center rounded-control border border-input bg-surface p-0.5"
          >
            {([7, 30] as PeriodDays[]).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => switchPeriod(d)}
                className={`h-7 px-2.5 rounded-control type-caption font-medium transition-colors cursor-pointer ${
                  run.days === d
                    ? "bg-primary text-on-brand"
                    : "text-ink-secondary hover:text-ink"
                }`}
              >
                {d} days
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="h-8 px-3 rounded-control border border-input bg-surface text-ink type-label-button-sm hover:bg-page transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`size-3.5 text-ink-secondary shrink-0 ${refreshing ? "animate-spin" : ""}`} aria-hidden />
            <span>{refreshing ? "Refreshing..." : "Refresh"}</span>
          </button>

          <Popover open={exportOpen} onOpenChange={setExportOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                disabled={exportingPdf}
                className="h-8 px-3 rounded-control border border-input bg-surface text-ink type-label-button-sm hover:bg-page transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Download className="size-3.5 text-ink-secondary shrink-0" aria-hidden />
                <span>{exportingPdf ? "Exporting..." : "Export"}</span>
                <ChevronDown className="size-3.5 text-ink-muted shrink-0" aria-hidden />
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-52 p-1.5 space-y-1">
              <button
                type="button"
                onClick={handleExportPdf}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-control type-body-secondary text-ink hover:bg-page transition-colors text-left cursor-pointer"
              >
                <FileText className="size-4 text-primary shrink-0" aria-hidden />
                <span>PDF Report (.pdf)</span>
              </button>
              <button
                type="button"
                onClick={handleExportExcel}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-control type-body-secondary text-ink hover:bg-page transition-colors text-left cursor-pointer"
              >
                <FileSpreadsheet className="size-4 text-primary shrink-0" aria-hidden />
                <span>Excel Report (.xls)</span>
              </button>
            </PopoverContent>
          </Popover>
        </div>
      </header>

      {bannerError && (
        <div
          role="alert"
          className="rounded-xl border border-[var(--notice-danger-border)] bg-[var(--notice-danger-bg)] px-4 py-2.5 text-xs text-[var(--notice-danger-text)]"
        >
          {bannerError}
        </div>
      )}

      {/* Period Summary */}
      <section
        aria-label="Period summary"
        className="flex flex-col gap-2.5 rounded-card border border-border bg-surface px-5 py-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-ink">
            {run.days === 7 ? "7-day summary" : "30-day summary"}
          </h2>
          <span className="type-caption text-ink-muted">Updated {updatedLabel}</span>
        </div>

        <p className="text-sm leading-relaxed text-ink-secondary">
          {!run.enoughData
            ? "Not enough operational activity yet to surface patterns. As stock movements, POs, and inspections are recorded, insights will appear here."
            : run.summary ??
              (cards.length > 0
                ? `${cards.length} operational ${cards.length === 1 ? "item needs" : "items need"} review across your IMS modules.`
                : "Inventory, expiry, supplier delivery, QA, and branch demand look steady with no urgent alerts.")}
        </p>

        {run.enoughData && (
          <div className="pt-0.5">
            <button
              type="button"
              aria-expanded={basisOpen}
              onClick={() => setBasisOpen((o) => !o)}
              className="inline-flex items-center gap-1 text-xs font-medium text-ink-secondary hover:text-ink transition-colors cursor-pointer"
            >
              <span>{basisOpen ? "Hide metric breakdown" : "View metric breakdown"}</span>
              <ChevronDown
                className={`size-3.5 transition-transform ${basisOpen ? "rotate-180" : ""}`}
                aria-hidden
              />
            </button>
          </div>
        )}

        {basisOpen && (
          <ul className="mt-1 grid grid-cols-1 gap-x-6 gap-y-1.5 border-t border-border pt-3 text-xs text-ink-muted sm:grid-cols-2">
            {statEntries.map((e) => (
              <li key={e.key} className="min-w-0 truncate">
                <span className="font-medium text-ink">{e.label}:</span> {e.stat.value} ·{" "}
                {e.stat.note}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 5-Card KPI Stat Strip */}
      <ul
        aria-label="Period summary figures"
        className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5"
      >
        {statEntries.map(({ key, label, stat }) => (
          <li
            key={key}
            className="flex min-w-0 flex-col gap-1 rounded-card border border-border bg-surface px-4 py-3.5"
          >
            <span className="type-caption font-medium text-ink-muted">{label}</span>
            <span className="text-2xl font-semibold tabular-nums text-ink tracking-tight">
              {stat.value}
            </span>
            <span
              className={`truncate type-caption font-medium ${
                stat.tone ? TONE_CLASS[stat.tone] : "text-ink-muted"
              }`}
              title={stat.note}
            >
              {stat.note}
            </span>
          </li>
        ))}
      </ul>

      {/* Insights Section */}
      <section aria-label="Insights to look at" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex flex-wrap items-baseline gap-2">
            <h2 className="text-base font-semibold text-ink">Action items</h2>
            <span className="type-caption text-ink-muted">
              {cards.length} active {cards.length === 1 ? "item" : "items"} · sorted by priority
            </span>
          </div>
        </div>

        <StatusTabs
          plain
          label="Insight categories"
          active={tab}
          onSelect={setTab}
          tabs={TABS.map((t) => ({ key: t, label: t === "all" ? "All" : CATEGORY_LABELS[t], count: countFor(t) }))}
        />

        {shownCards.length === 0 ? (
          <div className="rounded-card border border-border bg-surface px-5 py-8 text-center text-sm text-ink-muted">
            {cards.length === 0
              ? "No urgent operational alerts right now."
              : "No active items in this category."}
          </div>
        ) : (
          <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {shownCards.map((card) => {
              const Icon = CATEGORY_ICON[card.category];
              return (
                <li
                  key={card.key}
                  className="flex min-w-0 flex-col gap-3 rounded-card border border-border bg-surface p-4"
                >
                  <div className="flex items-start gap-2.5">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-page text-ink-secondary">
                      <Icon className="size-4" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm font-semibold text-ink break-words leading-snug">
                        {card.headline}
                      </h3>
                      <p className="mt-1 text-xs text-ink-muted break-words">
                        {card.basedOn}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${PRIORITY_CLASS[card.priority]}`}
                    >
                      {PRIORITY_LABELS[card.priority]}
                    </span>
                  </div>

                  <p className="flex-1 rounded-lg border border-border/70 bg-page/60 px-3 py-2.5 text-xs leading-relaxed text-ink-secondary">
                    {card.ai ?? card.nextStep}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openEvidence(card)}
                        className="h-8 rounded-control border border-input bg-surface px-3 type-label-button-sm text-ink hover:bg-page transition-colors cursor-pointer"
                      >
                        See evidence
                      </button>
                      <Link
                        href={card.action.href}
                        className="h-8 inline-flex items-center gap-1.5 rounded-control bg-primary px-3 type-label-button-sm text-on-brand hover:bg-primary-hover transition-colors"
                      >
                        <span>{card.action.label}</span>
                        <ArrowRight className="size-3.5" aria-hidden />
                      </Link>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDismiss(card)}
                      className="h-8 px-2 rounded-control type-caption font-medium text-ink-muted hover:text-ink hover:bg-page transition-colors cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Read-only note */}
      <p className="border-t border-border pt-3 text-xs text-ink-muted">
        Computed from live IMS records (inventory, lots, POs, QA inspections, and transfer requests).
        Read-only: all operational changes require manual action in their respective modules.
      </p>
    </div>

      {/* Evidence Slide-Over Drawer */}
      <Sheet open={Boolean(evidenceCard)} onOpenChange={(open) => !open && setEvidenceCard(null)}>
        <SheetContent side="right" className="flex w-full flex-col gap-4 sm:max-w-md">
          {evidenceCard && (
            <>
              <div className="flex flex-col gap-1 pr-8">
                <SheetTitle className="text-base font-semibold text-foreground">
                  {evidenceCard.headline}
                </SheetTitle>
                <SheetDescription className="text-xs text-muted-foreground">
                  {evidenceCard.confidenceReason}
                </SheetDescription>
              </div>

              <div className="flex flex-col gap-2 rounded-lg border border-border bg-page/60 p-3">
                <span className="text-xs font-semibold text-ink">Calculation steps</span>
                <ol className="list-decimal space-y-1 pl-4 text-xs text-ink-secondary">
                  {evidenceCard.steps.map((s, idx) => (
                    <li key={idx}>{s}</li>
                  ))}
                </ol>
              </div>

              <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
                <span className="text-xs font-semibold text-ink">Linked IMS records</span>
                {evidenceLoading ? (
                  <p className="text-xs text-ink-muted">Loading records...</p>
                ) : evidenceRecords.length === 0 ? (
                  <p className="text-xs text-ink-muted">No linked records found.</p>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {evidenceRecords.map((rec) => (
                      <li
                        key={`${rec.type}:${rec.id}`}
                        className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface p-3"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-ink">
                            {rec.code} · {rec.label}
                          </p>
                          <p className="truncate text-xs text-ink-muted">{rec.detail}</p>
                        </div>
                        <Link
                          href={rec.href}
                          className="shrink-0 rounded-control border border-input bg-surface px-2.5 py-1 text-xs font-medium text-ink hover:bg-page transition-colors"
                        >
                          Open
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="flex items-center justify-between border-t border-border pt-3">
                <span className="text-xs text-muted-foreground">Was this insight useful?</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleFeedback(evidenceCard, true)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium ${
                      answers[evidenceCard.key] === true
                        ? "border-primary bg-accent text-primary"
                        : "border-input bg-card text-foreground"
                    }`}
                  >
                    <ThumbsUp className="size-3.5" aria-hidden />
                    Yes
                  </button>
                  <button
                    type="button"
                    onClick={() => handleFeedback(evidenceCard, false)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium ${
                      answers[evidenceCard.key] === false
                        ? "border-primary bg-accent text-primary"
                        : "border-input bg-card text-foreground"
                    }`}
                  >
                    <ThumbsDown className="size-3.5" aria-hidden />
                    No
                  </button>
                </div>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>

      {/* Sticky Bottom-Right Launcher Button (outside animate-page-in so position:fixed stays pinned to viewport on scroll) */}
      {!advisorOpen && (
        <button
          type="button"
          onClick={() => setAdvisorOpen(true)}
          aria-label="Open IMS Advisor"
          className="fixed bottom-6 right-6 z-40 inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary px-4 py-2.5 text-xs font-semibold text-on-brand shadow-lg transition-colors hover:bg-primary-hover cursor-pointer"
        >
          <AdvisorIcon className="size-4 shrink-0" />
          <span>Ask Advisor</span>
        </button>
      )}

      {/* Ask IMS Advisor Slide-Over Side Panel */}
      <Sheet open={advisorOpen} onOpenChange={setAdvisorOpen}>
        <SheetContent side="right" className="flex w-full flex-col p-0 sm:max-w-sm">
          {/* Header */}
          <div className="flex flex-col gap-1.5 border-b border-border px-5 py-4">
            <div className="flex items-center gap-2 pr-8">
              <AdvisorIcon className="size-4 text-ink-secondary shrink-0" />
              <SheetTitle className="text-base font-semibold text-ink">
                IMS Advisor
              </SheetTitle>
            </div>
            <SheetDescription className="text-xs text-ink-muted">
              Read-only assistant for IMS data and procedures.
            </SheetDescription>
          </div>

          {/* Suggested Questions */}
          <div className="flex flex-col gap-1.5 border-b border-border px-5 py-3">
            <span className="text-xs font-medium text-ink-muted">Quick questions</span>
            <div className="flex flex-col gap-1.5">
              {SUGGESTED_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={asking}
                  onClick={() => sendQuestion(q)}
                  className="rounded-control border border-border bg-surface px-3 py-1.5 text-left text-xs font-medium text-ink hover:bg-page transition-colors cursor-pointer disabled:opacity-50"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>

          {/* Chat Messages */}
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-4">
            {messages.length === 0 && (
              <p className="text-xs text-ink-muted">
                Hi! Chat with me about today&apos;s IMS data or how to do something in the IMS: stock levels, expiring lots (FEFO), procurement, QA, production or branch transfers. You can ask follow-ups like &quot;why?&quot;.
              </p>
            )}

            {messages.map((m, idx) =>
              m.role === "admin" ? (
                <div key={idx} className="flex justify-end">
                  <div className="max-w-[85%] rounded-lg bg-primary px-3 py-2 text-xs text-on-brand break-words">
                    {m.text}
                  </div>
                </div>
              ) : m.guardrail ? (
                <div
                  key={idx}
                  className="flex flex-col gap-2 rounded-lg border border-[var(--notice-warning-border)] bg-[var(--notice-warning-bg)] p-3 text-xs text-[var(--notice-warning-text)]"
                >
                  <div className="flex items-center gap-1.5 font-semibold">
                    <ShieldAlert className="size-3.5 shrink-0" aria-hidden />
                    Read-only notice
                  </div>
                  <p className="whitespace-pre-line leading-relaxed break-words">{m.text}</p>
                  {m.action && (
                    <Link
                      href={m.action.href}
                      className="inline-flex w-fit items-center gap-1 rounded-control border border-[var(--notice-warning-border)] bg-surface px-2.5 py-1 text-xs font-semibold text-[var(--notice-warning-text)]"
                    >
                      {m.action.label}
                      <ArrowRight className="size-3" aria-hidden />
                    </Link>
                  )}
                </div>
              ) : (
                <div
                  key={idx}
                  className="flex flex-col gap-2 rounded-lg border border-border bg-page/70 p-3 text-xs text-ink"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-ink">IMS Advisor</span>
                    {m.model && <span className="truncate text-ink-muted">{m.model}</span>}
                  </div>
                  <p className="whitespace-pre-line leading-relaxed text-ink-secondary break-words">{m.text}</p>
                  {m.action && (
                    <Link
                      href={m.action.href}
                      className="inline-flex w-fit items-center gap-1 rounded-control border border-input bg-surface px-2.5 py-1 text-xs font-medium text-ink hover:bg-page transition-colors"
                    >
                      {m.action.label}
                      <ArrowRight className="size-3" aria-hidden />
                    </Link>
                  )}
                </div>
              ),
            )}

            {asking && (
              <div
                role="status"
                aria-live="polite"
                className="flex w-fit items-center gap-2 rounded-lg border border-border bg-page/70 px-3 py-2.5"
              >
                <span className="sr-only">IMS Advisor is typing…</span>
                <span className="flex items-center gap-1" aria-hidden>
                  <span className="size-1.5 animate-bounce rounded-full bg-ink-muted [animation-delay:-0.3s]" />
                  <span className="size-1.5 animate-bounce rounded-full bg-ink-muted [animation-delay:-0.15s]" />
                  <span className="size-1.5 animate-bounce rounded-full bg-ink-muted" />
                </span>
                <span className="text-[11px] text-ink-muted" aria-hidden>
                  IMS Advisor is typing…
                </span>
              </div>
            )}

            {advisorError && (
              <p role="alert" className="text-xs text-badge-destructive-foreground">
                {advisorError}
              </p>
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendQuestion(question);
            }}
            className="flex flex-col gap-1.5 border-t border-border px-5 py-3"
          >
            <div className="flex items-center gap-2 rounded-control border border-input bg-surface p-1.5 pl-3">
              <input
                id="ims-advisor-question"
                name="question"
                type="text"
                value={question}
                maxLength={500}
                disabled={asking}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask about IMS stock, lots, POs, QA, or transfers..."
                className="min-w-0 flex-1 bg-transparent text-xs text-ink placeholder:text-ink-muted focus:outline-none"
              />
              <button
                type="submit"
                disabled={asking || question.trim().length < 2}
                aria-label="Send question"
                className="flex size-7 shrink-0 items-center justify-center rounded-control bg-primary text-on-brand disabled:opacity-40 cursor-pointer"
              >
                <ArrowUp className="size-3.5" aria-hidden />
              </button>
            </div>
            <span className="text-[11px] text-ink-muted">
              IMS procedures &amp; data only · Read-only
            </span>
          </form>
        </SheetContent>
      </Sheet>
    </>
  );
}
