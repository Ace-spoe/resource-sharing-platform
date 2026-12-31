import { AlertCircle, BarChart3, ChevronRight, FileText } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiClient, ApiError } from "../api/client";
import type {
  ApiEnvelope,
  CourseInsightsData,
  CourseTopicInsight,
} from "../types/api";
import { Banner, Button, Skeleton, Tag, VerificationBadge } from "./ui";

export interface CourseInsightsPanelProps {
  courseId: string;
  courseCode?: string;
}

function getOrderedYears(
  courseYears: string[],
  byYear: Record<string, number>
): Array<{ year: string; count: number }> {
  const yearSet = new Set<string>([...courseYears, ...Object.keys(byYear)]);
  return Array.from(yearSet)
    .sort((a, b) => b.localeCompare(a))
    .map((year) => ({ year, count: byYear[year] ?? 0 }))
    .filter((entry) => entry.count > 0);
}

function sortTopics(topics: CourseTopicInsight[]): CourseTopicInsight[] {
  return [...topics].sort((a, b) => {
    if (b.questionCount !== a.questionCount) {
      return b.questionCount - a.questionCount;
    }
    return a.name.localeCompare(b.name);
  });
}

export function CourseInsightsPanel({
  courseId,
  courseCode,
}: CourseInsightsPanelProps) {
  const [data, setData] = useState<CourseInsightsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const loadInsights = useCallback(
    async (isCancelled: () => boolean) => {
      if (!courseId) {
        setError("Course identifier is missing.");
        setLoading(false);
        return;
      }

      try {
        setLoading(true);
        setError(null);
        const res = await apiClient<ApiEnvelope<CourseInsightsData>>(
          `/courses/${encodeURIComponent(courseId)}/insights`
        );
        if (!isCancelled()) {
          setData(res.data);
        }
      } catch (err) {
        if (!isCancelled()) {
          if (err instanceof ApiError) {
            setError(err.message);
          } else {
            setError(
              err instanceof Error
                ? err.message
                : "Could not load past exam insights."
            );
          }
        }
      } finally {
        if (!isCancelled()) {
          setLoading(false);
        }
      }
    },
    [courseId]
  );

  useEffect(() => {
    let cancelled = false;
    void loadInsights(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [loadInsights, reloadNonce]);

  if (loading) {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-label="Loading course insights"
        className="space-y-4"
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <Skeleton className="h-20 w-full rounded-xl" />
          <Skeleton className="h-20 w-full rounded-xl" />
          <Skeleton className="h-20 w-full rounded-xl" />
        </div>
        <div className="space-y-3 rounded-xl border border-border bg-surface p-5">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-14 w-full rounded-lg" />
          <Skeleton className="h-14 w-full rounded-lg" />
          <Skeleton className="h-14 w-full rounded-lg" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <Banner
        tone="error"
        title="Could not load course insights"
        action={
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setReloadNonce((n) => n + 1)}
          >
            Try again
          </Button>
        }
      >
        <p>{error}</p>
      </Banner>
    );
  }

  if (!data || data.topics.length === 0) {
    return (
      <div className="rounded-xl border border-border bg-surface px-6 py-12 text-center">
        <BarChart3
          className="mx-auto h-6 w-6 text-ink-muted"
          strokeWidth={1.6}
          aria-hidden="true"
        />
        <h2 className="mt-3 font-serif text-xl font-medium text-ink">
          No past exam insights yet
        </h2>
        <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-ink-secondary">
          Topic frequency appears here once past exam Study Resources for{" "}
          {courseCode ?? "this Course"} have been indexed and reviewed.
        </p>
      </div>
    );
  }

  const rankedTopics = sortTopics(data.topics);
  const maxQuestionCount = Math.max(
    1,
    ...rankedTopics.map((topic) => topic.questionCount)
  );
  const coveredYears = [...data.years].sort((a, b) => b.localeCompare(a));

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-surface p-4">
          <p className="text-xs text-ink-muted">Extracted questions</p>
          <p className="mt-1 font-mono text-2xl font-medium text-ink tabular-nums">
            {data.totalQuestions}
          </p>
        </div>

        <div className="rounded-xl border border-border bg-surface p-4">
          <p className="text-xs text-ink-muted">Topics covered</p>
          <p className="mt-1 font-mono text-2xl font-medium text-ink tabular-nums">
            {rankedTopics.length}
          </p>
        </div>

        <div className="rounded-xl border border-border bg-surface p-4">
          <p className="text-xs text-ink-muted">Academic years archived</p>
          <p className="mt-1 font-mono text-2xl font-medium text-ink tabular-nums">
            {coveredYears.length}
          </p>
          {coveredYears.length > 0 ? (
            <p className="mt-1 truncate font-mono text-xs text-ink-secondary tabular-nums">
              {coveredYears.join(", ")}
            </p>
          ) : null}
        </div>
      </div>

      <section
        aria-labelledby="course-insights-topics-heading"
        className="overflow-hidden rounded-xl border border-border bg-surface"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-subtle/60 px-5 py-3.5">
          <div>
            <h2
              id="course-insights-topics-heading"
              className="font-serif text-lg font-medium text-ink"
            >
              Topics by past exam frequency
            </h2>
            <p className="text-xs text-ink-secondary">
              Counts reflect extracted questions across non-taken-down past exam
              Study Resources.
            </p>
          </div>
          {data.cached ? (
            <span className="text-xs text-ink-muted">Cached summary</span>
          ) : null}
        </div>

        <ul className="divide-y divide-border">
          {rankedTopics.map((topic) => {
            const widthPercent = Math.max(
              4,
              Math.round((topic.questionCount / maxQuestionCount) * 100)
            );
            const yearBreakdown = getOrderedYears(coveredYears, topic.byYear);

            return (
              <li key={topic.topicId} className="space-y-3 p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="font-medium text-ink">{topic.name}</span>
                    {topic.approved ? (
                      <Tag className="border-verified-border bg-verified-soft text-verified">
                        Approved
                      </Tag>
                    ) : (
                      <Tag className="border-border bg-subtle text-ink-muted">
                        Unreviewed
                      </Tag>
                    )}
                  </div>
                  <span className="shrink-0 font-mono text-sm font-medium text-ink tabular-nums">
                    {topic.questionCount}{" "}
                    {topic.questionCount === 1 ? "question" : "questions"}
                  </span>
                </div>

                <div
                  className="h-2.5 w-full overflow-hidden rounded-full bg-subtle"
                  aria-hidden="true"
                >
                  <div
                    className="h-full rounded-full bg-accent transition-[width] duration-200"
                    style={{ width: `${widthPercent}%` }}
                  />
                </div>

                {yearBreakdown.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-ink-secondary">
                    <span className="mr-1 text-ink-muted">By year:</span>
                    {yearBreakdown.map((entry) => (
                      <span
                        key={`${topic.topicId}-${entry.year}`}
                        className="inline-flex items-center gap-1 rounded-md border border-border bg-canvas px-2 py-0.5 font-mono tabular-nums"
                      >
                        <span className="text-ink-secondary">{entry.year}</span>
                        <span className="text-border-strong">·</span>
                        <span className="font-medium text-ink">
                          {entry.count}
                        </span>
                      </span>
                    ))}
                  </div>
                ) : null}

                {topic.sources.length > 0 ? (
                  <details className="group rounded-lg border border-border bg-canvas/60">
                    <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3.5 py-2 text-xs font-medium text-ink-secondary transition-colors hover:text-ink [&::-webkit-details-marker]:hidden sm:min-h-9">
                      <ChevronRight
                        className="h-3.5 w-3.5 shrink-0 text-ink-muted transition-transform duration-150 group-open:rotate-90"
                        strokeWidth={1.6}
                        aria-hidden="true"
                      />
                      <span>
                        Source questions ({topic.sources.length})
                      </span>
                    </summary>
                    <ul className="divide-y divide-border border-t border-border bg-surface">
                      {topic.sources.map((src) => (
                        <li
                          key={src.questionId}
                          className="space-y-1.5 px-4 py-3 text-sm"
                        >
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                            <Link
                              to={`/resources/${encodeURIComponent(src.resourceId)}?page=${src.pageNo}`}
                              className="inline-flex min-h-11 items-center gap-1.5 font-medium text-accent transition-colors hover:text-accent-hover hover:underline sm:min-h-0"
                            >
                              <FileText
                                className="h-3.5 w-3.5 shrink-0"
                                strokeWidth={1.6}
                                aria-hidden="true"
                              />
                              <span>{src.title}</span>
                            </Link>
                            {src.verificationStatus ? (
                              <VerificationBadge
                                status={src.verificationStatus}
                              />
                            ) : null}
                            <span className="font-mono text-xs text-ink-muted tabular-nums">
                              p. {src.pageNo}
                            </span>
                            {src.academicYear ? (
                              <span className="font-mono text-xs text-ink-muted tabular-nums">
                                {src.academicYear}
                              </span>
                            ) : null}
                            {src.questionNumber ? (
                              <span className="font-mono text-xs text-ink-secondary tabular-nums">
                                Q{src.questionNumber}
                              </span>
                            ) : null}
                            {!src.approved ? (
                              <span className="text-xs text-ink-muted">
                                Unreviewed
                              </span>
                            ) : null}
                          </div>
                          {src.excerpt ? (
                            <p className="text-xs leading-relaxed text-ink-secondary">
                              {src.excerpt}
                            </p>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : (
                  <p className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
                    <AlertCircle
                      className="h-3.5 w-3.5 shrink-0"
                      strokeWidth={1.6}
                      aria-hidden="true"
                    />
                    <span>No linked source excerpts recorded yet.</span>
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

export default CourseInsightsPanel;
