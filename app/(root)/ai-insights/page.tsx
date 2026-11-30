import { AiInsightsClient } from "@/components/ai-insights/ai-insights-client";
import { requireAiInsightsAdminPage } from "@/lib/ai-insights/auth";
import { applyAdminFeedback, getAdvisorQuota, getLatestRun } from "@/lib/ai-insights/run";
import type { PeriodDays } from "@/lib/ai-insights/types";

export const dynamic = "force-dynamic";

export default async function AiInsightsPage({
  searchParams,
}: {
  searchParams: Promise<{ days?: string }>;
}) {
  const staff = await requireAiInsightsAdminPage();
  const params = await searchParams;
  const days: PeriodDays = params.days === "30" ? 30 : 7;

  const [run, quota] = await Promise.all([
    getLatestRun(days),
    getAdvisorQuota(staff.username),
  ]);
  const { insights, answers } = await applyAdminFeedback(run, staff.username);

  return (
    <AiInsightsClient
      key={`${days}-${run.id}`}
      initialRun={{ ...run, insights }}
      initialAnswers={answers}
      initialQuota={quota}
    />
  );
}
