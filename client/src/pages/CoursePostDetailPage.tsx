import {
  ArrowBigUp,
  ArrowLeft,
  CheckCircle2,
  CornerDownRight,
  Flag,
  MessageSquare,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { apiClient, ApiError } from "../api/client";
import { ArchAvatar } from "../components/ArchAvatar";
import {
  Banner,
  Button,
  CodePill,
  Skeleton,
  VerificationBadge,
  controlBaseClasses,
  controlStateClasses,
} from "../components/ui";
import { useAuth } from "../context/AuthContext";
import type {
  ApiEnvelope,
  CoursePostComment,
  CoursePostDetail,
  StudyResource,
} from "../types/api";
import { formatExamType, formatSemester } from "../utils/archive";

const TYPE_LABEL = {
  clarification: "Clarification",
  errata: "Errata",
  solution: "Solution",
  resource_request: "Resource request",
} as const;

function appendPostReply(
  nodes: CoursePostComment[],
  parentId: string,
  reply: CoursePostComment
): CoursePostComment[] {
  return nodes.map((node) => {
    if (node.id === parentId) {
      return { ...node, replies: [reply, ...node.replies] };
    }
    if (node.replies.length > 0) {
      return { ...node, replies: appendPostReply(node.replies, parentId, reply) };
    }
    return node;
  });
}

function updatePostComment(
  nodes: CoursePostComment[],
  commentId: string,
  updater: (node: CoursePostComment) => CoursePostComment
): CoursePostComment[] {
  return nodes.map((node) => {
    const next = node.id === commentId ? updater(node) : node;
    if (next.replies.length > 0) {
      return { ...next, replies: updatePostComment(next.replies, commentId, updater) };
    }
    return next;
  });
}

function PostReplyNode({
  comment,
  depth,
  isVerified,
  currentUserId,
  canModerate,
  onReply,
  onVote,
  onDelete,
  onReport,
}: {
  comment: CoursePostComment;
  depth: number;
  isVerified: boolean;
  currentUserId?: string;
  canModerate: boolean;
  onReply: (parentId: string, body: string) => Promise<void>;
  onVote: (commentId: string) => Promise<void>;
  onDelete: (commentId: string) => Promise<void>;
  onReport: (commentId: string, reason: string) => Promise<void>;
}) {
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyBody, setReplyBody] = useState("");
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState("");
  const [reported, setReported] = useState(false);
  const isAuthor = Boolean(currentUserId && comment.author?.id === currentUserId);

  return (
    <div className={depth > 0 ? "mt-3 border-l border-border pl-3" : "py-3"}>
      <div className="flex items-start gap-2.5">
        {!comment.isRemoved && comment.author ? (
          <Link to={`/profile/${comment.author.id}`} className="shrink-0">
            <ArchAvatar config={comment.author.avatarConfig} size="sm" />
          </Link>
        ) : null}
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {comment.isRemoved ? (
              <span className="italic text-ink-muted">Removed reply</span>
            ) : (
              <>
                {comment.author ? (
                  <Link
                    to={`/profile/${comment.author.id}`}
                    className="font-medium text-ink hover:text-accent"
                  >
                    {comment.author.name}
                  </Link>
                ) : null}
                <span className="font-mono text-ink-muted tabular-nums">
                  {new Date(comment.createdAt).toLocaleDateString(undefined, {
                    month: "short",
                    day: "numeric",
                  })}
                </span>
              </>
            )}
          </div>

          <p
            className={[
              "whitespace-pre-wrap text-sm leading-relaxed",
              comment.isRemoved ? "text-ink-muted" : "text-ink",
            ].join(" ")}
          >
            {comment.body}
          </p>

          {!comment.isRemoved ? (
            <div className="flex flex-wrap items-center gap-1 text-xs">
              <button
                type="button"
                disabled={!isVerified}
                onClick={() => void onVote(comment.id)}
                aria-pressed={comment.viewerHasVoted}
                className={[
                  "inline-flex min-h-7 items-center gap-1 rounded-md border px-2 py-0.5 font-mono tabular-nums",
                  isVerified ? "cursor-pointer" : "cursor-default opacity-75",
                  comment.viewerHasVoted
                    ? "border-accent-border bg-accent-soft text-accent"
                    : "border-transparent text-ink-muted hover:bg-subtle hover:text-ink",
                ].join(" ")}
              >
                <ArrowBigUp className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                {comment.upvotesCount}
              </button>
              {isVerified && depth < 3 ? (
                <button
                  type="button"
                  onClick={() => setReplyOpen((o) => !o)}
                  className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 text-ink-muted hover:bg-subtle hover:text-ink"
                >
                  <CornerDownRight className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                  Reply
                </button>
              ) : null}
              {isVerified && !isAuthor ? (
                <button
                  type="button"
                  onClick={() => setReportOpen((o) => !o)}
                  className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 text-ink-muted hover:bg-subtle hover:text-danger"
                >
                  <Flag className="h-3 w-3" strokeWidth={1.6} aria-hidden="true" />
                  {reported ? "Reported" : "Report"}
                </button>
              ) : null}
              {isAuthor || canModerate ? (
                <button
                  type="button"
                  onClick={() => void onDelete(comment.id)}
                  className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 text-ink-muted hover:bg-danger-soft hover:text-danger"
                >
                  <Trash2 className="h-3 w-3" strokeWidth={1.6} aria-hidden="true" />
                  Remove
                </button>
              ) : null}
            </div>
          ) : null}

          {replyOpen ? (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!replyBody.trim()) return;
                await onReply(comment.id, replyBody.trim());
                setReplyBody("");
                setReplyOpen(false);
              }}
              className="mt-2 space-y-2 rounded-lg border border-border bg-subtle/40 p-3"
            >
              <textarea
                rows={2}
                maxLength={2000}
                value={replyBody}
                onChange={(e) => setReplyBody(e.target.value)}
                placeholder="Write a reply..."
                className={[controlBaseClasses, controlStateClasses(false), "bg-surface text-sm"].join(" ")}
                required
              />
              <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" size="sm" onClick={() => setReplyOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" size="sm">
                  Post reply
                </Button>
              </div>
            </form>
          ) : null}

          {reportOpen ? (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!reportReason.trim()) return;
                await onReport(comment.id, reportReason.trim());
                setReported(true);
                setReportOpen(false);
                setReportReason("");
              }}
              className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-danger-border bg-danger-soft/30 p-2.5"
            >
              <input
                type="text"
                maxLength={120}
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                placeholder="Reason for report"
                className={[controlBaseClasses, controlStateClasses(false), "h-9 flex-1 text-xs"].join(" ")}
                required
              />
              <Button type="submit" variant="danger" size="sm">
                Submit
              </Button>
            </form>
          ) : null}

          {comment.replies.length > 0 ? (
            <div>
              {comment.replies.map((child) => (
                <PostReplyNode
                  key={child.id}
                  comment={child}
                  depth={depth + 1}
                  isVerified={isVerified}
                  currentUserId={currentUserId}
                  canModerate={canModerate}
                  onReply={onReply}
                  onVote={onVote}
                  onDelete={onDelete}
                  onReport={onReport}
                />
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default function CoursePostDetailPage() {
  const { id = "" } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user, isVerified, isModerator, isAdmin } = useAuth();
  const canModerate = isModerator || isAdmin;

  const [post, setPost] = useState<CoursePostDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [fulfillOpen, setFulfillOpen] = useState(false);
  const [courseResources, setCourseResources] = useState<StudyResource[]>([]);
  const [selectedResourceId, setSelectedResourceId] = useState("");

  const [reportPostOpen, setReportPostOpen] = useState(false);
  const [reportPostReason, setReportPostReason] = useState("");
  const [reportPostSent, setReportPostSent] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadPost = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient<ApiEnvelope<CoursePostDetail>>(
        `/posts/${encodeURIComponent(id)}`
      );
      setPost(res.data);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not load this Course Post."
      );
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadPost();
  }, [loadPost]);

  async function openFulfillPicker() {
    if (!post) return;
    setFulfillOpen((o) => !o);
    if (courseResources.length === 0) {
      try {
        const res = await apiClient<
          ApiEnvelope<{
            years: Array<{
              semesters: Array<{ examGroups: Array<{ resources: StudyResource[] }> }>;
            }>;
          }>
        >(`/courses/${encodeURIComponent(post.courseId)}/archive`);
        const flat: StudyResource[] = [];
        for (const y of res.data?.years ?? []) {
          for (const s of y.semesters ?? []) {
            for (const g of s.examGroups ?? []) {
              flat.push(...g.resources);
            }
          }
        }
        setCourseResources(flat);
        if (flat[0]) setSelectedResourceId(flat[0].id);
      } catch {
        // leave empty
      }
    }
  }

  async function handleFulfill(e: FormEvent) {
    e.preventDefault();
    if (!post || !selectedResourceId) return;
    setActionError(null);
    try {
      await apiClient(`/posts/${encodeURIComponent(post.id)}/fulfill`, {
        method: "POST",
        body: JSON.stringify({ resourceId: selectedResourceId }),
      });
      setFulfillOpen(false);
      await loadPost();
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : "Could not fulfill request."
      );
    }
  }

  async function handleVotePost() {
    if (!post || !isVerified) return;
    setActionError(null);
    try {
      const res = await apiClient<ApiEnvelope<{ voted: boolean; upvotesCount: number }>>(
        `/posts/${encodeURIComponent(post.id)}/vote`,
        { method: "POST" }
      );
      setPost((prev) =>
        prev
          ? {
              ...prev,
              viewerHasVoted: res.data.voted,
              upvotesCount: res.data.upvotesCount,
            }
          : prev
      );
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : "Could not update upvote."
      );
    }
  }

  async function handleCreateRootReply(e: FormEvent) {
    e.preventDefault();
    if (!post || !replyBody.trim()) return;
    setActionError(null);
    setSubmitting(true);
    try {
      const res = await apiClient<ApiEnvelope<CoursePostComment>>(
        `/posts/${encodeURIComponent(post.id)}/comments`,
        {
          method: "POST",
          body: JSON.stringify({ body: replyBody.trim() }),
        }
      );
      setPost((prev) =>
        prev
          ? {
              ...prev,
              commentsCount: prev.commentsCount + 1,
              comments: [res.data, ...prev.comments],
            }
          : prev
      );
      setReplyBody("");
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : "Could not post reply."
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl space-y-4 py-4">
        <Skeleton className="h-36 w-full rounded-xl" />
        <Skeleton className="h-48 w-full rounded-xl" />
      </div>
    );
  }

  if (error || !post) {
    return (
      <div className="mx-auto max-w-2xl space-y-4 py-8">
        <Banner tone="error" title="Post unavailable">
          <p>{error ?? "This Course Post could not be found."}</p>
        </Banner>
        <Link to="/courses" className="text-sm font-medium text-accent hover:underline">
          Back to Archive
        </Link>
      </div>
    );
  }

  const isAuthor = Boolean(user && user.id === post.author.id);

  return (
    <div className="mx-auto max-w-4xl space-y-6 py-2 sm:py-4">
      <Link
        to={`/courses/${post.courseId}?tab=posts`}
        className="inline-flex items-center gap-1.5 text-sm text-ink-secondary transition-colors hover:text-accent"
      >
        <ArrowLeft className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
        <span>Back to {post.course?.code ?? "Course"} Q&A</span>
      </Link>

      {actionError ? (
        <Banner tone="error">
          <p>{actionError}</p>
        </Banner>
      ) : null}

      <article className="space-y-4 rounded-xl border border-border bg-surface p-5 sm:p-6">
        <div className="flex items-start gap-4">
          <button
            type="button"
            disabled={!isVerified}
            onClick={() => void handleVotePost()}
            aria-pressed={post.viewerHasVoted}
            aria-label="Upvote post"
            className={[
              "flex w-12 shrink-0 flex-col items-center justify-center rounded-lg border py-2",
              isVerified ? "cursor-pointer" : "cursor-default opacity-80",
              post.viewerHasVoted
                ? "border-accent-border bg-accent-soft text-accent"
                : "border-border bg-canvas text-ink-secondary hover:text-ink",
            ].join(" ")}
          >
            <ArrowBigUp className="h-5 w-5" strokeWidth={1.6} aria-hidden="true" />
            <span className="font-mono text-xs font-medium tabular-nums">
              {post.upvotesCount}
            </span>
          </button>

          <div className="min-w-0 flex-1 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              {post.course ? <CodePill>{post.course.code}</CodePill> : null}
              <span className="rounded-md border border-border bg-subtle px-2 py-0.5 text-xs font-medium text-ink-secondary">
                {TYPE_LABEL[post.type]}
              </span>
              {post.status === "fulfilled" ? (
                <span className="inline-flex items-center gap-1 rounded-md border border-verified-border bg-verified-soft px-2 py-0.5 text-xs font-medium text-verified">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Fulfilled
                </span>
              ) : null}
              {post.requestedAcademicYear ? (
                <CodePill>{post.requestedAcademicYear}</CodePill>
              ) : null}
              {post.requestedSemester ? (
                <span className="text-xs text-ink-muted">
                  {formatSemester(post.requestedSemester)}
                </span>
              ) : null}
              {post.requestedExamType ? (
                <span className="text-xs text-ink-muted">
                  {formatExamType(post.requestedExamType)}
                </span>
              ) : null}
            </div>

            <h1 className="font-serif text-2xl font-medium tracking-tight text-ink sm:text-3xl">
              {post.title}
            </h1>

            <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink-secondary sm:text-base">
              {post.body}
            </p>

            {post.linkedResource ? (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-canvas px-3 py-2 text-xs">
                <span className="text-ink-muted">Referenced:</span>
                <Link
                  to={
                    post.linkedPageNo
                      ? `/resources/${post.linkedResource.id}?page=${post.linkedPageNo}`
                      : `/resources/${post.linkedResource.id}`
                  }
                  className="font-medium text-accent hover:underline"
                >
                  {post.linkedResource.title}
                  {post.linkedPageNo ? ` (p. ${post.linkedPageNo})` : ""}
                </Link>
                <VerificationBadge status={post.linkedResource.verificationStatus} />
              </div>
            ) : null}

            {post.fulfilledByResource ? (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-verified-border bg-verified-soft/60 px-3 py-2 text-xs">
                <CheckCircle2 className="h-4 w-4 text-verified" aria-hidden="true" />
                <span className="text-ink">Fulfilled by:</span>
                <Link
                  to={`/resources/${post.fulfilledByResource.id}`}
                  className="font-medium text-accent hover:underline"
                >
                  {post.fulfilledByResource.title}
                </Link>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3 text-xs text-ink-muted">
              <Link
                to={`/profile/${post.author.id}`}
                className="inline-flex items-center gap-2 text-ink-secondary hover:text-accent"
              >
                <ArchAvatar config={post.author.avatarConfig} size="sm" />
                <span className="font-medium">{post.author.name}</span>
              </Link>

              <div className="flex flex-wrap items-center gap-2">
                {post.type === "resource_request" &&
                post.status !== "fulfilled" &&
                isVerified ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => void openFulfillPicker()}
                  >
                    Fulfill with Study Resource
                  </Button>
                ) : null}
                {isVerified && !isAuthor ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setReportPostOpen((o) => !o)}
                  >
                    <Flag className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                    <span>{reportPostSent ? "Reported" : "Report"}</span>
                  </Button>
                ) : null}
                {isAuthor || canModerate ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-danger hover:bg-danger-soft"
                    onClick={async () => {
                      await apiClient(`/posts/${encodeURIComponent(post.id)}`, {
                        method: "DELETE",
                      });
                      navigate(`/courses/${post.courseId}?tab=posts`);
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                    <span>Remove</span>
                  </Button>
                ) : null}
              </div>
            </div>

            {fulfillOpen ? (
              <form
                onSubmit={handleFulfill}
                className="flex flex-wrap items-center gap-2 rounded-lg border border-accent-border bg-accent-soft/40 p-3"
              >
                <select
                  aria-label="Select Study Resource to fulfill request"
                  value={selectedResourceId}
                  onChange={(e) => setSelectedResourceId(e.target.value)}
                  className={[
                    controlBaseClasses,
                    controlStateClasses(false),
                    "h-9 min-w-[220px] flex-1 bg-surface text-xs",
                  ].join(" ")}
                >
                  {courseResources.length === 0 ? (
                    <option value="">No Study Resources in this Course yet</option>
                  ) : (
                    courseResources.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.title}
                      </option>
                    ))
                  )}
                </select>
                <Button type="submit" size="sm" disabled={!selectedResourceId}>
                  Mark fulfilled
                </Button>
              </form>
            ) : null}

            {reportPostOpen ? (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!reportPostReason.trim()) return;
                  await apiClient("/reports/community", {
                    method: "POST",
                    body: JSON.stringify({
                      targetType: "course_post",
                      targetId: post.id,
                      reason: reportPostReason.trim(),
                    }),
                  });
                  setReportPostSent(true);
                  setReportPostOpen(false);
                  setReportPostReason("");
                }}
                className="flex flex-wrap items-center gap-2 rounded-lg border border-danger-border bg-danger-soft/30 p-3"
              >
                <input
                  type="text"
                  maxLength={120}
                  value={reportPostReason}
                  onChange={(e) => setReportPostReason(e.target.value)}
                  placeholder="Reason for reporting this post"
                  className={[controlBaseClasses, controlStateClasses(false), "h-9 flex-1 text-xs"].join(" ")}
                  required
                />
                <Button type="submit" variant="danger" size="sm">
                  Submit report
                </Button>
              </form>
            ) : null}
          </div>
        </div>
      </article>

      <section className="space-y-4 rounded-xl border border-border bg-surface p-5 sm:p-6">
        <div className="flex items-center gap-2 border-b border-border pb-3">
          <MessageSquare className="h-4 w-4 text-accent" strokeWidth={1.6} aria-hidden="true" />
          <h2 className="font-serif text-xl font-medium text-ink">Replies</h2>
          <span className="font-mono text-xs text-ink-muted tabular-nums">
            ({post.commentsCount})
          </span>
        </div>

        {isVerified ? (
          <form onSubmit={handleCreateRootReply} className="space-y-2.5">
            <textarea
              rows={3}
              maxLength={2000}
              value={replyBody}
              onChange={(e) => setReplyBody(e.target.value)}
              placeholder="Add an answer, note, or link to help resolve this thread."
              className={[controlBaseClasses, controlStateClasses(false), "text-sm"].join(" ")}
              required
            />
            <div className="flex justify-end">
              <Button type="submit" size="sm" disabled={submitting}>
                {submitting ? "Posting..." : "Post reply"}
              </Button>
            </div>
          </form>
        ) : (
          <p className="text-sm text-ink-secondary">
            <Link to={user ? "/verify-email" : "/login"} className="font-medium text-accent hover:underline">
              {user ? "Verify your email" : "Log in"}
            </Link>{" "}
            to reply to this Course Post.
          </p>
        )}

        {post.comments.length === 0 ? (
          <p className="py-4 text-center text-sm text-ink-muted">
            No replies yet.
          </p>
        ) : (
          <div className="divide-y divide-border">
            {post.comments.map((comment) => (
              <PostReplyNode
                key={comment.id}
                comment={comment}
                depth={0}
                isVerified={isVerified}
                currentUserId={user?.id}
                canModerate={canModerate}
                onReply={async (parentId, body) => {
                  const res = await apiClient<ApiEnvelope<CoursePostComment>>(
                    `/posts/${encodeURIComponent(post.id)}/comments`,
                    {
                      method: "POST",
                      body: JSON.stringify({ parentId, body }),
                    }
                  );
                  setPost((prev) =>
                    prev
                      ? {
                          ...prev,
                          commentsCount: prev.commentsCount + 1,
                          comments: appendPostReply(prev.comments, parentId, res.data),
                        }
                      : prev
                  );
                }}
                onVote={async (commentId) => {
                  const res = await apiClient<
                    ApiEnvelope<{ voted: boolean; upvotesCount: number }>
                  >(`/post-comments/${encodeURIComponent(commentId)}/vote`, {
                    method: "POST",
                  });
                  setPost((prev) =>
                    prev
                      ? {
                          ...prev,
                          comments: updatePostComment(prev.comments, commentId, (n) => ({
                            ...n,
                            viewerHasVoted: res.data.voted,
                            upvotesCount: res.data.upvotesCount,
                          })),
                        }
                      : prev
                  );
                }}
                onDelete={async (commentId) => {
                  await apiClient(
                    `/post-comments/${encodeURIComponent(commentId)}`,
                    { method: "DELETE" }
                  );
                  await loadPost();
                }}
                onReport={async (commentId, reason) => {
                  await apiClient("/reports/community", {
                    method: "POST",
                    body: JSON.stringify({
                      targetType: "course_post_comment",
                      targetId: commentId,
                      reason,
                    }),
                  });
                }}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
