import {
  ArrowBigUp,
  CheckCircle2,
  FilePlus2,
  MessageSquare,
  Plus,
  Search,
} from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { apiClient, ApiError } from "../api/client";
import { useAuth } from "../context/AuthContext";
import type {
  ApiEnvelope,
  CoursePost,
  CoursePostType,
  ExamType,
  Semester,
} from "../types/api";
import {
  EXAM_TYPE_OPTIONS,
  SEMESTER_OPTIONS,
  formatExamType,
  formatSemester,
} from "../utils/archive";
import { ArchAvatar } from "./ArchAvatar";
import {
  Banner,
  Button,
  CodePill,
  Skeleton,
  controlBaseClasses,
  controlStateClasses,
} from "./ui";

export interface CoursePostsPanelProps {
  courseId: string;
  courseCode: string;
}

const POST_TYPE_META: Record<
  CoursePostType,
  { label: string; badgeClass: string }
> = {
  clarification: {
    label: "Clarification",
    badgeClass: "border-border bg-subtle text-ink-secondary",
  },
  errata: {
    label: "Errata",
    badgeClass: "border-unverified-border bg-unverified-soft text-unverified",
  },
  solution: {
    label: "Solution",
    badgeClass: "border-verified-border bg-verified-soft text-verified",
  },
  resource_request: {
    label: "Resource request",
    badgeClass: "border-accent-border bg-accent-soft text-accent",
  },
};

export function CoursePostsPanel({
  courseId,
  courseCode,
}: CoursePostsPanelProps) {
  const { user, isVerified } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const [posts, setPosts] = useState<CoursePost[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [typeFilter, setTypeFilter] = useState<CoursePostType | "">("");
  const [sort, setSort] = useState<"top" | "new" | "discussed">("top");
  const [query, setQuery] = useState("");
  const [searchDraft, setSearchDraft] = useState("");

  // Compose state (can be pre-filled by ?compose=resource_request&year=...&semester=...&examType=...)
  const composeParam = searchParams.get("compose");
  const [showCompose, setShowCompose] = useState(
    composeParam === "resource_request"
  );
  const [postType, setPostType] = useState<CoursePostType>(
    composeParam === "resource_request" ? "resource_request" : "clarification"
  );
  const [title, setTitle] = useState(() => {
    const year = searchParams.get("year");
    const semester = searchParams.get("semester");
    const examType = searchParams.get("examType");
    if (composeParam === "resource_request" && year && examType) {
      const semLabel = semester ? formatSemester(semester) : "";
      return `Request: ${year} ${semLabel} ${formatExamType(examType)}`.replace(
        /\s+/g,
        " "
      );
    }
    return "";
  });
  const [body, setBody] = useState(() => {
    const year = searchParams.get("year");
    const examType = searchParams.get("examType");
    if (composeParam === "resource_request" && year && examType) {
      return `Looking for the ${courseCode} ${year} ${formatExamType(examType)} paper to complete this archive slot.`;
    }
    return "";
  });
  const [reqYear, setReqYear] = useState(searchParams.get("year") ?? "");
  const [reqSemester, setReqSemester] = useState<Semester | "">(
    (searchParams.get("semester") as Semester | null) ?? ""
  );
  const [reqExamType, setReqExamType] = useState<ExamType | "">(
    (searchParams.get("examType") as ExamType | null) ?? ""
  );
  const [linkedResourceId, setLinkedResourceId] = useState("");
  const [linkedPageNo, setLinkedPageNo] = useState("");
  const [courseResourceOptions, setCourseResourceOptions] = useState<
    Array<{ id: string; title: string }>
  >([]);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!showCompose || courseResourceOptions.length > 0) return;
    let cancelled = false;
    void apiClient<
      ApiEnvelope<{
        years: Array<{
          semesters: Array<{
            examGroups: Array<{ resources: Array<{ id: string; title: string }> }>;
          }>;
        }>;
      }>
    >(`/courses/${encodeURIComponent(courseId)}/archive`, {
      suppressSlowBanner: true,
    })
      .then((res) => {
        if (cancelled) return;
        const list: Array<{ id: string; title: string }> = [];
        for (const y of res.data?.years ?? []) {
          for (const s of y.semesters ?? []) {
            for (const g of s.examGroups ?? []) {
              for (const r of g.resources ?? []) {
                list.push({ id: r.id, title: r.title });
              }
            }
          }
        }
        setCourseResourceOptions(list);
      })
      .catch(() => {
        // Optional dropdown; keep compose form usable.
      });
    return () => {
      cancelled = true;
    };
  }, [showCompose, courseId, courseResourceOptions.length]);

  useEffect(() => {
    if (composeParam === "resource_request") {
      setShowCompose(true);
      setPostType("resource_request");
      const year = searchParams.get("year") ?? "";
      const sem = (searchParams.get("semester") as Semester | null) ?? "";
      const ex = (searchParams.get("examType") as ExamType | null) ?? "";
      if (year) setReqYear(year);
      if (sem) setReqSemester(sem);
      if (ex) setReqExamType(ex);
      if (year && ex) {
        const semLabel = sem ? formatSemester(sem) : "";
        setTitle(
          `Request: ${year} ${semLabel} ${formatExamType(ex)}`.replace(/\s+/g, " ")
        );
        setBody(
          `Looking for the ${courseCode} ${year} ${formatExamType(ex)} paper to complete this archive slot.`
        );
      }
    }
  }, [composeParam, searchParams, courseCode]);

  const loadPosts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set("sort", sort);
      if (typeFilter) params.set("type", typeFilter);
      if (query) params.set("q", query);
      const res = await apiClient<ApiEnvelope<CoursePost[]>>(
        `/courses/${encodeURIComponent(courseId)}/posts?${params.toString()}`
      );
      setPosts(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not load Course Posts."
      );
    } finally {
      setLoading(false);
    }
  }, [courseId, sort, typeFilter, query]);

  useEffect(() => {
    void loadPosts();
  }, [loadPosts]);

  function clearComposeParams() {
    if (!searchParams.has("compose")) return;
    const next = new URLSearchParams(searchParams);
    next.delete("compose");
    next.delete("year");
    next.delete("semester");
    next.delete("examType");
    setSearchParams(next, { replace: true });
  }

  async function handleCreate(event: FormEvent) {
    event.preventDefault();
    setSubmitError(null);
    if (!title.trim() || !body.trim()) {
      setSubmitError("Title and details are required.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiClient<ApiEnvelope<CoursePost>>(
        `/courses/${encodeURIComponent(courseId)}/posts`,
        {
          method: "POST",
          body: JSON.stringify({
            type: postType,
            title: title.trim(),
            body: body.trim(),
            ...(postType === "resource_request"
              ? {
                  requestedAcademicYear: reqYear.trim() || null,
                  requestedSemester: reqSemester || null,
                  requestedExamType: reqExamType || null,
                }
              : {
                  linkedResourceId: linkedResourceId || null,
                  linkedPageNo:
                    linkedResourceId && linkedPageNo.trim()
                      ? Number(linkedPageNo.trim())
                      : null,
                }),
          }),
        }
      );
      setPosts((prev) => [res.data, ...prev]);
      setTitle("");
      setBody("");
      setReqYear("");
      setReqSemester("");
      setReqExamType("");
      setLinkedResourceId("");
      setLinkedPageNo("");
      setShowCompose(false);
      clearComposeParams();
    } catch (err) {
      setSubmitError(
        err instanceof ApiError ? err.message : "Could not publish post."
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVote(postId: string) {
    if (!isVerified) return;
    try {
      const res = await apiClient<
        ApiEnvelope<{ voted: boolean; upvotesCount: number }>
      >(`/posts/${encodeURIComponent(postId)}/vote`, { method: "POST" });
      setPosts((prev) =>
        prev.map((post) =>
          post.id === postId
            ? {
                ...post,
                viewerHasVoted: res.data.voted,
                upvotesCount: res.data.upvotesCount,
              }
            : post
        )
      );
    } catch {
      // Keep UI calm on transient failure.
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-serif text-xl font-medium text-ink">
            Q&A & Resource requests
          </h2>
          <p className="text-sm text-ink-secondary">
            Structured threads for {courseCode}: clarifications, errata, worked
            solutions, and missing-exam requests.
          </p>
        </div>

        {isVerified ? (
          <Button
            type="button"
            variant={showCompose ? "secondary" : "primary"}
            size="sm"
            onClick={() => setShowCompose((open) => !open)}
          >
            <Plus className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{showCompose ? "Cancel" : "New post"}</span>
          </Button>
        ) : (
          <Link
            to={user ? "/verify-email" : "/login"}
            className="inline-flex min-h-9 shrink-0 items-center justify-center rounded-lg border border-border-strong bg-surface px-3 py-1.5 text-sm font-medium text-ink transition-colors hover:bg-subtle whitespace-nowrap"
          >
            {user ? "Verify to post" : "Log in to post"}
          </Link>
        )}
      </div>

      {showCompose && isVerified ? (
        <form
          onSubmit={handleCreate}
          className="space-y-4 rounded-xl border border-border bg-surface p-4 sm:p-5"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="course-post-type"
                className="mb-1 block text-xs font-medium text-ink-secondary"
              >
                Post type
              </label>
              <select
                id="course-post-type"
                value={postType}
                onChange={(e) => setPostType(e.target.value as CoursePostType)}
                className={[
                  controlBaseClasses,
                  controlStateClasses(false),
                  "h-11 appearance-none cursor-pointer text-sm",
                ].join(" ")}
              >
                <option value="clarification">Clarification</option>
                <option value="errata">Errata</option>
                <option value="solution">Solution</option>
                <option value="resource_request">Resource request</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="course-post-title"
                className="mb-1 block text-xs font-medium text-ink-secondary"
              >
                Title
              </label>
              <input
                id="course-post-title"
                type="text"
                maxLength={140}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Summarize the question, correction, or missing paper"
                className={[
                  controlBaseClasses,
                  controlStateClasses(false),
                  "text-sm",
                ].join(" ")}
                required
              />
            </div>
          </div>

          {postType === "resource_request" ? (
            <div className="grid gap-3 rounded-lg border border-border bg-subtle/50 p-3 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="req-year"
                  className="mb-1 block text-xs font-medium text-ink-secondary"
                >
                  Academic year
                </label>
                <input
                  id="req-year"
                  type="text"
                  value={reqYear}
                  onChange={(e) => setReqYear(e.target.value)}
                  placeholder="2024/25"
                  className={[
                    controlBaseClasses,
                    controlStateClasses(false),
                    "font-mono text-sm",
                  ].join(" ")}
                />
              </div>
              <div>
                <label
                  htmlFor="req-semester"
                  className="mb-1 block text-xs font-medium text-ink-secondary"
                >
                  Semester
                </label>
                <select
                  id="req-semester"
                  value={reqSemester}
                  onChange={(e) =>
                    setReqSemester(e.target.value as Semester | "")
                  }
                  className={[
                    controlBaseClasses,
                    controlStateClasses(false),
                    "h-11 appearance-none cursor-pointer text-sm",
                  ].join(" ")}
                >
                  <option value="">Any semester</option>
                  {SEMESTER_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="req-exam-type"
                  className="mb-1 block text-xs font-medium text-ink-secondary"
                >
                  Exam type
                </label>
                <select
                  id="req-exam-type"
                  value={reqExamType}
                  onChange={(e) =>
                    setReqExamType(e.target.value as ExamType | "")
                  }
                  className={[
                    controlBaseClasses,
                    controlStateClasses(false),
                    "h-11 appearance-none cursor-pointer text-sm",
                  ].join(" ")}
                >
                  <option value="">Any exam</option>
                  {EXAM_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : (
            <div className="grid gap-3 rounded-lg border border-border bg-subtle/50 p-3 sm:grid-cols-[minmax(0,1fr)_9rem]">
              <div>
                <label
                  htmlFor="linked-resource"
                  className="mb-1 block text-xs font-medium text-ink-secondary"
                >
                  Linked Study Resource (optional)
                </label>
                <select
                  id="linked-resource"
                  value={linkedResourceId}
                  onChange={(e) => setLinkedResourceId(e.target.value)}
                  className={[
                    controlBaseClasses,
                    controlStateClasses(false),
                    "h-11 appearance-none cursor-pointer bg-surface text-sm",
                  ].join(" ")}
                >
                  <option value="">None</option>
                  {courseResourceOptions.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="linked-page"
                  className="mb-1 block text-xs font-medium text-ink-secondary"
                >
                  Page # (optional)
                </label>
                <input
                  id="linked-page"
                  type="number"
                  min={1}
                  max={2000}
                  disabled={!linkedResourceId}
                  value={linkedPageNo}
                  onChange={(e) => setLinkedPageNo(e.target.value)}
                  placeholder="e.g. 2"
                  className={[
                    controlBaseClasses,
                    controlStateClasses(false),
                    "h-11 bg-surface font-mono text-sm disabled:opacity-55",
                  ].join(" ")}
                />
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="course-post-body"
              className="mb-1 block text-xs font-medium text-ink-secondary"
            >
              Details
            </label>
            <textarea
              id="course-post-body"
              rows={4}
              maxLength={4000}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Write clear context tied to course material (no instructor reviews or rants)."
              className={[
                controlBaseClasses,
                controlStateClasses(false),
                "text-sm",
              ].join(" ")}
              required
            />
          </div>

          {submitError ? (
            <Banner tone="error">
              <p>{submitError}</p>
            </Banner>
          ) : null}

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setShowCompose(false);
                clearComposeParams();
              }}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={submitting}>
              {submitting ? "Publishing..." : "Publish post"}
            </Button>
          </div>
        </form>
      ) : null}

      <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ["", "All"],
              ["clarification", "Clarification"],
              ["errata", "Errata"],
              ["solution", "Solution"],
              ["resource_request", "Requests"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value || "all"}
              type="button"
              onClick={() => setTypeFilter(value)}
              className={[
                "inline-flex min-h-8 cursor-pointer items-center rounded-md border px-2.5 text-xs font-medium transition-colors",
                typeFilter === value
                  ? "border-accent-border bg-accent-soft text-accent"
                  : "border-transparent text-ink-secondary hover:bg-subtle hover:text-ink",
              ].join(" ")}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setQuery(searchDraft.trim());
            }}
            className="relative flex-1 sm:w-48 sm:flex-none"
          >
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
              strokeWidth={1.6}
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Search course posts"
              value={searchDraft}
              onChange={(e) => {
                setSearchDraft(e.target.value);
                if (e.target.value === "") setQuery("");
              }}
              placeholder="Search posts"
              className={[
                controlBaseClasses,
                controlStateClasses(false),
                "h-9 pl-8 text-xs",
              ].join(" ")}
            />
          </form>

          <div
            role="group"
            aria-label="Sort posts"
            className="inline-flex rounded-lg border border-border bg-canvas p-0.5"
          >
            {(
              [
                ["top", "Top"],
                ["new", "New"],
                ["discussed", "Discussed"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setSort(value)}
                className={[
                  "cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                  sort === value
                    ? "bg-surface text-ink shadow-xs"
                    : "text-ink-muted hover:text-ink",
                ].join(" ")}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error ? (
        <Banner tone="error" title="Could not load posts">
          <p>{error}</p>
        </Banner>
      ) : loading ? (
        <div className="space-y-3">
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
        </div>
      ) : posts.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface px-6 py-12 text-center">
          <FilePlus2
            className="mx-auto h-6 w-6 text-ink-muted"
            strokeWidth={1.6}
            aria-hidden="true"
          />
          <h3 className="mt-3 font-serif text-lg font-medium text-ink">
            No Course Posts yet
          </h3>
          <p className="mx-auto mt-1 max-w-md text-sm text-ink-secondary">
            Start a clarification, report errata on an exam paper, or request a
            missing Study Resource.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
          {posts.map((post) => {
            const meta = POST_TYPE_META[post.type];
            return (
              <article
                key={post.id}
                className="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-subtle/40"
              >
                <button
                  type="button"
                  disabled={!isVerified}
                  onClick={() => void handleVote(post.id)}
                  aria-pressed={post.viewerHasVoted}
                  aria-label={`Upvote ${post.title}`}
                  className={[
                    "flex w-11 shrink-0 flex-col items-center justify-center rounded-lg border py-1.5 transition-colors",
                    isVerified ? "cursor-pointer" : "cursor-default opacity-80",
                    post.viewerHasVoted
                      ? "border-accent-border bg-accent-soft text-accent"
                      : "border-border bg-canvas text-ink-secondary hover:border-border-strong hover:text-ink",
                  ].join(" ")}
                >
                  <ArrowBigUp
                    className={[
                      "h-4 w-4",
                      post.viewerHasVoted ? "fill-accent/25" : "",
                    ].join(" ")}
                    strokeWidth={1.6}
                    aria-hidden="true"
                  />
                  <span className="font-mono text-xs font-medium tabular-nums">
                    {post.upvotesCount}
                  </span>
                </button>

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={[
                        "inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium",
                        meta.badgeClass,
                      ].join(" ")}
                    >
                      {meta.label}
                    </span>
                    {post.status === "fulfilled" ? (
                      <span className="inline-flex items-center gap-1 rounded-md border border-verified-border bg-verified-soft px-2 py-0.5 text-xs font-medium text-verified">
                        <CheckCircle2 className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                        Fulfilled
                      </span>
                    ) : null}
                    {post.requestedAcademicYear ? (
                      <CodePill>{post.requestedAcademicYear}</CodePill>
                    ) : null}
                  </div>

                  <Link
                    to={`/posts/${post.id}`}
                    className="block text-base font-medium leading-snug text-ink transition-colors hover:text-accent"
                  >
                    {post.title}
                  </Link>

                  <p className="line-clamp-2 text-sm text-ink-secondary">
                    {post.body}
                  </p>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-xs text-ink-muted">
                    <Link
                      to={`/profile/${post.author.id}`}
                      className="inline-flex items-center gap-1.5 text-ink-secondary transition-colors hover:text-accent"
                    >
                      <ArchAvatar
                        config={post.author.avatarConfig}
                        size="sm"
                        className="h-4 w-4 rounded-sm"
                      />
                      <span>{post.author.name}</span>
                    </Link>

                    <span className="font-mono tabular-nums">
                      {new Date(post.createdAt).toLocaleDateString(undefined, {
                        month: "short",
                        day: "numeric",
                      })}
                    </span>

                    <Link
                      to={`/posts/${post.id}`}
                      className="inline-flex items-center gap-1 font-mono text-xs text-ink-muted transition-colors hover:text-accent tabular-nums"
                    >
                      <MessageSquare className="h-3 w-3" strokeWidth={1.6} aria-hidden="true" />
                      {post.commentsCount}
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default CoursePostsPanel;
