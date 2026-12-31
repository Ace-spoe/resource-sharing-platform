import { AlertTriangle, ArrowUpRight, Search } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { apiClient } from "../api/client";
import type {
  ApiEnvelope,
  PageSearchResponse,
  PageSearchResultItem,
} from "../types/api";
import {
  formatExamType,
  formatResourceType,
  formatSemester,
} from "../utils/archive";
import { HighlightText } from "./HighlightText";
import {
  Banner,
  Button,
  CodePill,
  controlBaseClasses,
  controlStateClasses,
  Skeleton,
  VerificationBadge,
} from "./ui";

export interface CourseFileSearchPanelProps {
  courseId: string;
  courseCode?: string;
}

function unwrapSearchResponse(
  res: ApiEnvelope<PageSearchResponse> | PageSearchResponse
): PageSearchResponse {
  if ("data" in res && res.data) {
    return res.data;
  }
  return res as PageSearchResponse;
}

export function CourseFileSearchPanel({
  courseId,
  courseCode,
}: CourseFileSearchPanelProps) {
  const inputId = useId();
  const headingId = useId();
  const [queryDraft, setQueryDraft] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [results, setResults] = useState<PageSearchResultItem[]>([]);
  const [total, setTotal] = useState(0);
  const [hasSearched, setHasSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [emptyPrompt, setEmptyPrompt] = useState(false);

  async function runSearch(query: string) {
    const trimmed = query.trim();
    if (!trimmed) {
      setEmptyPrompt(true);
      setError(null);
      setHasSearched(false);
      setSubmittedQuery("");
      setResults([]);
      setTotal(0);
      return;
    }

    setEmptyPrompt(false);
    setError(null);
    setLoading(true);
    setSubmittedQuery(trimmed);

    try {
      const params = new URLSearchParams({
        q: trimmed,
        course: courseId,
      });
      const res = await apiClient<
        ApiEnvelope<PageSearchResponse> | PageSearchResponse
      >(`/search?${params.toString()}`);
      const payload = unwrapSearchResponse(res);
      const items = Array.isArray(payload?.items) ? payload.items : [];
      setResults(items);
      setTotal(typeof payload?.total === "number" ? payload.total : items.length);
      setHasSearched(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not search inside Study Resource files."
      );
      setResults([]);
      setTotal(0);
      setHasSearched(true);
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void runSearch(queryDraft);
  }

  const labelText = courseCode
    ? `Search inside ${courseCode} files`
    : "Search inside Course files";

  const placeholderText = courseCode
    ? `Find a term, formula, or topic inside ${courseCode} Study Resources`
    : "Find a term, formula, or topic inside Study Resources";

  return (
    <section
      aria-labelledby={headingId}
      className="space-y-4 rounded-xl border border-border bg-surface p-4 sm:p-5"
    >
      <div className="space-y-1">
        <h2 id={headingId} className="font-serif text-lg font-medium text-ink">
          Search inside files
        </h2>
        <p className="text-sm leading-relaxed text-ink-secondary">
          Jump directly to matching pages inside indexed Study Resources for{" "}
          {courseCode ? (
            <span className="font-mono text-ink">{courseCode}</span>
          ) : (
            "this Course"
          )}
          .
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        role="search"
        className="flex flex-col gap-2 sm:flex-row"
      >
        <div className="relative flex-1">
          <label htmlFor={inputId} className="sr-only">
            {labelText}
          </label>
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
            strokeWidth={1.6}
            aria-hidden="true"
          />
          <input
            id={inputId}
            type="search"
            value={queryDraft}
            onChange={(event) => {
              setQueryDraft(event.target.value);
              if (emptyPrompt && event.target.value.trim()) {
                setEmptyPrompt(false);
              }
            }}
            placeholder={placeholderText}
            className={[
              controlBaseClasses,
              controlStateClasses(emptyPrompt),
              "pl-10",
            ].join(" ")}
          />
        </div>
        <Button type="submit" variant="primary" disabled={loading}>
          {loading ? "Searching..." : "Search files"}
        </Button>
      </form>

      {emptyPrompt ? (
        <p className="text-xs text-ink-secondary" role="status">
          Enter a word or phrase to search inside Study Resource files.
        </p>
      ) : null}

      {loading ? (
        <div
          role="status"
          aria-live="polite"
          aria-label="Searching inside Study Resource files"
          className="space-y-3 rounded-lg border border-border bg-canvas p-4"
        >
          {[0, 1, 2].map((index) => (
            <div key={index} className="space-y-2 py-1">
              <div className="flex gap-2">
                <Skeleton className="h-5 w-1/2" />
                <Skeleton className="h-5 w-14" />
              </div>
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-4/5" />
            </div>
          ))}
        </div>
      ) : error ? (
        <Banner
          tone="error"
          title="Could not search inside files"
          action={
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void runSearch(submittedQuery || queryDraft)}
            >
              Try again
            </Button>
          }
        >
          <p>{error}</p>
        </Banner>
      ) : hasSearched && results.length === 0 ? (
        <div className="rounded-lg border border-border bg-canvas px-4 py-8 text-center">
          <Search
            className="mx-auto h-5 w-5 text-ink-muted"
            strokeWidth={1.6}
            aria-hidden="true"
          />
          <p className="mt-2 font-serif text-base font-medium text-ink">
            No matching pages found
          </p>
          <p className="mt-1 text-sm text-ink-secondary">
            No indexed pages matched{" "}
            <span className="font-medium text-ink">“{submittedQuery}”</span>.
            Try a different term or check the archive list below.
          </p>
        </div>
      ) : hasSearched && results.length > 0 ? (
        <div className="space-y-3">
          <p className="text-xs text-ink-secondary">
            <span className="font-mono font-medium text-ink tabular-nums">
              {total}
            </span>{" "}
            matching {total === 1 ? "page" : "pages"} for{" "}
            <span className="font-medium text-ink">“{submittedQuery}”</span>
          </p>

          <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface">
            {results.map((item) => {
              const targetHref = `/resources/${item.resourceId}?page=${item.pageNo}`;
              const metaParts = [
                formatResourceType(item.resourceType),
                item.academicYear || null,
                item.semester ? formatSemester(item.semester) : null,
                item.examType ? formatExamType(item.examType) : null,
              ].filter(Boolean);

              return (
                <li
                  key={`${item.resourceId}-${item.pageNo}`}
                  className="p-4 transition-colors hover:bg-subtle/40"
                >
                  <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          to={targetHref}
                          className="font-medium text-ink transition-colors hover:text-accent hover:underline"
                        >
                          {item.title}
                        </Link>
                        <CodePill>p. {item.pageNo}</CodePill>
                        <VerificationBadge status={item.verificationStatus} />
                        {item.needsReview ? (
                          <span className="inline-flex items-center gap-1 rounded-md border border-unverified-border bg-unverified-soft px-2 py-0.5 text-xs font-medium text-unverified">
                            <AlertTriangle
                              className="h-3.5 w-3.5 shrink-0"
                              strokeWidth={1.6}
                              aria-hidden="true"
                            />
                            <span>Needs OCR review</span>
                          </span>
                        ) : null}
                      </div>

                      <p className="text-sm leading-relaxed text-ink-secondary">
                        <HighlightText
                          segments={item.highlights}
                          fallback={item.snippet}
                        />
                      </p>

                      {metaParts.length > 0 ? (
                        <p className="text-xs text-ink-muted">
                          {metaParts.join(" · ")}
                        </p>
                      ) : null}
                    </div>

                    <Link
                      to={targetHref}
                      className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-border-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-subtle sm:min-h-9"
                    >
                      <span>Open p. {item.pageNo}</span>
                      <ArrowUpRight
                        className="h-3.5 w-3.5 shrink-0"
                        strokeWidth={1.6}
                        aria-hidden="true"
                      />
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ) : (
        <p className="text-xs text-ink-muted">
          Submit a keyword or phrase to scan extracted text from PDFs and scans
          in this Course.
        </p>
      )}
    </section>
  );
}

export default CourseFileSearchPanel;
