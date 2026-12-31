import {
  ChevronRight,
  FileText,
  Loader2,
  Search,
} from "lucide-react";
import { Fragment, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { apiClient, ApiError } from "../api/client";
import { useAuth } from "../context/AuthContext";
import type {
  ApiEnvelope,
  AskCitation,
  AskCourseResponse,
} from "../types/api";
import type { CourseTabId } from "./CourseTabs";
import {
  Banner,
  Button,
  CodePill,
  controlBaseClasses,
  controlStateClasses,
  VerificationBadge,
} from "./ui";

export interface AskCoursePanelProps {
  courseId: string;
  courseCode?: string;
  courseTitle?: string;
  onSwitchTab?: (tab: CourseTabId) => void;
}

const CITATION_TOKEN_RE = /(\[\d+\])/g;

function renderCitedAnswer(
  answer: string,
  citations: AskCitation[]
) {
  const byIndex = new Map<number, AskCitation>();
  for (const citation of citations) {
    byIndex.set(citation.index, citation);
  }

  const parts = answer.split(CITATION_TOKEN_RE);

  return parts.map((part, idx) => {
    const match = /^\[(\d+)\]$/.exec(part);
    if (!match) {
      return <Fragment key={`text-${idx}`}>{part}</Fragment>;
    }

    const num = Number(match[1]);
    const citation = byIndex.get(num);
    if (!citation) {
      return <Fragment key={`text-${idx}`}>{part}</Fragment>;
    }

    return (
      <Link
        key={`cite-${idx}-${num}`}
        to={`/resources/${encodeURIComponent(citation.resourceId)}?page=${citation.pageNo}`}
        title={`${citation.title} — p. ${citation.pageNo}`}
        aria-label={`Citation ${citation.index}: ${citation.title}, page ${citation.pageNo}`}
        className="mx-0.5 inline-flex min-h-6 items-center rounded border border-accent-border bg-accent-soft px-1.5 py-0.5 align-baseline font-mono text-xs font-medium text-accent tabular-nums transition-colors hover:bg-accent hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        [{citation.index}]
      </Link>
    );
  });
}

export function AskCoursePanel({
  courseId,
  courseCode,
  courseTitle,
  onSwitchTab,
}: AskCoursePanelProps) {
  const { user, isVerified, loading: authLoading } = useAuth();

  const [question, setQuestion] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<AskCourseResponse | null>(null);
  const [askedQuestion, setAskedQuestion] = useState<string | null>(null);
  const [error, setError] = useState<{
    message: string;
    status?: number;
  } | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = question.trim();
    if (trimmed.length < 3) {
      setError({
        message: "Enter a question with at least 3 characters.",
      });
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const res = await apiClient<ApiEnvelope<AskCourseResponse>>(
        `/courses/${encodeURIComponent(courseId)}/ask`,
        {
          method: "POST",
          body: JSON.stringify({ question: trimmed }),
        }
      );
      setAskedQuestion(trimmed);
      setResult(res.data);
    } catch (err) {
      if (err instanceof ApiError) {
        setError({ message: err.message, status: err.status });
      } else {
        setError({
          message:
            err instanceof Error
              ? err.message
              : "Could not answer this question right now.",
        });
      }
    } finally {
      setSubmitting(false);
    }
  }

  function renderFallbackNavLink(
    tab: CourseTabId,
    label: string
  ) {
    if (onSwitchTab) {
      return (
        <button
          type="button"
          onClick={() => onSwitchTab(tab)}
          className="cursor-pointer font-medium text-accent underline underline-offset-2 hover:text-accent-hover"
        >
          {label}
        </button>
      );
    }
    const href =
      tab === "archive"
        ? `/courses/${encodeURIComponent(courseId)}`
        : `/courses/${encodeURIComponent(courseId)}?tab=${tab}`;
    return (
      <Link
        to={href}
        className="font-medium text-accent underline underline-offset-2 hover:text-accent-hover"
      >
        {label}
      </Link>
    );
  }

  return (
    <section
      aria-labelledby="ask-course-heading"
      className="rounded-xl border border-border bg-surface p-5 sm:p-6 space-y-5"
    >
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2
            id="ask-course-heading"
            className="font-serif text-xl font-medium tracking-tight text-ink"
          >
            Ask this Course
          </h2>
          {courseCode ? <CodePill>{courseCode}</CodePill> : null}
        </div>
        <p className="max-w-2xl text-sm leading-relaxed text-ink-secondary">
          Answers are grounded strictly in{" "}
          {courseTitle ? `${courseTitle}'s` : "this Course's"} non-taken-down
          Study Resources and link directly to the cited pages.
        </p>
      </div>

      {!authLoading && !user ? (
        <Banner
          tone="info"
          action={
            <Link
              to="/login"
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border-strong bg-surface px-3.5 py-1.5 text-sm font-medium text-ink whitespace-nowrap transition-colors hover:bg-subtle sm:min-h-9"
            >
              Log in
            </Link>
          }
        >
          <p>
            Log in with a verified student, Moderator, or Admin account to ask
            cited questions about this Course&apos;s archived Study Resources.
          </p>
        </Banner>
      ) : null}

      {!authLoading && user && !isVerified ? (
        <Banner
          tone="warning"
          action={
            <Link
              to="/verify-email"
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border-strong bg-surface px-3.5 py-1.5 text-sm font-medium text-ink whitespace-nowrap transition-colors hover:bg-subtle sm:min-h-9"
            >
              Verify email
            </Link>
          }
        >
          <p>
            Verify your campus email address before asking questions about this
            Course&apos;s Study Resources.
          </p>
        </Banner>
      ) : null}

      <form
        onSubmit={(event) => void handleSubmit(event)}
        className="flex flex-col gap-2.5 sm:flex-row sm:items-center"
      >
        <div className="relative min-w-0 flex-1">
          <label htmlFor="ask-course-input" className="sr-only">
            Question about this course&apos;s archived files
          </label>
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
            strokeWidth={1.6}
            aria-hidden="true"
          />
          <input
            id="ask-course-input"
            type="text"
            value={question}
            onChange={(event) => {
              setQuestion(event.target.value);
              if (error && error.status !== 429) {
                setError(null);
              }
            }}
            placeholder="Ask a question about this course's archived files..."
            minLength={3}
            maxLength={500}
            disabled={submitting}
            className={[
              controlBaseClasses,
              controlStateClasses(false),
              "h-11 pl-9 text-sm",
            ].join(" ")}
          />
        </div>

        <Button
          type="submit"
          disabled={submitting || question.trim().length === 0}
          className="shrink-0 sm:w-auto"
        >
          {submitting ? (
            <>
              <Loader2
                className="h-4 w-4 shrink-0 animate-spin"
                strokeWidth={1.6}
                aria-hidden="true"
              />
              <span>Searching...</span>
            </>
          ) : (
            "Ask"
          )}
        </Button>
      </form>

      {error?.status === 429 ? (
        <Banner tone="warning" title="Daily question limit reached">
          <p>
            {error.message} You can still explore every page using{" "}
            {renderFallbackNavLink("files", "Search in Files")} or browse the{" "}
            {renderFallbackNavLink("archive", "Archive")}.
          </p>
        </Banner>
      ) : error ? (
        <Banner
          tone="error"
          action={
            error.status === 401 ? (
              <Link
                to="/login"
                className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border-strong bg-surface px-3 py-1.5 text-sm font-medium text-ink whitespace-nowrap hover:bg-subtle sm:min-h-9"
              >
                Log in
              </Link>
            ) : error.status === 403 ? (
              <Link
                to="/verify-email"
                className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border-strong bg-surface px-3 py-1.5 text-sm font-medium text-ink whitespace-nowrap hover:bg-subtle sm:min-h-9"
              >
                Verify email
              </Link>
            ) : undefined
          }
        >
          <p>{error.message}</p>
        </Banner>
      ) : null}

      {result ? (
        <article
          aria-live="polite"
          className="space-y-4 border-t border-border pt-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span>
                {result.aiAvailable === false
                  ? "Extractive excerpt from course files (AI synthesis unavailable)"
                  : "AI-generated from course files"}
              </span>
              {result.cached ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Cached result</span>
                </>
              ) : null}
            </div>
            {typeof result.remainingQuota === "number" ? (
              <span className="font-mono tabular-nums">
                {result.remainingQuota} remaining today
              </span>
            ) : null}
          </div>

          {askedQuestion ? (
            <p className="font-serif text-base font-medium text-ink">
              {askedQuestion}
            </p>
          ) : null}

          {result.refused ? (
            <div className="rounded-lg border border-border bg-subtle/60 px-4 py-3.5 text-sm text-ink-secondary space-y-1">
              <p className="font-medium text-ink">
                These course files do not cover this question.
              </p>
              <p className="leading-relaxed">
                Try asking with terms from the syllabus, or check{" "}
                {renderFallbackNavLink("files", "Search in Files")} and the{" "}
                {renderFallbackNavLink("archive", "Archive")}.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="whitespace-pre-line text-sm leading-relaxed text-ink">
                {renderCitedAnswer(result.answer, result.citations)}
              </div>

              {result.citations.length > 0 ? (
                <div className="space-y-3">
                  <ul
                    aria-label="Cited Study Resources"
                    className="flex flex-wrap gap-2"
                  >
                    {result.citations.map((citation) => (
                      <li key={`chip-${citation.index}-${citation.resourceId}-${citation.pageNo}`}>
                        <Link
                          to={`/resources/${encodeURIComponent(citation.resourceId)}?page=${citation.pageNo}`}
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border bg-canvas px-2.5 py-1.5 text-xs text-ink-secondary transition-colors hover:border-accent hover:text-accent sm:min-h-8"
                        >
                          <span className="font-mono font-medium text-accent tabular-nums">
                            [{citation.index}]
                          </span>
                          <span className="max-w-52 truncate font-medium text-ink">
                            {citation.title}
                          </span>
                          <span className="font-mono text-ink-muted tabular-nums">
                            p. {citation.pageNo}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>

                  <details className="group rounded-lg border border-border bg-canvas/60">
                    <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3.5 py-2 text-xs font-medium text-ink-secondary transition-colors hover:text-ink [&::-webkit-details-marker]:hidden sm:min-h-9">
                      <ChevronRight
                        className="h-3.5 w-3.5 shrink-0 text-ink-muted transition-transform duration-150 group-open:rotate-90"
                        strokeWidth={1.6}
                        aria-hidden="true"
                      />
                      <span>Source excerpts ({result.citations.length})</span>
                    </summary>
                    <ol className="divide-y divide-border border-t border-border bg-surface">
                      {result.citations.map((citation) => (
                        <li
                          key={`excerpt-${citation.index}-${citation.resourceId}-${citation.pageNo}`}
                          className="space-y-1.5 px-4 py-3 text-sm"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-medium text-accent tabular-nums">
                              [{citation.index}]
                            </span>
                            <Link
                              to={`/resources/${encodeURIComponent(citation.resourceId)}?page=${citation.pageNo}`}
                              className="inline-flex min-h-11 items-center gap-1.5 font-medium text-ink transition-colors hover:text-accent hover:underline sm:min-h-0"
                            >
                              <FileText
                                className="h-3.5 w-3.5 shrink-0 text-ink-muted"
                                strokeWidth={1.6}
                                aria-hidden="true"
                              />
                              <span>{citation.title}</span>
                            </Link>
                            <span className="font-mono text-xs text-ink-muted tabular-nums">
                              p. {citation.pageNo}
                            </span>
                            {citation.verificationStatus ? (
                              <VerificationBadge
                                status={citation.verificationStatus}
                              />
                            ) : null}
                          </div>
                          <p className="text-xs leading-relaxed text-ink-secondary">
                            {citation.excerpt}
                          </p>
                        </li>
                      ))}
                    </ol>
                  </details>
                </div>
              ) : null}
            </div>
          )}
        </article>
      ) : null}
    </section>
  );
}

export default AskCoursePanel;
