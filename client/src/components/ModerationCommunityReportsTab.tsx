import { MessageSquareWarning, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiClient } from "../api/client";
import type { ApiEnvelope, Report } from "../types/api";
import { Banner, Button, CodePill, Skeleton, TextAreaField } from "./ui";

export interface ModerationCommunityReportsTabProps {
  refreshKey?: number;
}

const TARGET_LABEL: Record<string, string> = {
  resource_comment: "Discussion Comment",
  course_post: "Course Post",
  course_post_comment: "Course Post reply",
};

export function ModerationCommunityReportsTab({
  refreshKey = 0,
}: ModerationCommunityReportsTabProps) {
  const [reports, setReports] = useState<Report[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient<ApiEnvelope<{ items: Report[] }>>(
        "/moderation/queue?tab=community_reports"
      );
      setReports(Array.isArray(res.data?.items) ? res.data.items : []);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not load community reports."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  async function handleResolve(
    reportId: string,
    status: "resolved" | "dismissed",
    removeTarget: boolean
  ) {
    setBusyId(reportId);
    setNotice(null);
    try {
      await apiClient(`/reports/${reportId}`, {
        method: "PATCH",
        body: JSON.stringify({
          status,
          resolutionNote: notes[reportId]?.trim() || null,
          removeTarget,
        }),
      });
      setReports((prev) => prev.filter((item) => item.id !== reportId));
      setNotice({
        tone: "success",
        text: removeTarget
          ? "Report resolved and community item removed."
          : "Report dismissed.",
      });
    } catch (err) {
      setNotice({
        tone: "error",
        text:
          err instanceof Error ? err.message : "Could not update report status.",
      });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      {notice ? (
        <Banner tone={notice.tone}>
          <p>{notice.text}</p>
        </Banner>
      ) : null}

      {error ? (
        <Banner tone="error">
          <p>{error}</p>
        </Banner>
      ) : loading ? (
        <div className="space-y-3">
          <Skeleton className="h-28 w-full rounded-xl" />
          <Skeleton className="h-28 w-full rounded-xl" />
        </div>
      ) : reports.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface px-6 py-10 text-center">
          <MessageSquareWarning
            className="mx-auto h-6 w-6 text-ink-muted"
            strokeWidth={1.6}
            aria-hidden="true"
          />
          <p className="mt-2 text-sm text-ink-secondary">
            No open community reports in your assigned scope.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {reports.map((report) => {
            const targetType = report.targetType ?? "resource_comment";
            const snippet =
              report.resourceComment?.body ??
              report.coursePost?.title ??
              report.coursePostComment?.body ??
              "Reported item";
            const courseCode =
              report.resourceComment?.resource?.course?.code ??
              report.coursePost?.course?.code ??
              report.coursePostComment?.post?.course?.code;
            const contextHref = report.resourceComment?.resourceId
              ? `/resources/${report.resourceComment.resourceId}#discussion`
              : report.coursePost?.id
              ? `/posts/${report.coursePost.id}`
              : report.coursePostComment?.postId
              ? `/posts/${report.coursePostComment.postId}`
              : null;

            const authorName =
              report.resourceComment?.author?.name ??
              report.coursePost?.author?.name ??
              report.coursePostComment?.author?.name ??
              null;

            return (
              <article
                key={report.id}
                className="space-y-3 rounded-xl border border-border bg-surface p-4 sm:p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md border border-unverified-border bg-unverified-soft px-2 py-0.5 text-xs font-medium text-unverified">
                      {TARGET_LABEL[targetType] ?? "Community item"}
                    </span>
                    {courseCode ? <CodePill>{courseCode}</CodePill> : null}
                    <span className="text-xs font-medium text-ink">
                      {report.reason}
                    </span>
                  </div>
                  {contextHref ? (
                    <Link
                      to={contextHref}
                      className="text-xs font-medium text-accent hover:underline"
                    >
                      Inspect thread
                    </Link>
                  ) : null}
                </div>

                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted">
                  {report.reporter?.name ? (
                    <span>Reported by {report.reporter.name}</span>
                  ) : null}
                  {authorName ? <span>Author: {authorName}</span> : null}
                </div>

                <blockquote className="rounded-lg border-l-2 border-border-strong bg-subtle/50 px-3 py-2 text-sm text-ink-secondary">
                  {snippet}
                </blockquote>

                {report.details ? (
                  <p className="text-xs text-ink-secondary">
                    Details: {report.details}
                  </p>
                ) : null}

                <TextAreaField
                  label="Resolution note (optional)"
                  rows={2}
                  value={notes[report.id] ?? ""}
                  onChange={(e) =>
                    setNotes((prev) => ({ ...prev, [report.id]: e.target.value }))
                  }
                  placeholder="Optional note explaining why this item was kept or removed."
                />

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    disabled={busyId === report.id}
                    onClick={() => void handleResolve(report.id, "resolved", true)}
                  >
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                    <span>Remove item</span>
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={busyId === report.id}
                    onClick={() => void handleResolve(report.id, "resolved", false)}
                  >
                    Resolve (keep item)
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busyId === report.id}
                    onClick={() => void handleResolve(report.id, "dismissed", false)}
                  >
                    Dismiss report
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default ModerationCommunityReportsTab;
