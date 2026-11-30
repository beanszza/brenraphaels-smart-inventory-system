"use client";

export default function AiInsightsError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col items-center gap-3 px-6 py-16 text-center">
      <h2 className="text-base font-semibold text-foreground">Could not load AI Insights</h2>
      <p className="text-sm text-muted-foreground">
        Check that the database tables for AI Insights are migrated and try again.
      </p>
      <button
        type="button"
        onClick={reset}
        className="rounded-lg bg-primary px-4 py-2 text-xs font-medium text-primary-foreground"
      >
        Try again
      </button>
    </div>
  );
}
