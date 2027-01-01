import {
  CheckCircle2,
  ChevronRight,
  Download,
  ExternalLink,
  Flag,
  Pencil,
  RotateCcw,
  ShieldOff,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ApiError, apiClient, getApiBaseUrl } from "../api/client";
import { CommentThread } from "../components/CommentThread";
import {
  EditResourceDialog,
  type EditableResource,
} from "../components/EditResourceDialog";
import { PdfViewer } from "../components/PdfViewer";
import { ReportDialog } from "../components/ReportDialog";
import { ResourceRatingSection } from "../components/ResourceRatingSection";
import {
  Banner,
  Button,
  CodePill,
  Skeleton,
  Tag,
  TextField,
  VerificationBadge,
} from "../components/ui";
import { useAuth, type AuthUser } from "../context/AuthContext";
import type {
  ApiEnvelope,
  Department,
  ExamType,
  ResourceType,
  Semester,
  TagItem,
} from "../types/api";
import { formatFileSize } from "../utils/archive";

const RESOURCE_TYPE_LABELS: Record<ResourceType, string> = {
  past_exam: "Past exam",
  notes: "Notes",
  slides: "Slides",
  other: "Other",
};

const SEMESTER_LABELS: Record<Semester, string> = {
  semester_1: "Semester 1",
  semester_2: "Semester 2",
  summer: "Summer",
};

const EXAM_TYPE_LABELS: Record<ExamType, string> = {
  midterm: "Midterm",
  final: "Final",
  quiz: "Quiz",
  assignment: "Assignment",
  other: "Other",
};

function formatDate(iso?: string | null): string | null {
  if (!iso) return null;
  try {
    return new Intl.DateTimeFormat("en", {
      year: "numeric",
      month: "short",
      day: "numeric",
    }).format(new Date(iso));
  } catch {
    return null;
  }
}

function isSafeHttpOrRelativeUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  return (
    url.startsWith("https://") ||
    url.startsWith("http://") ||
    (url.startsWith("/") && !url.startsWith("//"))
  );
}

function getTagNames(tags?: Array<TagItem | string>): string[] {
  if (!tags || tags.length === 0) return [];
  return tags
    .map((item) => (typeof item === "string" ? item : item.name))
    .filter(Boolean);
}

function hasModeratorScopeForResource(
  user: AuthUser | null,
  courseId: string,
  departments?: Department[]
): boolean {
  if (!user) return false;
  if (user.role === "admin") return true;
  if (user.role !== "moderator") return false;

  const scopes = user.moderatorScopes ?? [];
  if (scopes.length === 0) return false;

  const deptIds = new Set((departments ?? []).map((dept) => dept.id));
  return scopes.some(
    (scope) =>
      (scope.courseId && scope.courseId === courseId) ||
      (scope.departmentId && deptIds.has(scope.departmentId))
  );
}

export function ResourceDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, isVerified, isAdmin } = useAuth();

  const rawPageParam = searchParams.get("page")?.trim() ?? "";
  const parsedPageParam = /^\d+$/.test(rawPageParam)
    ? Number(rawPageParam)
    : NaN;
  const initialPage =
    Number.isInteger(parsedPageParam) && parsedPageParam >= 1
      ? parsedPageParam
      : null;

  const [resource, setResource] = useState<EditableResource | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [reportOpen, setReportOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);

  const [showTakedownForm, setShowTakedownForm] = useState(false);
  const [takedownReason, setTakedownReason] = useState("");
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [downloadingFile, setDownloadingFile] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);

  const fetchResource = useCallback(async () => {
    if (!id) {
      setNotFound(true);
      setLoading(false);
      return;
    }

    try {
      const res = await apiClient<
        ApiEnvelope<EditableResource> | EditableResource
      >(`/resources/${encodeURIComponent(id)}`);
      const data =
        "data" in res && res.data ? res.data : (res as EditableResource);
      setResource(data);
      setNotFound(false);
      setError(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setNotFound(true);
        setError(null);
      } else {
        setError(
          err instanceof Error
            ? err.message
            : "Could not load this Study Resource."
        );
      }
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    setLoading(true);
    setActionFeedback(null);
    setShowTakedownForm(false);
    setShowDeleteConfirm(false);
    void fetchResource();
  }, [fetchResource]);

  const handleVerify = async () => {
    if (!resource) return;
    setActionFeedback(null);
    setActionBusy("verify");
    try {
      const res = await apiClient<ApiEnvelope<Partial<EditableResource>>>(
        `/resources/${encodeURIComponent(resource.id)}/verify`,
        { method: "POST" }
      );
      setResource((prev) =>
        prev
          ? {
              ...prev,
              verificationStatus: "verified",
              verifiedAt:
                res.data?.verifiedAt ?? new Date().toISOString(),
              verifiedBy:
                res.data?.verifiedBy ??
                (user ? { id: user.id, name: user.name } : prev.verifiedBy),
              takedownReason: null,
            }
          : prev
      );
      setActionFeedback({
        tone: "success",
        message: "Study Resource marked as Verified.",
      });
    } catch (err) {
      setActionFeedback({
        tone: "error",
        message:
          err instanceof Error
            ? err.message
            : "Could not verify this Study Resource.",
      });
    } finally {
      setActionBusy(null);
    }
  };

  const handleTakedown = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!resource) return;

    const reason = takedownReason.trim();
    if (!reason) {
      setActionFeedback({
        tone: "error",
        message: "Enter a brief reason before taking down this Study Resource.",
      });
      return;
    }

    setActionFeedback(null);
    setActionBusy("takedown");
    try {
      await apiClient(
        `/resources/${encodeURIComponent(resource.id)}/takedown`,
        {
          method: "POST",
          body: JSON.stringify({ reason }),
        }
      );
      setResource((prev) =>
        prev
          ? {
              ...prev,
              verificationStatus: "taken_down",
              takedownReason: reason,
              takenDownAt: new Date().toISOString(),
              takenDownBy: user
                ? { id: user.id, name: user.name }
                : prev.takenDownBy,
            }
          : prev
      );
      setTakedownReason("");
      setShowTakedownForm(false);
      setActionFeedback({
        tone: "success",
        message:
          "Study Resource taken down and removed from public archive views.",
      });
    } catch (err) {
      setActionFeedback({
        tone: "error",
        message:
          err instanceof Error
            ? err.message
            : "Could not take down this Study Resource.",
      });
    } finally {
      setActionBusy(null);
    }
  };

  const handleRestore = async () => {
    if (!resource) return;
    setActionFeedback(null);
    setActionBusy("restore");
    try {
      await apiClient(
        `/resources/${encodeURIComponent(resource.id)}/restore`,
        { method: "POST" }
      );
      setResource((prev) =>
        prev
          ? {
              ...prev,
              verificationStatus: "unverified",
              takedownReason: null,
              takenDownAt: null,
              takenDownBy: null,
            }
          : prev
      );
      setActionFeedback({
        tone: "success",
        message:
          "Study Resource restored to the public archive as Unverified.",
      });
    } catch (err) {
      setActionFeedback({
        tone: "error",
        message:
          err instanceof Error
            ? err.message
            : "Could not restore this Study Resource.",
      });
    } finally {
      setActionBusy(null);
    }
  };

  const handleDelete = async () => {
    if (!resource) return;
    setActionFeedback(null);
    setActionBusy("delete");
    try {
      await apiClient(`/resources/${encodeURIComponent(resource.id)}`, {
        method: "DELETE",
      });
      navigate(`/courses/${resource.courseId}`);
    } catch (err) {
      setActionFeedback({
        tone: "error",
        message:
          err instanceof Error
            ? err.message
            : "Could not delete this Study Resource.",
      });
      setActionBusy(null);
    }
  };

  const handleAuthenticatedDownload = async () => {
    if (!resource) return;
    setActionFeedback(null);
    setDownloadingFile(true);
    const fallbackUrl = isSafeHttpOrRelativeUrl(resource.fileUrl)
      ? resource.fileUrl
      : null;
    try {
      const res = await apiClient<
        ApiEnvelope<{ url: string; filename?: string }> | { url: string; filename?: string }
      >(`/resources/${encodeURIComponent(resource.id)}/download?format=json`);
      const payload =
        "data" in res && res.data
          ? res.data
          : (res as { url: string; filename?: string });
      const targetUrl = isSafeHttpOrRelativeUrl(payload?.url)
        ? payload.url
        : fallbackUrl;
      if (!targetUrl) {
        throw new Error("Download URL is unavailable for this file.");
      }
      window.open(targetUrl, "_blank", "noopener,noreferrer");
    } catch (err) {
      if (fallbackUrl) {
        window.open(fallbackUrl, "_blank", "noopener,noreferrer");
      } else {
        setActionFeedback({
          tone: "error",
          message:
            err instanceof Error
              ? err.message
              : "Could not download this Study Resource.",
        });
      }
    } finally {
      setDownloadingFile(false);
    }
  };

  const handleRatingSummaryChange = useCallback(
    ({ avgRating, ratingCount }: { avgRating: number; ratingCount: number }) => {
      setResource((prev) =>
        prev
          ? { ...prev, avgRating, averageRating: avgRating, ratingCount }
          : prev
      );
    },
    []
  );

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-5xl space-y-6 py-4">
        <Skeleton className="h-5 w-48" />
        <div className="rounded-xl border border-border bg-surface p-6 space-y-4">
          <div className="flex gap-2">
            <Skeleton className="h-6 w-20" />
            <Skeleton className="h-6 w-24" />
          </div>
          <Skeleton className="h-8 w-3/4" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-10 w-64" />
        </div>
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="mx-auto w-full max-w-xl py-8">
        <div className="rounded-xl border border-border bg-surface p-6 sm:p-8 space-y-4">
          <h1 className="font-serif text-2xl font-medium text-ink">
            Study Resource not found
          </h1>
          <p className="text-sm leading-relaxed text-ink-secondary">
            This Study Resource may have been removed or taken down from the
            public archive.
          </p>
          <Link
            to="/courses"
            className="inline-flex min-h-11 items-center rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-accent-hover"
          >
            Back to archive
          </Link>
        </div>
      </div>
    );
  }

  if (error || !resource) {
    return (
      <div className="mx-auto w-full max-w-xl py-8 space-y-4">
        <Banner tone="error" title="Could not load Study Resource">
          <p>{error ?? "An unexpected error occurred."}</p>
        </Banner>
        <div className="flex flex-wrap gap-3">
          <Button type="button" onClick={() => void fetchResource()}>
            Try again
          </Button>
          <Link
            to="/courses"
            className="inline-flex min-h-11 items-center rounded-lg border border-border-strong bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors hover:bg-subtle"
          >
            Back to archive
          </Link>
        </div>
      </div>
    );
  }

  const uploaderName =
    resource.uploader?.name ?? resource.uploadedBy?.name ?? null;
  const uploaderId = resource.uploader?.id ?? resource.uploadedBy?.id ?? null;
  const fileName = resource.originalFilename ?? resource.fileName ?? null;
  const tags = getTagNames(resource.tags);
  const formattedSize = formatFileSize(resource.fileSize);
  const createdDate = formatDate(resource.createdAt);
  const verifiedDate = formatDate(resource.verifiedAt);

  const downloadUrl = `${getApiBaseUrl()}/api/resources/${encodeURIComponent(resource.id)}/download`;
  const openFileUrl = isSafeHttpOrRelativeUrl(resource.fileUrl)
    ? resource.fileUrl
    : downloadUrl;

  const isOwner = Boolean(user && uploaderId && user.id === uploaderId);
  const canModerate = hasModeratorScopeForResource(
    user,
    resource.courseId,
    resource.course?.departments
  );
  const canEdit = isOwner || canModerate;
  const canDelete = isOwner || isAdmin;
  const hasAnyInlineAction = canEdit || canModerate || canDelete;

  const courseCode = resource.course?.code;
  const courseTitle = resource.course?.title;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 py-2 sm:py-4">
      <nav aria-label="Breadcrumb" className="text-sm text-ink-muted">
        <ol className="flex flex-wrap items-center gap-1.5">
          <li>
            <Link
              to="/courses"
              className="transition-colors hover:text-ink hover:underline"
            >
              Archive
            </Link>
          </li>
          <li aria-hidden="true">
            <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.6} />
          </li>
          <li>
            <Link
              to={`/courses/${resource.courseId}`}
              className="transition-colors hover:text-ink hover:underline"
            >
              {courseCode ? `${courseCode}${courseTitle ? ` · ${courseTitle}` : ""}` : "Course"}
            </Link>
          </li>
        </ol>
      </nav>

      {resource.verificationStatus === "taken_down" ? (
        <Banner tone="error" title="Taken down from public archive">
          <p>
            This Study Resource is hidden from public lists and search.
            {resource.takedownReason ? (
              <>
                {" "}
                Reason:{" "}
                <span className="font-medium text-ink">
                  {resource.takedownReason}
                </span>
              </>
            ) : null}
          </p>
        </Banner>
      ) : null}

      <header className="rounded-xl border border-border bg-surface p-5 sm:p-6 space-y-5">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {courseCode ? <CodePill>{courseCode}</CodePill> : null}
            <Tag>{RESOURCE_TYPE_LABELS[resource.resourceType] ?? "Other"}</Tag>
            <VerificationBadge status={resource.verificationStatus} />
          </div>

          <h1 className="font-serif text-2xl font-medium tracking-tight text-ink sm:text-3xl">
            {resource.title}
          </h1>

          {resource.description ? (
            <p className="max-w-3xl text-sm leading-relaxed text-ink-secondary sm:text-base">
              {resource.description}
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 border-t border-border pt-4">
          {resource.verificationStatus === "taken_down" ? (
            <>
              <button
                type="button"
                disabled={downloadingFile}
                onClick={() => void handleAuthenticatedDownload()}
                className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-accent-hover disabled:opacity-60"
              >
                <Download className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
                <span>{downloadingFile ? "Downloading..." : "Download"}</span>
              </button>

              <button
                type="button"
                disabled={downloadingFile}
                onClick={() => void handleAuthenticatedDownload()}
                className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-border-strong bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors hover:bg-subtle disabled:opacity-60"
              >
                <ExternalLink className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
                <span>Open file</span>
              </button>
            </>
          ) : (
            <>
              <a
                href={downloadUrl}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-accent-hover"
              >
                <Download className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
                <span>Download</span>
              </a>

              <a
                href={openFileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border-strong bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors hover:bg-subtle"
              >
                <ExternalLink className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
                <span>Open file</span>
              </a>
            </>
          )}

          {resource.verificationStatus !== "taken_down" ? (
            user && isVerified ? (
              <Button
                type="button"
                variant="secondary"
                onClick={() => setReportOpen(true)}
              >
                <Flag className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
                <span>Report</span>
              </Button>
            ) : (
              <div className="flex items-center gap-2 text-xs text-ink-muted">
                <Button type="button" variant="secondary" size="sm" disabled>
                  <Flag className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                  <span>Report</span>
                </Button>
                <span>
                  {user ? (
                    <Link
                      to="/verify-email"
                      className="font-medium text-accent hover:underline"
                    >
                      Verify email to report
                    </Link>
                  ) : (
                    <Link
                      to="/login"
                      className="font-medium text-accent hover:underline"
                    >
                      Log in to report
                    </Link>
                  )}
                </span>
              </div>
            )
          ) : null}
        </div>

        {hasAnyInlineAction ? (
          <div className="space-y-3 border-t border-border pt-4">
            {actionFeedback ? (
              <Banner tone={actionFeedback.tone}>
                <p>{actionFeedback.message}</p>
              </Banner>
            ) : null}

            <div className="flex flex-wrap items-center gap-2">
              {canModerate && resource.verificationStatus === "unverified" ? (
                <Button
                  type="button"
                  size="sm"
                  disabled={actionBusy !== null}
                  onClick={() => void handleVerify()}
                >
                  <CheckCircle2 className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
                  <span>
                    {actionBusy === "verify" ? "Verifying..." : "Verify"}
                  </span>
                </Button>
              ) : null}

              {canEdit ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={actionBusy !== null}
                  onClick={() => setEditOpen(true)}
                >
                  <Pencil className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
                  <span>Edit metadata</span>
                </Button>
              ) : null}

              {canModerate && resource.verificationStatus !== "taken_down" ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={actionBusy !== null}
                  onClick={() => {
                    setShowTakedownForm((prev) => !prev);
                    setShowDeleteConfirm(false);
                    setActionFeedback(null);
                  }}
                >
                  <ShieldOff className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
                  <span>Take down</span>
                </Button>
              ) : null}

              {isAdmin && resource.verificationStatus === "taken_down" ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={actionBusy !== null}
                  onClick={() => void handleRestore()}
                >
                  <RotateCcw className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
                  <span>
                    {actionBusy === "restore" ? "Restoring..." : "Restore"}
                  </span>
                </Button>
              ) : null}

              {canDelete ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={actionBusy !== null}
                  onClick={() => {
                    setShowDeleteConfirm((prev) => !prev);
                    setShowTakedownForm(false);
                    setActionFeedback(null);
                  }}
                  className="text-danger hover:bg-danger-soft hover:text-danger"
                >
                  <Trash2 className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
                  <span>Delete</span>
                </Button>
              ) : null}
            </div>

            {showTakedownForm ? (
              <form
                onSubmit={handleTakedown}
                className="space-y-3 rounded-lg border border-danger-border bg-danger-soft/40 p-4"
              >
                <TextField
                  label="Takedown reason"
                  value={takedownReason}
                  onChange={(e) => setTakedownReason(e.target.value)}
                  hint="Visible to Admins and Moderators in the moderation log."
                  maxLength={500}
                  required
                />
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="submit"
                    variant="danger"
                    size="sm"
                    disabled={actionBusy === "takedown"}
                  >
                    {actionBusy === "takedown"
                      ? "Taking down..."
                      : "Confirm takedown"}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setShowTakedownForm(false);
                      setTakedownReason("");
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            ) : null}

            {showDeleteConfirm ? (
              <div className="space-y-3 rounded-lg border border-danger-border bg-danger-soft/40 p-4">
                <p className="text-sm text-ink">
                  Permanently delete this Study Resource and its stored file?
                  This action cannot be undone.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    disabled={actionBusy === "delete"}
                    onClick={() => void handleDelete()}
                  >
                    {actionBusy === "delete"
                      ? "Deleting..."
                      : "Confirm delete"}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setShowDeleteConfirm(false)}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </header>

      <section
        aria-label="Archival metadata"
        className="rounded-xl border border-border bg-surface p-5 sm:p-6"
      >
        <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1">
            <dt className="text-xs font-medium text-ink-muted">Course</dt>
            <dd className="text-sm text-ink">
              <Link
                to={`/courses/${resource.courseId}`}
                className="font-medium text-accent hover:text-accent-hover hover:underline"
              >
                {courseCode ? `${courseCode}` : "View course"}
              </Link>
              {courseTitle ? (
                <span className="block text-xs text-ink-secondary">
                  {courseTitle}
                </span>
              ) : null}
            </dd>
          </div>

          <div className="space-y-1">
            <dt className="text-xs font-medium text-ink-muted">Academic year</dt>
            <dd className="font-mono text-sm text-ink tabular-nums">
              {resource.academicYear || "Not specified"}
            </dd>
          </div>

          <div className="space-y-1">
            <dt className="text-xs font-medium text-ink-muted">Semester</dt>
            <dd className="text-sm text-ink">
              {resource.semester
                ? (SEMESTER_LABELS[resource.semester] ?? resource.semester)
                : "Not specified"}
            </dd>
          </div>

          <div className="space-y-1">
            <dt className="text-xs font-medium text-ink-muted">Exam type</dt>
            <dd className="text-sm text-ink">
              {resource.examType
                ? (EXAM_TYPE_LABELS[resource.examType] ?? resource.examType)
                : "Not specified"}
            </dd>
          </div>

          <div className="space-y-1">
            <dt className="text-xs font-medium text-ink-muted">Teacher</dt>
            <dd className="text-sm text-ink">
              {resource.teacherName || "Not specified"}
            </dd>
          </div>

          <div className="space-y-1">
            <dt className="text-xs font-medium text-ink-muted">Uploaded by</dt>
            <dd className="text-sm text-ink">
              {uploaderName || "Student"}
              {createdDate ? (
                <span className="block text-xs text-ink-muted tabular-nums">
                  {createdDate}
                </span>
              ) : null}
            </dd>
          </div>

          <div className="space-y-1">
            <dt className="text-xs font-medium text-ink-muted">File size</dt>
            <dd className="font-mono text-sm text-ink tabular-nums">
              {formattedSize || "Unknown"}
            </dd>
          </div>

          {resource.verificationStatus === "verified" &&
          resource.verifiedBy?.name ? (
            <div className="space-y-1">
              <dt className="text-xs font-medium text-ink-muted">Verified by</dt>
              <dd className="text-sm text-ink">
                {resource.verifiedBy.name}
                {verifiedDate ? (
                  <span className="block text-xs text-ink-muted tabular-nums">
                    {verifiedDate}
                  </span>
                ) : null}
              </dd>
            </div>
          ) : null}

          {tags.length > 0 ? (
            <div className="space-y-1.5 sm:col-span-2 lg:col-span-4">
              <dt className="text-xs font-medium text-ink-muted">Tags</dt>
              <dd className="flex flex-wrap gap-1.5">
                {tags.map((tag) => (
                  <Tag key={tag}>{tag}</Tag>
                ))}
              </dd>
            </div>
          ) : null}
        </dl>
      </section>

      {resource.needsOcrReview ||
      (resource.lowConfidencePages && resource.lowConfidencePages.length > 0) ? (
        (() => {
          const uniquePages = [
            ...new Set(resource.lowConfidencePages ?? []),
          ].sort((a, b) => a - b);
          return (
            <Banner tone="warning" title="Low OCR confidence detected">
              <p>
                {uniquePages.length > 0 ? (
                  <>
                    Extracted text on{" "}
                    <span className="font-mono text-ink tabular-nums">
                      {uniquePages.length === 1
                        ? `page ${uniquePages[0]}`
                        : `pages ${uniquePages.join(", ")}`}
                    </span>{" "}
                    had low OCR confidence and may need Moderator review.
                  </>
                ) : (
                  "Some scanned pages had low OCR confidence and may need Moderator review."
                )}
              </p>
            </Banner>
          );
        })()
      ) : null}

      <PdfViewer
        resourceId={resource.id}
        title={resource.title}
        fileUrl={resource.fileUrl}
        fileName={fileName}
        mimeType={resource.mimeType}
        fileSize={resource.fileSize}
        isTakenDown={resource.verificationStatus === "taken_down"}
        initialPage={initialPage}
      />

      {resource.verificationStatus !== "taken_down" ? (
        <ResourceRatingSection
          resourceId={resource.id}
          initialAverageRating={resource.avgRating ?? resource.averageRating ?? 0}
          initialRatingCount={resource.ratingCount ?? 0}
          onSummaryChange={handleRatingSummaryChange}
        />
      ) : null}

      {resource.verificationStatus !== "taken_down" ? (
        <CommentThread
          resourceId={resource.id}
          resourceUploaderId={resource.uploader?.id ?? resource.uploadedBy?.id ?? null}
          pageCount={resource.pageCount}
          onJumpToPage={(pageNo) => {
            const next = new URLSearchParams(searchParams);
            next.set("page", String(pageNo));
            setSearchParams(next, { replace: true });
            const viewer = document.querySelector("[aria-label='Document preview']");
            if (viewer instanceof HTMLElement) {
              viewer.scrollIntoView({ behavior: "smooth", block: "start" });
            } else {
              window.scrollTo({ top: 0, behavior: "smooth" });
            }
          }}
        />
      ) : null}

      {user && isVerified && resource.verificationStatus !== "taken_down" ? (
        <ReportDialog
          open={reportOpen}
          onClose={() => setReportOpen(false)}
          resourceId={resource.id}
          resourceTitle={resource.title}
        />
      ) : null}

      {canEdit ? (
        <EditResourceDialog
          open={editOpen}
          onClose={() => setEditOpen(false)}
          resource={resource}
          onSaved={(updated) => {
            setResource(updated);
            setActionFeedback({
              tone: "success",
              message: "Study Resource metadata updated.",
            });
          }}
        />
      ) : null}
    </div>
  );
}

export default ResourceDetailPage;
