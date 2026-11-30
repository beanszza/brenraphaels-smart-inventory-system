"use client";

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
  Info,
  Package,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Truck,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import {
  downloadAiInsightsExcel,
  downloadAiInsightsPdf,
} from "./exportAiInsightsReport";
import {
  CATEGORY_LABELS,
  CONFIDENCE_LABELS,
  PRIORITY_LABELS,
  type AdvisorMessage,
  type AdvisorQuota,
  type Category,
  type EvidenceRecord,
  type Insight,
  type InsightRun,
  type PeriodDays,
  type Priority,
} from "@/lib/ai-insights/types";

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
  initialQuota: AdvisorQuota;
}

export function AiInsightsClient({ initialRun, initialAnswers, initialQuota }: Props) {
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
  const [quota, setQuota] = useState<AdvisorQuota>(initialQuota);
  const [messages, setMessages] = useState<AdvisorMessage[]>([]);
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [advisorError, setAdvisorError] = useState<string | null>(null);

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
    setMessages((prev) => [...prev, { role: "admin", text: trimmed }]);

    try {
      const res = await fetch("/api/ai-insights/chat", {
        method: "POST",
        headers: HEADERS,
        body: JSON.stringify({ days: run.days, question: trimmed }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        reason?: string;
        text?: string;
        model?: string | null;
        guardrail?: boolean;
        action?: { label: string; href: string } | null;
        quota?: AdvisorQuota;
      } | null;

      if (data?.quota) setQuota(data.quota);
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
    { key: "batchQcPass", label: "Batch QC pass", stat: run.stats.batchQcPass },
    { key: "branchDemand", label: "Branch demand", stat: run.stats.branchDemand },
  ];

  const updatedLabel = new Date(run.createdAt).toLocaleString("en-PH", {
    timeZone: "Asia/Manila",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

  const quotaPct = quota.limit > 0 ? Math.round((quota.remaining / quota.limit) * 100) : 0;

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
    <div className="page-container px-4 sm:px-8 w-full min-h-full space-y-5 pb-24 animate-page-in">
      {/* Page Header (aligned with Dashboard layout & toolbar controls) */}
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="type-page-title text-ink tracking-tight">AI Insights</h1>
            <span className="rounded-pill bg-badge-purple px-2.5 py-0.5 type-caption font-semibold text-badge-purple-foreground">
              Admin only
            </span>
          </div>
          <p className="mt-0.5 type-body-secondary text-ink-muted">
            Daily brief across inventory, expiry, procurement, production, and branches.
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

      {/* Executive Brief Banner */}
      <section
        aria-label="Executive brief"
        className="flex flex-col gap-2.5 rounded-xl border border-[var(--brand-ai-border)] bg-[var(--brand-ai-panel)] px-5 py-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="size-4 text-primary" aria-hidden />
            <h2 className="text-sm font-semibold text-primary">
              {run.days === 7 ? "This week in brief" : "These 30 days in brief"}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">
              Updated {updatedLabel} · {run.model ?? "Rules-only"}
            </span>
            {run.enoughData && run.confidence && (
              <span className="rounded-full border border-[var(--brand-ai-border)] bg-card px-2.5 py-0.5 text-xs font-medium text-primary">
                {CONFIDENCE_LABELS[run.confidence]}
              </span>
            )}
          </div>
        </div>

        <p className="text-sm leading-relaxed text-foreground">
          {!run.enoughData
            ? "There is not enough operational activity yet to surface reliable patterns. As stock movements, POs, and batches are recorded, insights will appear here."
            : run.summary ??
              (cards.length > 0
                ? `${cards.length} operational item(s) need Admin review across your IMS modules. The figures and rule-based suggestions below are current.`
                : "Inventory, expiry, supplier delivery, and branch demand look steady with no urgent alerts.")}
        </p>

        {run.enoughData && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <button
              type="button"
              aria-expanded={basisOpen}
              onClick={() => setBasisOpen((o) => !o)}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--brand-ai-border)] bg-card px-2.5 py-1 text-xs font-medium text-primary"
            >
              See what this is based on
              <ChevronDown
                className={`size-3.5 transition-transform ${basisOpen ? "rotate-180" : ""}`}
                aria-hidden
              />
            </button>
            <span className="text-xs text-muted-foreground">
              Grounded in 5 computed metrics · No automated changes
            </span>
          </div>
        )}

        {basisOpen && (
          <ul className="mt-1 grid grid-cols-1 gap-x-6 gap-y-1 border-t border-[var(--brand-ai-border)] pt-2.5 text-xs text-muted-foreground sm:grid-cols-2">
            {statEntries.map((e) => (
              <li key={e.key}>
                <span className="font-medium text-foreground">{e.label}:</span> {e.stat.value} ·{" "}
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
            className="flex flex-col gap-1 rounded-xl border border-border bg-card px-4 py-3"
          >
            <span className="text-xs font-medium text-muted-foreground">{label}</span>
            <span className="text-2xl font-semibold tabular-nums text-foreground">
              {stat.value}
            </span>
            <span
              className={`truncate text-xs font-medium ${
                stat.tone ? TONE_CLASS[stat.tone] : "text-muted-foreground"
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
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold text-ink">Insights to look at</h2>
            <span className="type-caption text-ink-muted">
              {cards.length} active {cards.length === 1 ? "insight" : "insights"} · sorted by priority
            </span>
          </div>

          <div
            role="tablist"
            aria-label="Insight categories"
            className="inline-flex flex-wrap items-center gap-1 rounded-control border border-input bg-surface p-0.5"
          >
            {TABS.map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={`h-7 inline-flex items-center gap-1.5 rounded-control px-2.5 type-caption font-medium transition-colors cursor-pointer ${
                  tab === t
                    ? "bg-primary text-on-brand"
                    : "text-ink-secondary hover:bg-page hover:text-ink"
                }`}
              >
                <span>{t === "all" ? "All" : CATEGORY_LABELS[t]}</span>
                <span className={tab === t ? "opacity-80" : "text-ink-muted"}>{countFor(t)}</span>
              </button>
            ))}
          </div>
        </div>

        {shownCards.length === 0 ? (
          <div className="rounded-xl border border-border bg-card px-5 py-8 text-center text-sm text-muted-foreground">
            {cards.length === 0
              ? "Nothing needs urgent Admin attention right now."
              : "No active insights in this category."}
          </div>
        ) : (
          <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {shownCards.map((card) => {
              const Icon = CATEGORY_ICON[card.category];
              return (
                <li
                  key={card.key}
                  className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4"
                >
                  <div className="flex items-start gap-2.5">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent text-primary">
                      <Icon className="size-4" aria-hidden />
                    </span>
                    <h3 className="min-w-0 flex-1 text-sm font-semibold text-foreground">
                      {card.headline}
                    </h3>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${PRIORITY_CLASS[card.priority]}`}
                    >
                      {PRIORITY_LABELS[card.priority]}
                    </span>
                  </div>

                  <p className="text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">Based on:</span> {card.basedOn}
                  </p>

                  <div className="flex flex-1 flex-col gap-1.5 rounded-lg border border-[var(--brand-ai-border)] bg-[var(--brand-ai-panel)] p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary">
                        <Sparkles className="size-3.5" aria-hidden />
                        Why and what to do
                      </span>
                      <span className="rounded-full border border-[var(--brand-ai-border)] bg-card px-2 py-0.5 text-xs font-medium text-primary">
                        {card.confidence}
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed text-foreground">
                      {card.ai ?? card.nextStep}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {card.ai
                        ? "AI-written from the figures above. Check before acting."
                        : "Deterministic rule recommendation."}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <div className="flex items-center gap-2">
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

      {/* How This Works Transparency Footer */}
      <aside
        aria-label="How this works"
        className="flex items-start gap-2.5 rounded-xl border border-[var(--brand-ai-border)] bg-[var(--brand-ai-panel)] px-4 py-3 text-xs text-muted-foreground"
      >
        <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        <p>
          <span className="font-semibold text-foreground">How this works. </span>
          Figures are computed in code every day at 6:00 AM from IMS stock, lots, POs, batches, and
          transfers. The open-source AI only writes short explanations from those verified figures
          and never modifies inventory. Admin reviews and decides.
        </p>
      </aside>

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

              <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/40 p-3">
                <span className="text-xs font-semibold text-foreground">How the system got here</span>
                <ol className="list-decimal space-y-1 pl-4 text-xs text-muted-foreground">
                  {evidenceCard.steps.map((s, idx) => (
                    <li key={idx}>{s}</li>
                  ))}
                </ol>
              </div>

              <div className="flex flex-1 flex-col gap-2 overflow-y-auto">
                <span className="text-xs font-semibold text-foreground">
                  Live IMS records (never sent to AI)
                </span>
                {evidenceLoading ? (
                  <p className="text-xs text-muted-foreground">Loading live records...</p>
                ) : evidenceRecords.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No linked records found.</p>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {evidenceRecords.map((rec) => (
                      <li
                        key={`${rec.type}:${rec.id}`}
                        className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card p-3"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-foreground">
                            {rec.code} · {rec.label}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">{rec.detail}</p>
                        </div>
                        <Link
                          href={rec.href}
                          className="shrink-0 rounded-md border border-input px-2 py-1 text-xs font-medium text-primary hover:bg-accent"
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

      {/* Floating Bottom-Right Launcher Button (opens Ask IMS Advisor Side Panel) */}
      {!advisorOpen && (
        <button
          type="button"
          onClick={() => setAdvisorOpen(true)}
          aria-label="Open Ask IMS Advisor side panel"
          className="fixed bottom-6 right-6 z-40 inline-flex items-center gap-2.5 rounded-full border-2 border-card bg-primary py-2.5 pl-3 pr-4 text-sm font-semibold text-primary-foreground shadow-lg transition-transform hover:scale-105"
        >
          <span className="flex size-7 items-center justify-center rounded-full bg-[var(--brand-ai)] text-primary-foreground">
            <Sparkles className="size-4" aria-hidden />
          </span>
          <span>Ask Advisor</span>
          <span className="rounded-full bg-[var(--brand-primary-hover)] px-2 py-0.5 text-xs font-semibold">
            {quota.remaining}/{quota.limit}
          </span>
        </button>
      )}

      {/* Ask IMS Advisor Slide-Over Side Panel */}
      <Sheet open={advisorOpen} onOpenChange={setAdvisorOpen}>
        <SheetContent side="right" className="flex w-full flex-col p-0 sm:max-w-sm">
          {/* Header */}
          <div className="flex flex-col gap-2 border-b border-border px-5 py-4">
            <div className="flex items-center justify-between gap-2 pr-8">
              <div className="flex items-center gap-2">
                <Sparkles className="size-4 text-primary" aria-hidden />
                <SheetTitle className="text-base font-semibold text-foreground">
                  Ask IMS Advisor
                </SheetTitle>
              </div>
              <span className="rounded-full bg-badge-purple px-2 py-0.5 text-xs font-semibold text-badge-purple-foreground">
                Advice only
              </span>
            </div>
            <SheetDescription className="text-xs text-muted-foreground">
              Grounded in today&apos;s snapshot · Read-only
            </SheetDescription>

            {/* Daily Quota Meter */}
            <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-muted/40 px-3 py-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-muted-foreground">Daily Admin limit</span>
                <span className="font-semibold text-primary">
                  {quota.remaining} / {quota.limit} left today
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary transition-all"
                  style={{ width: `${quotaPct}%` }}
                />
              </div>
            </div>
          </div>

          {/* Suggested Questions */}
          <div className="flex flex-col gap-1.5 border-b border-border px-5 py-3">
            <span className="text-xs font-semibold text-muted-foreground">Suggested questions</span>
            <div className="flex flex-col gap-1.5">
              {SUGGESTED_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={asking || quota.remaining <= 0}
                  onClick={() => sendQuestion(q)}
                  className="rounded-lg border border-border bg-card px-3 py-1.5 text-left text-xs font-medium text-foreground hover:bg-accent disabled:opacity-50"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>

          {/* Chat Messages */}
          <div className="flex flex-1 flex-col gap-3 overflow-y-auto px-5 py-4">
            {messages.length === 0 && (
              <p className="text-xs text-muted-foreground">
                Ask about stock-outs, FEFO expiry order, supplier delays, or branch demand. This
                advisor only gives recommendations and never modifies inventory.
              </p>
            )}

            {messages.map((m, idx) =>
              m.role === "admin" ? (
                <div key={idx} className="flex justify-end">
                  <div className="max-w-[85%] rounded-xl bg-primary px-3 py-2 text-xs text-primary-foreground">
                    {m.text}
                  </div>
                </div>
              ) : m.guardrail ? (
                <div
                  key={idx}
                  className="flex flex-col gap-2 rounded-xl border border-[var(--notice-warning-border)] bg-[var(--notice-warning-bg)] p-3 text-xs text-[var(--notice-warning-text)]"
                >
                  <div className="flex items-center gap-1.5 font-semibold">
                    <ShieldAlert className="size-3.5" aria-hidden />
                    Read-only guardrail
                  </div>
                  <p className="whitespace-pre-line leading-relaxed">{m.text}</p>
                  {m.action && (
                    <Link
                      href={m.action.href}
                      className="inline-flex w-fit items-center gap-1 rounded-md border border-[var(--notice-warning-border)] bg-card px-2.5 py-1 text-xs font-semibold text-[var(--notice-warning-text)]"
                    >
                      {m.action.label}
                      <ArrowRight className="size-3" aria-hidden />
                    </Link>
                  )}
                </div>
              ) : (
                <div
                  key={idx}
                  className="flex flex-col gap-2 rounded-xl border border-[var(--brand-ai-border)] bg-[var(--brand-ai-panel)] p-3 text-xs text-foreground"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-primary">IMS Advisor</span>
                    {m.model && <span className="text-muted-foreground">{m.model}</span>}
                  </div>
                  <p className="whitespace-pre-line leading-relaxed">{m.text}</p>
                  {m.action && (
                    <Link
                      href={m.action.href}
                      className="inline-flex w-fit items-center gap-1 rounded-md border border-[var(--brand-ai-border)] bg-card px-2.5 py-1 text-xs font-medium text-primary"
                    >
                      {m.action.label}
                      <ArrowRight className="size-3" aria-hidden />
                    </Link>
                  )}
                </div>
              ),
            )}

            {advisorError && (
              <p role="alert" className="text-xs text-badge-destructive-foreground">
                {advisorError}
              </p>
            )}
          </div>

          {/* Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendQuestion(question);
            }}
            className="flex flex-col gap-1.5 border-t border-border px-5 py-3"
          >
            <div className="flex items-center gap-2 rounded-lg border border-input bg-muted/40 p-1.5 pl-3">
              <input
                id="ims-advisor-question"
                name="question"
                type="text"
                value={question}
                maxLength={500}
                disabled={asking || quota.remaining <= 0}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder={
                  quota.remaining <= 0
                    ? "Daily limit reached — resets at midnight"
                    : "Ask about stock, lots, POs, or branches..."
                }
                className="min-w-0 flex-1 bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
              />
              <button
                type="submit"
                disabled={asking || quota.remaining <= 0 || question.trim().length < 2}
                aria-label="Send question"
                className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground disabled:opacity-40"
              >
                <ArrowUp className="size-3.5" aria-hidden />
              </button>
            </div>
            <span className="text-xs text-muted-foreground">
              Advice only · Max 500 chars · Logged to IMS Audit
            </span>
          </form>
        </SheetContent>
      </Sheet>
    </div>
  );
}
