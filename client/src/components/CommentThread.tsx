import {
  ArrowBigUp,
  CheckCircle2,
  CornerDownRight,
  Flag,
  MessageSquare,
  Minus,
  Plus,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { apiClient, ApiError } from "../api/client";
import { useAuth } from "../context/AuthContext";
import type {
  ApiEnvelope,
  CommentTag,
  ResourceComment,
  ResourceCommentsResponse,
} from "../types/api";
import { ArchAvatar } from "./ArchAvatar";
import { Banner, Button, CodePill, Skeleton, controlBaseClasses, controlStateClasses } from "./ui";

export interface CommentThreadProps {
  resourceId: string;
  resourceUploaderId?: string | null;
  pageCount?: number | null;
  onJumpToPage?: (pageNo: number) => void;
}

const TAG_META: Record<CommentTag, { label: string; className: string }> = {
  general: {
    label: "General",
    className: "border-border bg-subtle text-ink-secondary",
  },
  clarification: {
    label: "Clarification",
    className: "border-border bg-canvas text-ink-secondary",
  },
  errata: {
    label: "Errata",
    className: "border-unverified-border bg-unverified-soft text-unverified",
  },
  solution: {
    label: "Solution",
    className: "border-verified-border bg-verified-soft text-verified",
  },
};

function updateCommentInTree(
  nodes: ResourceComment[],
  id: string,
  updater: (node: ResourceComment) => ResourceComment
): ResourceComment[] {
  return nodes.map((node) => {
    const next = node.id === id ? updater(node) : node;
    if (next.replies.length > 0) {
      return { ...next, replies: updateCommentInTree(next.replies, id, updater) };
    }
    return next;
  });
}

function appendReplyInTree(
  nodes: ResourceComment[],
  parentId: string,
  reply: ResourceComment
): ResourceComment[] {
  return nodes.map((node) => {
    if (node.id === parentId) {
      return { ...node, replies: [reply, ...node.replies] };
    }
    if (node.replies.length > 0) {
      return { ...node, replies: appendReplyInTree(node.replies, parentId, reply) };
    }
    return node;
  });
}

interface ThreadNodeProps {
  comment: ResourceComment;
  depth: number;
  canAccept: boolean;
  canModerate: boolean;
  currentUserId?: string;
  isVerified: boolean;
  onVote: (commentId: string) => Promise<void>;
  onAccept: (commentId: string) => Promise<void>;
  onDelete: (commentId: string) => Promise<void>;
  onReply: (parentId: string, body: string, tag: CommentTag, pageNo: number | null) => Promise<void>;
  onReport: (commentId: string, reason: string) => Promise<void>;
  onJumpToPage?: (pageNo: number) => void;
  pageCount?: number | null;
}

function ThreadNode({
  comment,
  depth,
  canAccept,
  canModerate,
  currentUserId,
  isVerified,
  onVote,
  onAccept,
  onDelete,
  onReply,
  onReport,
  onJumpToPage,
  pageCount,
}: ThreadNodeProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyBody, setReplyBody] = useState("");
  const [replyTag, setReplyTag] = useState<CommentTag>("general");
  const [replyPage, setReplyPage] = useState("");
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState("");
  const [reportSent, setReportSent] = useState(false);
  const [busy, setBusy] = useState(false);

  const isAuthor = Boolean(currentUserId && comment.author?.id === currentUserId);
  const canReplyHere = isVerified && !comment.isRemoved && depth < 3;
  const tagInfo = TAG_META[comment.tag];

  async function submitReply(e: FormEvent) {
    e.preventDefault();
    if (!replyBody.trim()) return;
    setBusy(true);
    try {
      const parsedPage = replyPage.trim() ? Number(replyPage.trim()) : null;
      await onReply(
        comment.id,
        replyBody.trim(),
        replyTag,
        parsedPage && Number.isInteger(parsedPage) && parsedPage >= 1 ? parsedPage : null
      );
      setReplyBody("");
      setReplyPage("");
      setReplyOpen(false);
    } finally {
      setBusy(false);
    }
  }

  async function submitReport(e: FormEvent) {
    e.preventDefault();
    if (!reportReason.trim()) return;
    setBusy(true);
    try {
      await onReport(comment.id, reportReason.trim());
      setReportSent(true);
      setReportOpen(false);
      setReportReason("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={depth > 0 ? "mt-3 pl-3 border-l border-border hover:border-border-strong transition-colors" : "py-3"}>
      <div className="flex items-start gap-2.5">
        {comment.isRemoved ? (
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border bg-subtle text-ink-muted">
            <Minus className="h-3.5 w-3.5" aria-hidden="true" />
          </div>
        ) : comment.author ? (
          <Link to={`/profile/${comment.author.id}`} className="shrink-0">
            <ArchAvatar config={comment.author.avatarConfig} size="sm" />
          </Link>
        ) : null}

        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              aria-label={collapsed ? "Expand thread" : "Collapse thread"}
              className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded border border-border bg-canvas text-ink-muted hover:text-ink"
            >
              {collapsed ? (
                <Plus className="h-3 w-3" aria-hidden="true" />
              ) : (
                <Minus className="h-3 w-3" aria-hidden="true" />
              )}
            </button>

            {comment.isRemoved ? (
              <span className="italic text-ink-muted">Removed comment</span>
            ) : (
              <>
                {comment.author ? (
                  <Link
                    to={`/profile/${comment.author.id}`}
                    className="font-medium text-ink transition-colors hover:text-accent"
                  >
                    {comment.author.name}
                  </Link>
                ) : null}
                {comment.author?.isAlumnus ? (
                  <span className="rounded border border-border bg-subtle px-1.5 py-0.5 text-[11px] text-ink-secondary">
                    Alumnus
                  </span>
                ) : null}
                {comment.tag !== "general" ? (
                  <span
                    className={[
                      "rounded border px-1.5 py-0.5 text-[11px] font-medium",
                      tagInfo.className,
                    ].join(" ")}
                  >
                    {tagInfo.label}
                  </span>
                ) : null}
                {comment.isAcceptedSolution ? (
                  <span className="inline-flex items-center gap-1 rounded border border-verified-border bg-verified-soft px-1.5 py-0.5 text-[11px] font-medium text-verified">
                    <CheckCircle2 className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                    Helpful solution
                  </span>
                ) : null}
                {comment.pageNo ? (
                  onJumpToPage ? (
                    <button
                      type="button"
                      onClick={() => onJumpToPage(comment.pageNo!)}
                      className="cursor-pointer rounded border border-accent-border bg-accent-soft px-1.5 py-0.5 font-mono text-[11px] font-medium text-accent transition-colors hover:bg-accent hover:text-white tabular-nums"
                    >
                      p. {comment.pageNo}
                    </button>
                  ) : (
                    <CodePill className="text-[11px]">p. {comment.pageNo}</CodePill>
                  )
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

          {collapsed ? null : (
            <>
              <p
                className={[
                  "whitespace-pre-wrap text-sm leading-relaxed",
                  comment.isRemoved ? "text-ink-muted" : "text-ink",
                ].join(" ")}
              >
                {comment.body}
              </p>

              {!comment.isRemoved ? (
                <div className="flex flex-wrap items-center gap-1 pt-0.5 text-xs">
                  <button
                    type="button"
                    disabled={!isVerified}
                    onClick={() => void onVote(comment.id)}
                    aria-pressed={comment.viewerHasVoted}
                    className={[
                      "inline-flex min-h-7 items-center gap-1 rounded-md border px-2 py-0.5 font-mono transition-colors tabular-nums",
                      isVerified ? "cursor-pointer" : "cursor-default opacity-75",
                      comment.viewerHasVoted
                        ? "border-accent-border bg-accent-soft text-accent"
                        : "border-transparent text-ink-muted hover:bg-subtle hover:text-ink",
                    ].join(" ")}
                  >
                    <ArrowBigUp
                      className={[
                        "h-3.5 w-3.5",
                        comment.viewerHasVoted ? "fill-accent/25" : "",
                      ].join(" ")}
                      strokeWidth={1.6}
                      aria-hidden="true"
                    />
                    <span>{comment.upvotesCount}</span>
                  </button>

                  {canReplyHere ? (
                    <button
                      type="button"
                      onClick={() => setReplyOpen((open) => !open)}
                      className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 text-ink-muted transition-colors hover:bg-subtle hover:text-ink"
                    >
                      <CornerDownRight className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                      <span>Reply</span>
                    </button>
                  ) : null}

                  {canAccept ? (
                    <button
                      type="button"
                      onClick={() => void onAccept(comment.id)}
                      className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 text-ink-muted transition-colors hover:bg-accent-soft hover:text-accent"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                      <span>
                        {comment.isAcceptedSolution
                          ? "Unmark solution"
                          : "Mark helpful solution"}
                      </span>
                    </button>
                  ) : null}

                  {isVerified && !isAuthor ? (
                    <button
                      type="button"
                      onClick={() => setReportOpen((open) => !open)}
                      className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 text-ink-muted transition-colors hover:bg-subtle hover:text-danger"
                    >
                      <Flag className="h-3 w-3" strokeWidth={1.6} aria-hidden="true" />
                      <span>{reportSent ? "Reported" : "Report"}</span>
                    </button>
                  ) : null}

                  {isAuthor || canModerate ? (
                    <button
                      type="button"
                      onClick={() => void onDelete(comment.id)}
                      className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 text-ink-muted transition-colors hover:bg-danger-soft hover:text-danger"
                    >
                      <Trash2 className="h-3 w-3" strokeWidth={1.6} aria-hidden="true" />
                      <span>Remove</span>
                    </button>
                  ) : null}
                </div>
              ) : null}

              {replyOpen ? (
                <form
                  onSubmit={submitReply}
                  className="mt-2 space-y-2 rounded-lg border border-border bg-subtle/40 p-3"
                >
                  <textarea
                    rows={2}
                    maxLength={2000}
                    value={replyBody}
                    onChange={(e) => setReplyBody(e.target.value)}
                    placeholder="Write a helpful reply..."
                    className={[controlBaseClasses, controlStateClasses(false), "text-sm"].join(" ")}
                    required
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Reply tag"
                      value={replyTag}
                      onChange={(e) => setReplyTag(e.target.value as CommentTag)}
                      className={[controlBaseClasses, controlStateClasses(false), "h-9 w-auto appearance-none text-xs"].join(" ")}
                    >
                      <option value="general">General</option>
                      <option value="clarification">Clarification</option>
                      <option value="errata">Errata</option>
                      <option value="solution">Solution</option>
                    </select>
                    <input
                      type="number"
                      min={1}
                      max={pageCount ?? 2000}
                      aria-label="Tag page number"
                      value={replyPage}
                      onChange={(e) => setReplyPage(e.target.value)}
                      placeholder="Page #"
                      className={[controlBaseClasses, controlStateClasses(false), "h-9 w-24 font-mono text-xs"].join(" ")}
                    />
                    <div className="ml-auto flex items-center gap-2">
                      <Button type="button" variant="ghost" size="sm" onClick={() => setReplyOpen(false)}>
                        Cancel
                      </Button>
                      <Button type="submit" size="sm" disabled={busy}>
                        Post reply
                      </Button>
                    </div>
                  </div>
                </form>
              ) : null}

              {reportOpen ? (
                <form
                  onSubmit={submitReport}
                  className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-danger-border bg-danger-soft/30 p-2.5"
                >
                  <input
                    type="text"
                    maxLength={120}
                    aria-label="Report reason"
                    value={reportReason}
                    onChange={(e) => setReportReason(e.target.value)}
                    placeholder="Reason for reporting this comment"
                    className={[controlBaseClasses, controlStateClasses(false), "h-9 min-w-[200px] flex-1 text-xs"].join(" ")}
                    required
                  />
                  <Button type="submit" variant="danger" size="sm" disabled={busy}>
                    Submit report
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setReportOpen(false)}>
                    Cancel
                  </Button>
                </form>
              ) : null}

              {comment.replies.length > 0 ? (
                <div className="mt-1">
                  {comment.replies.map((child) => (
                    <ThreadNode
                      key={child.id}
                      comment={child}
                      depth={depth + 1}
                      canAccept={canAccept}
                      canModerate={canModerate}
                      currentUserId={currentUserId}
                      isVerified={isVerified}
                      onVote={onVote}
                      onAccept={onAccept}
                      onDelete={onDelete}
                      onReply={onReply}
                      onReport={onReport}
                      onJumpToPage={onJumpToPage}
                      pageCount={pageCount}
                    />
                  ))}
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function CommentThread({
  resourceId,
  resourceUploaderId,
  pageCount,
  onJumpToPage,
}: CommentThreadProps) {
  const { user, isVerified, isModerator, isAdmin } = useAuth();
  const [sort, setSort] = useState<"top" | "new">("top");
  const [comments, setComments] = useState<ResourceComment[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [newBody, setNewBody] = useState("");
  const [newTag, setNewTag] = useState<CommentTag>("general");
  const [newPage, setNewPage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const canModerate = isModerator || isAdmin;
  const canAccept = Boolean(
    user && (user.id === resourceUploaderId || canModerate)
  );

  const loadComments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient<ApiEnvelope<ResourceCommentsResponse>>(
        `/resources/${encodeURIComponent(resourceId)}/comments?sort=${sort}`
      );
      setComments(res.data?.comments ?? []);
      setTotalCount(res.data?.totalCount ?? 0);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not load discussions for this Study Resource."
      );
    } finally {
      setLoading(false);
    }
  }, [resourceId, sort]);

  useEffect(() => {
    void loadComments();
  }, [loadComments]);

  async function handleCreateRoot(e: FormEvent) {
    e.preventDefault();
    setSubmitError(null);
    if (!newBody.trim()) return;
    setSubmitting(true);
    try {
      const parsedPage = newPage.trim() ? Number(newPage.trim()) : null;
      const res = await apiClient<ApiEnvelope<ResourceComment>>(
        `/resources/${encodeURIComponent(resourceId)}/comments`,
        {
          method: "POST",
          body: JSON.stringify({
            body: newBody.trim(),
            tag: newTag,
            pageNo:
              parsedPage && Number.isInteger(parsedPage) && parsedPage >= 1
                ? parsedPage
                : null,
          }),
        }
      );
      setComments((prev) => [res.data, ...prev]);
      setTotalCount((n) => n + 1);
      setNewBody("");
      setNewTag("general");
      setNewPage("");
    } catch (err) {
      setSubmitError(
        err instanceof ApiError ? err.message : "Could not post comment."
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReply(
    parentId: string,
    body: string,
    tag: CommentTag,
    pageNo: number | null
  ) {
    setActionError(null);
    try {
      const res = await apiClient<ApiEnvelope<ResourceComment>>(
        `/resources/${encodeURIComponent(resourceId)}/comments`,
        {
          method: "POST",
          body: JSON.stringify({ parentId, body, tag, pageNo }),
        }
      );
      setComments((prev) => appendReplyInTree(prev, parentId, res.data));
      setTotalCount((n) => n + 1);
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : "Could not post reply."
      );
      throw err;
    }
  }

  async function handleVote(commentId: string) {
    setActionError(null);
    try {
      const res = await apiClient<ApiEnvelope<{ voted: boolean; upvotesCount: number }>>(
        `/comments/${encodeURIComponent(commentId)}/vote`,
        { method: "POST" }
      );
      setComments((prev) =>
        updateCommentInTree(prev, commentId, (node) => ({
          ...node,
          viewerHasVoted: res.data.voted,
          upvotesCount: res.data.upvotesCount,
        }))
      );
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : "Could not update upvote."
      );
    }
  }

  async function handleAccept(commentId: string) {
    setActionError(null);
    try {
      const res = await apiClient<ApiEnvelope<{ isAcceptedSolution: boolean }>>(
        `/comments/${encodeURIComponent(commentId)}/accept`,
        { method: "PATCH" }
      );
      setComments((prev) =>
        updateCommentInTree(prev, commentId, (node) => ({
          ...node,
          isAcceptedSolution: res.data.isAcceptedSolution,
        }))
      );
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : "Could not mark solution."
      );
    }
  }

  async function handleDelete(commentId: string) {
    setActionError(null);
    try {
      await apiClient(`/comments/${encodeURIComponent(commentId)}`, {
        method: "DELETE",
      });
      await loadComments();
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : "Could not remove comment."
      );
    }
  }

  async function handleReport(commentId: string, reason: string) {
    setActionError(null);
    try {
      await apiClient("/reports/community", {
        method: "POST",
        body: JSON.stringify({
          targetType: "resource_comment",
          targetId: commentId,
          reason,
        }),
      });
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : "Could not submit report."
      );
      throw err;
    }
  }

  return (
    <section
      id="discussion"
      aria-labelledby="discussion-heading"
      className="space-y-4 rounded-xl border border-border bg-surface p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-accent" strokeWidth={1.6} aria-hidden="true" />
          <h2 id="discussion-heading" className="font-serif text-xl font-medium text-ink">
            Discussion
          </h2>
          <span className="font-mono text-xs text-ink-muted tabular-nums">
            ({totalCount})
          </span>
        </div>

        <div
          role="group"
          aria-label="Sort comments"
          className="inline-flex rounded-lg border border-border bg-canvas p-0.5"
        >
          {(
            [
              ["top", "Top"],
              ["new", "New"],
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

      {isVerified ? (
        <form onSubmit={handleCreateRoot} className="space-y-3 rounded-xl border border-border bg-subtle/40 p-4">
          <label htmlFor="new-discussion-comment" className="sr-only">
            Add a discussion comment
          </label>
          <textarea
            id="new-discussion-comment"
            rows={3}
            maxLength={2000}
            value={newBody}
            onChange={(e) => setNewBody(e.target.value)}
            placeholder="Share a clarification, flag an errata correction, or post a worked solution."
            className={[controlBaseClasses, controlStateClasses(false), "text-sm bg-surface"].join(" ")}
            required
          />
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Comment tag"
              value={newTag}
              onChange={(e) => setNewTag(e.target.value as CommentTag)}
              className={[controlBaseClasses, controlStateClasses(false), "h-9 w-auto appearance-none bg-surface text-xs"].join(" ")}
            >
              <option value="general">General</option>
              <option value="clarification">Clarification</option>
              <option value="errata">Errata</option>
              <option value="solution">Solution</option>
            </select>
            <input
              type="number"
              min={1}
              max={pageCount ?? 2000}
              aria-label="Tag page #"
              value={newPage}
              onChange={(e) => setNewPage(e.target.value)}
              placeholder="Tag page #N"
              className={[controlBaseClasses, controlStateClasses(false), "h-9 w-32 bg-surface font-mono text-xs"].join(" ")}
            />
            <div className="ml-auto">
              <Button type="submit" size="sm" disabled={submitting}>
                {submitting ? "Posting..." : "Post comment"}
              </Button>
            </div>
          </div>
          {submitError ? (
            <Banner tone="error">
              <p>{submitError}</p>
            </Banner>
          ) : null}
        </form>
      ) : (
        <div className="rounded-lg border border-border bg-subtle/40 px-4 py-3 text-sm text-ink-secondary">
          {user ? (
            <>
              <Link to="/verify-email" className="font-medium text-accent hover:underline">
                Verify your email
              </Link>{" "}
              to join the discussion, upvote helpful replies, or flag errata.
            </>
          ) : (
            <>
              <Link to="/login" className="font-medium text-accent hover:underline">
                Log in
              </Link>{" "}
              to post comments, upvote solutions, or link page corrections.
            </>
          )}
        </div>
      )}

      {actionError ? (
        <Banner tone="error">
          <p>{actionError}</p>
        </Banner>
      ) : null}

      {error ? (
        <Banner tone="error">
          <p>{error}</p>
        </Banner>
      ) : loading ? (
        <div className="space-y-3">
          <Skeleton className="h-20 w-full rounded-lg" />
          <Skeleton className="h-16 w-full rounded-lg" />
        </div>
      ) : comments.length === 0 ? (
        <p className="py-6 text-center text-sm text-ink-muted">
          No discussion comments yet. Start by noting a clarification, typo, or solution.
        </p>
      ) : (
        <div className="divide-y divide-border">
          {comments.map((comment) => (
            <ThreadNode
              key={comment.id}
              comment={comment}
              depth={0}
              canAccept={canAccept}
              canModerate={canModerate}
              currentUserId={user?.id}
              isVerified={isVerified}
              onVote={handleVote}
              onAccept={handleAccept}
              onDelete={handleDelete}
              onReply={handleReply}
              onReport={handleReport}
              onJumpToPage={onJumpToPage}
              pageCount={pageCount}
            />
          ))}
        </div>
      )}
    </section>
  );
}

export default CommentThread;
