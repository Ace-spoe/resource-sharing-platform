import {
  AlertCircle,
  BookOpenCheck,
  CheckCircle2,
  FileCheck2,
  Flag,
  MessageSquareWarning,
  RefreshCw,
  ShieldAlert,
  ShieldOff,
  UserCheck,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { Link } from "react-router-dom";
import { apiClient } from "../api/client";
import { ModerationCommunityReportsTab } from "../components/ModerationCommunityReportsTab";
import { ModerationIntelligenceTab } from "../components/ModerationIntelligenceTab";
import {
  Banner,
  Button,
  CodePill,
  Skeleton,
  Spinner,
  Tag,
  TextAreaField,
  TextField,
  VerificationBadge,
} from "../components/ui";
import { useAuth } from "../context/AuthContext";
import type {
  AlumniRequest,
  ApiEnvelope,
  Department,
  ExamType,
  ModeratorScope,
  Report,
  ResourceType,
  Semester,
  StudyResource,
} from "../types/api";
import { formatFileSize } from "../utils/archive";

type ModerationTab =
  | "unverified"
  | "reports"
  | "community_reports"
  | "alumni"
  | "intelligence"
  | "taken_down";

interface RawDepartmentJoin {
  department: Department;
}

interface QueueResource extends Omit<StudyResource, "course"> {
  takenDownBy?: { id: string; name: string | null } | null;
  takenDownAt?: string | null;
  _count?: { reports?: number };
  course?: {
    id: string;
    code: string;
    title: string;
    departments?: Array<Department | RawDepartmentJoin>;
  };
}

interface QueueScopesPayload {
  departmentIds?: string[];
  courseIds?: string[];
  scopes?: ModeratorScope[];
}

interface QueueResponseData {
  tab: string;
  scopes?: QueueScopesPayload;
  items: QueueResource[];
}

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

function formatDate(value?: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function extractDepartments(
  list?: Array<Department | RawDepartmentJoin>
): Department[] {
  if (!list) return [];
  return list
    .map((entry) => ("department" in entry ? entry.department : entry))
    .filter((dept): dept is Department => Boolean(dept?.id && dept?.name));
}

function extractList<T>(payload: ApiEnvelope<T[]> | T[] | null | undefined): T[] {
  if (!payload) return [];
  if (Array.isArray(payload)) return payload;
  return Array.isArray(payload.data) ? payload.data : [];
}

function extractQueue(
  payload: ApiEnvelope<QueueResponseData | QueueResource[]> | null | undefined
): { items: QueueResource[]; scopes: ModeratorScope[] } {
  const data = payload?.data;
  if (!data) return { items: [], scopes: [] };
  if (Array.isArray(data)) {
    return { items: data, scopes: [] };
  }
  return {
    items: Array.isArray(data.items) ? data.items : [],
    scopes: Array.isArray(data.scopes?.scopes) ? data.scopes.scopes : [],
  };
}

const ModerationPage = () => {
  const { user, loading: authLoading, isModerator, isAdmin } = useAuth();
  const canAccess = isModerator || isAdmin;

  const tabs = useMemo(
    () =>
      [
        {
          id: "unverified" as const,
          label: "Unverified uploads",
          icon: FileCheck2,
        },
        {
          id: "reports" as const,
          label: "Reports",
          icon: Flag,
        },
        {
          id: "community_reports" as const,
          label: "Community reports",
          icon: MessageSquareWarning,
        },
        {
          id: "alumni" as const,
          label: "Alumni requests",
          icon: UserCheck,
        },
        {
          id: "intelligence" as const,
          label: "OCR & topics",
          icon: BookOpenCheck,
        },
        ...(isAdmin
          ? [
              {
                id: "taken_down" as const,
                label: "Taken down",
                icon: ShieldOff,
              },
            ]
          : []),
      ],
    [isAdmin]
  );

  const [activeTab, setActiveTab] = useState<ModerationTab>("unverified");
  const [intelligenceRefreshKey, setIntelligenceRefreshKey] = useState(0);
  const [communityRefreshKey, setCommunityRefreshKey] = useState(0);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const [queueScopes, setQueueScopes] = useState<ModeratorScope[]>([]);
  const [unverifiedItems, setUnverifiedItems] = useState<QueueResource[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [alumniRequests, setAlumniRequests] = useState<AlumniRequest[]>([]);
  const [takenDownItems, setTakenDownItems] = useState<QueueResource[]>([]);

  const [loadingTab, setLoadingTab] = useState(false);
  const [tabError, setTabError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Inline takedown form state (shared by Unverified and Reports tabs)
  const [takedownTargetId, setTakedownTargetId] = useState<string | null>(null);
  const [takedownReason, setTakedownReason] = useState("");
  const [takedownError, setTakedownError] = useState<string | null>(null);

  // Report resolution notes keyed by report id
  const [resolutionNotes, setResolutionNotes] = useState<Record<string, string>>(
    {}
  );

  // Alumni reject inline form state
  const [rejectTargetId, setRejectTargetId] = useState<string | null>(null);
  const [rejectNote, setRejectNote] = useState("");

  useEffect(() => {
    if (!isAdmin && activeTab === "taken_down") {
      setActiveTab("unverified");
    }
  }, [isAdmin, activeTab]);

  const loadTabData = useCallback(
    async (tab: ModerationTab) => {
      if (!canAccess || tab === "intelligence" || tab === "community_reports") return;
      setLoadingTab(true);
      setTabError(null);

      try {
        if (tab === "unverified") {
          const res = await apiClient<
            ApiEnvelope<QueueResponseData | QueueResource[]>
          >("/moderation/queue?tab=unverified");
          const parsed = extractQueue(res);
          setUnverifiedItems(parsed.items);
          if (parsed.scopes.length > 0) {
            setQueueScopes(parsed.scopes);
          }
        } else if (tab === "reports") {
          const res = await apiClient<ApiEnvelope<Report[]> | Report[]>(
            "/reports?status=open"
          );
          setReports(extractList(res));
        } else if (tab === "alumni") {
          const res = await apiClient<
            ApiEnvelope<AlumniRequest[]> | AlumniRequest[]
          >("/alumni-requests?status=pending");
          setAlumniRequests(extractList(res));
        } else if (tab === "taken_down" && isAdmin) {
          const res = await apiClient<
            ApiEnvelope<QueueResponseData | QueueResource[]>
          >("/moderation/queue?tab=taken_down");
          const parsed = extractQueue(res);
          setTakenDownItems(parsed.items);
        }
      } catch (err) {
        setTabError(
          err instanceof Error
            ? err.message
            : "Could not load this moderation queue."
        );
      } finally {
        setLoadingTab(false);
      }
    },
    [canAccess, isAdmin]
  );

  useEffect(() => {
    if (authLoading || !canAccess || activeTab === "intelligence" || activeTab === "community_reports") return;
    void loadTabData(activeTab);
  }, [authLoading, canAccess, activeTab, loadTabData]);

  const effectiveScopes = useMemo(() => {
    if (user?.moderatorScopes && user.moderatorScopes.length > 0) {
      return user.moderatorScopes;
    }
    return queueScopes;
  }, [user?.moderatorScopes, queueScopes]);

  const handleTabKeyDown = (
    e: KeyboardEvent<HTMLButtonElement>,
    index: number
  ) => {
    let nextIndex: number | null = null;
    if (e.key === "ArrowRight") nextIndex = (index + 1) % tabs.length;
    else if (e.key === "ArrowLeft")
      nextIndex = (index - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") nextIndex = 0;
    else if (e.key === "End") nextIndex = tabs.length - 1;

    if (nextIndex !== null) {
      e.preventDefault();
      const target = tabs[nextIndex];
      setActiveTab(target.id);
      setTakedownTargetId(null);
      setTakedownReason("");
      setTakedownError(null);
      setRejectTargetId(null);
      setRejectNote("");
      tabRefs.current[nextIndex]?.focus();
    }
  };

  const handleSelectTab = (tabId: ModerationTab) => {
    setActiveTab(tabId);
    setTakedownTargetId(null);
    setTakedownReason("");
    setTakedownError(null);
    setRejectTargetId(null);
    setRejectNote("");
  };

  const handleVerifyResource = async (resource: QueueResource) => {
    setBusyKey(`verify:${resource.id}`);
    setNotice(null);
    try {
      await apiClient(`/resources/${resource.id}/verify`, { method: "POST" });
      setUnverifiedItems((prev) => prev.filter((item) => item.id !== resource.id));
      setNotice({
        tone: "success",
        text: `Verified "${resource.title}". It now displays a Verified badge.`,
      });
    } catch (err) {
      setNotice({
        tone: "error",
        text:
          err instanceof Error
            ? err.message
            : "Could not verify this Study Resource.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleConfirmTakedown = async (
    resourceId: string,
    resourceTitle: string,
    context: "unverified" | "reports"
  ) => {
    const trimmed = takedownReason.trim();
    if (!trimmed) {
      setTakedownError("Enter a reason before taking down this Study Resource.");
      return;
    }

    setBusyKey(`takedown:${resourceId}`);
    setTakedownError(null);
    setNotice(null);
    try {
      await apiClient(`/resources/${resourceId}/takedown`, {
        method: "POST",
        body: JSON.stringify({ reason: trimmed }),
      });
      if (context === "unverified") {
        setUnverifiedItems((prev) => prev.filter((item) => item.id !== resourceId));
      } else {
        setReports((prev) =>
          prev.map((rep) =>
            rep.resourceId === resourceId && rep.resource
              ? {
                  ...rep,
                  resource: {
                    ...rep.resource,
                    verificationStatus: "taken_down",
                  },
                }
              : rep
          )
        );
      }
      setTakedownTargetId(null);
      setTakedownReason("");
      setNotice({
        tone: "success",
        text: `Took down "${resourceTitle}". It is now hidden from public views.`,
      });
    } catch (err) {
      setTakedownError(
        err instanceof Error
          ? err.message
          : "Could not take down this Study Resource."
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleResolveReport = async (
    report: Report,
    status: "resolved" | "dismissed"
  ) => {
    const note = (resolutionNotes[report.id] ?? "").trim();
    setBusyKey(`report:${report.id}:${status}`);
    setNotice(null);
    try {
      await apiClient(`/reports/${report.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          status,
          ...(note ? { resolutionNote: note } : {}),
        }),
      });
      setReports((prev) => prev.filter((item) => item.id !== report.id));
      setResolutionNotes((prev) => {
        const next = { ...prev };
        delete next[report.id];
        return next;
      });
      setNotice({
        tone: "success",
        text:
          status === "resolved"
            ? "Report marked as resolved."
            : "Report dismissed.",
      });
    } catch (err) {
      setNotice({
        tone: "error",
        text:
          err instanceof Error
            ? err.message
            : "Could not update this Report.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleApproveAlumni = async (request: AlumniRequest) => {
    const displayName = request.name ?? request.user?.name ?? "Applicant";
    setBusyKey(`alumni-approve:${request.id}`);
    setNotice(null);
    try {
      await apiClient(`/alumni-requests/${request.id}/approve`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      setAlumniRequests((prev) => prev.filter((item) => item.id !== request.id));
      setNotice({
        tone: "success",
        text: `Approved Alumni Request for ${displayName}.`,
      });
    } catch (err) {
      setNotice({
        tone: "error",
        text:
          err instanceof Error
            ? err.message
            : "Could not approve this Alumni Request.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleRejectAlumni = async (request: AlumniRequest) => {
    const displayName = request.name ?? request.user?.name ?? "Applicant";
    const trimmedNote = rejectNote.trim();
    setBusyKey(`alumni-reject:${request.id}`);
    setNotice(null);
    try {
      await apiClient(`/alumni-requests/${request.id}/reject`, {
        method: "POST",
        body: JSON.stringify(trimmedNote ? { reviewNote: trimmedNote } : {}),
      });
      setAlumniRequests((prev) => prev.filter((item) => item.id !== request.id));
      setRejectTargetId(null);
      setRejectNote("");
      setNotice({
        tone: "success",
        text: `Rejected Alumni Request for ${displayName}.`,
      });
    } catch (err) {
      setNotice({
        tone: "error",
        text:
          err instanceof Error
            ? err.message
            : "Could not reject this Alumni Request.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleRestoreResource = async (resource: QueueResource) => {
    setBusyKey(`restore:${resource.id}`);
    setNotice(null);
    try {
      await apiClient(`/resources/${resource.id}/restore`, { method: "POST" });
      setTakenDownItems((prev) => prev.filter((item) => item.id !== resource.id));
      setNotice({
        tone: "success",
        text: `Restored "${resource.title}" with Unverified status.`,
      });
    } catch (err) {
      setNotice({
        tone: "error",
        text:
          err instanceof Error
            ? err.message
            : "Could not restore this Study Resource.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  if (authLoading) {
    return (
      <div className="mx-auto flex w-full max-w-5xl items-center justify-center py-16">
        <Spinner label="Checking Moderation permissions..." />
      </div>
    );
  }

  if (!canAccess) {
    return (
      <div className="mx-auto w-full max-w-lg py-8">
        <section
          aria-labelledby="moderation-forbidden-heading"
          className="rounded-xl border border-border bg-surface p-6 sm:p-8 space-y-4"
        >
          <div className="flex items-start gap-3">
            <ShieldAlert
              className="mt-0.5 h-5 w-5 shrink-0 text-danger"
              strokeWidth={1.6}
              aria-hidden="true"
            />
            <div className="space-y-1.5">
              <h1
                id="moderation-forbidden-heading"
                className="font-serif text-2xl font-medium tracking-tight text-ink"
              >
                Forbidden
              </h1>
              <p className="text-sm leading-relaxed text-ink-secondary">
                Moderator or Admin access is required to review Study Resources,
                Reports, and Alumni Requests.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-3 pt-1">
            <Link
              to="/courses"
              className="inline-flex min-h-11 items-center rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-accent-hover"
            >
              Browse Courses
            </Link>
            {!user ? (
              <Link
                to="/login"
                className="inline-flex min-h-11 items-center rounded-lg border border-border-strong bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors hover:bg-subtle"
              >
                Log in
              </Link>
            ) : null}
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 py-4 sm:py-6">
      <header className="space-y-4 border-b border-border pb-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1.5">
            <h1 className="font-serif text-2xl font-medium tracking-tight text-ink sm:text-3xl">
              Moderation console
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-ink-secondary">
              Review newly uploaded Study Resources, handle open Reports, and
              decide pending Alumni Requests within your assigned scope.
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              if (activeTab === "intelligence") {
                setIntelligenceRefreshKey((n) => n + 1);
              } else if (activeTab === "community_reports") {
                setCommunityRefreshKey((n) => n + 1);
              } else {
                void loadTabData(activeTab);
              }
            }}
            disabled={activeTab !== "intelligence" && activeTab !== "community_reports" && loadingTab}
            className="self-start"
          >
            <RefreshCw
              className={`h-4 w-4 shrink-0 ${loadingTab ? "animate-spin" : ""}`}
              strokeWidth={1.6}
              aria-hidden="true"
            />
            <span>Refresh</span>
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-ink-secondary">
          <span className="font-medium text-ink">Assigned scope:</span>
          {isAdmin ? (
            <Tag className="border-accent-border bg-accent-soft text-accent">
              All departments and courses
            </Tag>
          ) : effectiveScopes.length > 0 ? (
            effectiveScopes.map((scope) =>
              scope.course ? (
                <CodePill key={scope.id}>
                  Course: {scope.course.code}
                </CodePill>
              ) : scope.department ? (
                <Tag key={scope.id}>Department: {scope.department.name}</Tag>
              ) : (
                <Tag key={scope.id}>Scoped assignment</Tag>
              )
            )
          ) : (
            <span className="text-ink-muted">
              No Department or Course scopes assigned yet.
            </span>
          )}
        </div>
      </header>

      {notice ? (
        <Banner
          tone={notice.tone}
          role={notice.tone === "error" ? "alert" : "status"}
          action={
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="Dismiss message"
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-secondary hover:bg-surface/70 hover:text-ink cursor-pointer"
            >
              <X className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
            </button>
          }
        >
          <p>{notice.text}</p>
        </Banner>
      ) : null}

      <div
        role="tablist"
        aria-label="Moderation queues"
        className="flex flex-wrap gap-1 border-b border-border"
      >
        {tabs.map((tab, index) => {
          const Icon = tab.icon;
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[index] = el;
              }}
              id={`moderation-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={`moderation-panel-${tab.id}`}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => handleSelectTab(tab.id)}
              onKeyDown={(e) => handleTabKeyDown(e, index)}
              className={[
                "inline-flex min-h-11 items-center gap-2 border-b-2 px-3.5 py-2 text-sm font-medium transition-colors cursor-pointer",
                isSelected
                  ? "border-accent text-accent"
                  : "border-transparent text-ink-secondary hover:border-border-strong hover:text-ink",
              ].join(" ")}
            >
              <Icon className="h-4 w-4 shrink-0" strokeWidth={1.6} aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {activeTab !== "intelligence" && activeTab !== "community_reports" && tabError ? (
        <Banner
          tone="error"
          role="alert"
          action={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void loadTabData(activeTab)}
            >
              Try again
            </Button>
          }
        >
          <p>{tabError}</p>
        </Banner>
      ) : null}

      <section
        id={`moderation-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`moderation-tab-${activeTab}`}
        className="rounded-xl border border-border bg-surface"
      >
        {activeTab === "intelligence" ? (
          <ModerationIntelligenceTab
            refreshKey={intelligenceRefreshKey}
            onNotice={setNotice}
          />
        ) : activeTab === "community_reports" ? (
          <div className="p-5 sm:p-6">
            <ModerationCommunityReportsTab refreshKey={communityRefreshKey} />
          </div>
        ) : loadingTab ? (
          <div className="space-y-4 p-6">
            <Skeleton className="h-5 w-1/3" />
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : activeTab === "unverified" ? (
          unverifiedItems.length === 0 ? (
            <EmptyQueueState
              icon={CheckCircle2}
              title="No unverified Study Resources"
              description="Uploads within your scope have been reviewed. New Study Resources appear here immediately after upload."
            />
          ) : (
            <ul className="divide-y divide-border">
              {unverifiedItems.map((item) => {
                const courseDepts = extractDepartments(item.course?.departments);
                const uploaderName =
                  item.uploadedBy?.name ?? item.uploader?.name ?? "Unknown Student";
                const fileName = item.originalFilename ?? item.fileName;
                const fileSize = formatFileSize(item.fileSize);
                const isTakedownOpen = takedownTargetId === item.id;
                const isBusy =
                  busyKey === `verify:${item.id}` ||
                  busyKey === `takedown:${item.id}`;

                return (
                  <li key={item.id} className="space-y-4 p-5 sm:p-6">
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          {item.course?.code ? (
                            <CodePill>{item.course.code}</CodePill>
                          ) : null}
                          <VerificationBadge status={item.verificationStatus} />
                          <Tag>{RESOURCE_TYPE_LABELS[item.resourceType] ?? item.resourceType}</Tag>
                          {courseDepts.map((dept) => (
                            <Tag key={dept.id}>{dept.name}</Tag>
                          ))}
                        </div>

                        <Link
                          to={`/resources/${item.id}`}
                          className="block font-medium text-ink transition-colors hover:text-accent hover:underline"
                        >
                          {item.title}
                        </Link>

                        <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-secondary">
                          {item.academicYear ? (
                            <div className="inline-flex gap-1">
                              <dt className="text-ink-muted">Year:</dt>
                              <dd className="font-mono tabular-nums text-ink">
                                {item.academicYear}
                              </dd>
                            </div>
                          ) : null}
                          {item.semester ? (
                            <div className="inline-flex gap-1">
                              <dt className="text-ink-muted">Term:</dt>
                              <dd>{SEMESTER_LABELS[item.semester] ?? item.semester}</dd>
                            </div>
                          ) : null}
                          {item.examType ? (
                            <div className="inline-flex gap-1">
                              <dt className="text-ink-muted">Assessment:</dt>
                              <dd>{EXAM_TYPE_LABELS[item.examType] ?? item.examType}</dd>
                            </div>
                          ) : null}
                          {item.teacherName ? (
                            <div className="inline-flex gap-1">
                              <dt className="text-ink-muted">Instructor:</dt>
                              <dd>{item.teacherName}</dd>
                            </div>
                          ) : null}
                          <div className="inline-flex gap-1">
                            <dt className="text-ink-muted">Uploaded by:</dt>
                            <dd>{uploaderName}</dd>
                          </div>
                          <div className="inline-flex gap-1">
                            <dt className="text-ink-muted">Date:</dt>
                            <dd>{formatDate(item.createdAt)}</dd>
                          </div>
                          {fileName ? (
                            <div className="inline-flex gap-1">
                              <dt className="text-ink-muted">File:</dt>
                              <dd className="truncate max-w-52">
                                {fileName}
                                {fileSize ? ` (${fileSize})` : ""}
                              </dd>
                            </div>
                          ) : null}
                        </dl>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <Button
                          size="sm"
                          disabled={isBusy}
                          onClick={() => void handleVerifyResource(item)}
                        >
                          {busyKey === `verify:${item.id}`
                            ? "Verifying..."
                            : "Verify"}
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => {
                            setTakedownError(null);
                            if (isTakedownOpen) {
                              setTakedownTargetId(null);
                              setTakedownReason("");
                            } else {
                              setTakedownTargetId(item.id);
                              setTakedownReason("");
                            }
                          }}
                        >
                          Take down
                        </Button>
                      </div>
                    </div>

                    {isTakedownOpen ? (
                      <div className="rounded-lg border border-danger-border bg-danger-soft/35 p-4 space-y-3">
                        <TextField
                          label="Takedown reason"
                          value={takedownReason}
                          onChange={(e) => {
                            setTakedownError(null);
                            setTakedownReason(e.target.value);
                          }}
                          placeholder="For example: duplicate upload, unreadable scan, or copyright notice"
                          error={takedownError}
                          maxLength={500}
                          required
                        />
                        <div className="flex flex-wrap gap-2">
                          <Button
                            variant="danger"
                            size="sm"
                            disabled={busyKey === `takedown:${item.id}`}
                            onClick={() =>
                              void handleConfirmTakedown(
                                item.id,
                                item.title,
                                "unverified"
                              )
                            }
                          >
                            {busyKey === `takedown:${item.id}`
                              ? "Taking down..."
                              : "Confirm takedown"}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setTakedownTargetId(null);
                              setTakedownReason("");
                              setTakedownError(null);
                            }}
                          >
                            Cancel
                          </Button>
                        </div>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )
        ) : activeTab === "reports" ? (
          reports.length === 0 ? (
            <EmptyQueueState
              icon={Flag}
              title="No open Reports"
              description="All Reports in your scope have been resolved or dismissed."
            />
          ) : (
            <ul className="divide-y divide-border">
              {reports.map((report) => {
                const resource = report.resource;
                const isTakenDown = resource?.verificationStatus === "taken_down";
                const isTakedownOpen =
                  takedownTargetId === `report:${report.id}`;
                const isBusy =
                  busyKey?.startsWith(`report:${report.id}:`) ||
                  busyKey === `takedown:${report.resourceId}`;

                return (
                  <li key={report.id} className="space-y-4 p-5 sm:p-6">
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          {resource?.course?.code ? (
                            <CodePill>{resource.course.code}</CodePill>
                          ) : null}
                          {resource?.verificationStatus ? (
                            <VerificationBadge
                              status={resource.verificationStatus}
                            />
                          ) : null}
                          <Tag className="border-unverified-border bg-unverified-soft text-unverified">
                            Open Report
                          </Tag>
                        </div>

                        <div className="space-y-1">
                          <Link
                            to={`/resources/${report.resourceId}`}
                            className="block font-medium text-ink transition-colors hover:text-accent hover:underline"
                          >
                            {resource?.title ?? "Reported Study Resource"}
                          </Link>
                          <p className="text-sm font-medium text-ink">
                            Reason:{" "}
                            <span className="font-normal text-ink-secondary">
                              {report.reason}
                            </span>
                          </p>
                          {report.details ? (
                            <p className="text-sm leading-relaxed text-ink-secondary">
                              {report.details}
                            </p>
                          ) : null}
                        </div>

                        <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-secondary">
                          <div className="inline-flex gap-1">
                            <dt className="text-ink-muted">Reported by:</dt>
                            <dd>
                              {report.reporter?.name ??
                                report.reporter?.email ??
                                "Verified user"}
                            </dd>
                          </div>
                          <div className="inline-flex gap-1">
                            <dt className="text-ink-muted">Submitted:</dt>
                            <dd>{formatDate(report.createdAt)}</dd>
                          </div>
                        </dl>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <Button
                          size="sm"
                          disabled={Boolean(isBusy)}
                          onClick={() => void handleResolveReport(report, "resolved")}
                        >
                          {busyKey === `report:${report.id}:resolved`
                            ? "Resolving..."
                            : "Resolve"}
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={Boolean(isBusy)}
                          onClick={() => void handleResolveReport(report, "dismissed")}
                        >
                          {busyKey === `report:${report.id}:dismissed`
                            ? "Dismissing..."
                            : "Dismiss"}
                        </Button>
                        {!isTakenDown ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={Boolean(isBusy)}
                            onClick={() => {
                              setTakedownError(null);
                              if (isTakedownOpen) {
                                setTakedownTargetId(null);
                                setTakedownReason("");
                              } else {
                                setTakedownTargetId(`report:${report.id}`);
                                setTakedownReason(report.reason);
                              }
                            }}
                          >
                            Take down
                          </Button>
                        ) : null}
                      </div>
                    </div>

                    <div className="max-w-xl">
                      <TextField
                        label="Resolution note"
                        optional
                        value={resolutionNotes[report.id] ?? ""}
                        onChange={(e) =>
                          setResolutionNotes((prev) => ({
                            ...prev,
                            [report.id]: e.target.value,
                          }))
                        }
                        placeholder="Optional note recorded when resolving or dismissing"
                        maxLength={1000}
                      />
                    </div>

                    {isTakedownOpen ? (
                      <div className="rounded-lg border border-danger-border bg-danger-soft/35 p-4 space-y-3">
                        <TextField
                          label="Takedown reason"
                          value={takedownReason}
                          onChange={(e) => {
                            setTakedownError(null);
                            setTakedownReason(e.target.value);
                          }}
                          error={takedownError}
                          maxLength={500}
                          required
                        />
                        <div className="flex flex-wrap gap-2">
                          <Button
                            variant="danger"
                            size="sm"
                            disabled={busyKey === `takedown:${report.resourceId}`}
                            onClick={() => {
                              if (!report.resourceId) return;
                              void handleConfirmTakedown(
                                report.resourceId,
                                resource?.title ?? "Study Resource",
                                "reports"
                              );
                            }}
                          >
                            {busyKey === `takedown:${report.resourceId}`
                              ? "Taking down..."
                              : "Confirm takedown"}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setTakedownTargetId(null);
                              setTakedownReason("");
                              setTakedownError(null);
                            }}
                          >
                            Cancel
                          </Button>
                        </div>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )
        ) : activeTab === "alumni" ? (
          alumniRequests.length === 0 ? (
            <EmptyQueueState
              icon={UserCheck}
              title="No pending Alumni Requests"
              description="Graduates waiting for Alumnus write access appear here for approval or rejection."
            />
          ) : (
            <ul className="divide-y divide-border">
              {alumniRequests.map((req) => {
                const displayName = req.name ?? req.user?.name ?? "Applicant";
                const displayEmail = req.email ?? req.user?.email ?? "—";
                const isRejectOpen = rejectTargetId === req.id;
                const isBusy =
                  busyKey === `alumni-approve:${req.id}` ||
                  busyKey === `alumni-reject:${req.id}`;

                return (
                  <li key={req.id} className="space-y-4 p-5 sm:p-6">
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-ink">{displayName}</span>
                          <CodePill>Class of {req.graduationYear}</CodePill>
                          {req.department?.name ? (
                            <Tag>{req.department.name}</Tag>
                          ) : null}
                        </div>

                        <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-secondary">
                          <div className="inline-flex gap-1">
                            <dt className="text-ink-muted">Email:</dt>
                            <dd className="text-ink">{displayEmail}</dd>
                          </div>
                          <div className="inline-flex gap-1">
                            <dt className="text-ink-muted">Submitted:</dt>
                            <dd>{formatDate(req.createdAt)}</dd>
                          </div>
                        </dl>

                        {req.note ? (
                          <p className="rounded-lg border border-border bg-subtle/60 px-3 py-2 text-sm leading-relaxed text-ink-secondary">
                            {req.note}
                          </p>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <Button
                          size="sm"
                          disabled={isBusy}
                          onClick={() => void handleApproveAlumni(req)}
                        >
                          {busyKey === `alumni-approve:${req.id}`
                            ? "Approving..."
                            : "Approve"}
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => {
                            if (isRejectOpen) {
                              setRejectTargetId(null);
                              setRejectNote("");
                            } else {
                              setRejectTargetId(req.id);
                              setRejectNote("");
                            }
                          }}
                        >
                          Reject
                        </Button>
                      </div>
                    </div>

                    {isRejectOpen ? (
                      <div className="rounded-lg border border-border-strong bg-subtle/60 p-4 space-y-3">
                        <TextAreaField
                          label="Rejection note"
                          optional
                          rows={2}
                          value={rejectNote}
                          onChange={(e) => setRejectNote(e.target.value)}
                          placeholder="Optional explanation included in the decision email"
                          maxLength={1000}
                        />
                        <div className="flex flex-wrap gap-2">
                          <Button
                            variant="danger"
                            size="sm"
                            disabled={busyKey === `alumni-reject:${req.id}`}
                            onClick={() => void handleRejectAlumni(req)}
                          >
                            {busyKey === `alumni-reject:${req.id}`
                              ? "Rejecting..."
                              : "Confirm reject"}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setRejectTargetId(null);
                              setRejectNote("");
                            }}
                          >
                            Cancel
                          </Button>
                        </div>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )
        ) : takenDownItems.length === 0 ? (
          <EmptyQueueState
            icon={ShieldOff}
            title="No taken-down Study Resources"
            description="Study Resources removed from public archive views appear here for Admin restoration."
          />
        ) : (
          <ul className="divide-y divide-border">
            {takenDownItems.map((item) => (
              <li
                key={item.id}
                className="flex flex-col gap-4 p-5 sm:p-6 lg:flex-row lg:items-start lg:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {item.course?.code ? (
                      <CodePill>{item.course.code}</CodePill>
                    ) : null}
                    <VerificationBadge status="taken_down" />
                    <Tag>{RESOURCE_TYPE_LABELS[item.resourceType] ?? item.resourceType}</Tag>
                  </div>

                  <Link
                    to={`/resources/${item.id}`}
                    className="block font-medium text-ink transition-colors hover:text-accent hover:underline"
                  >
                    {item.title}
                  </Link>

                  {item.takedownReason ? (
                    <p className="rounded-lg border border-danger-border bg-danger-soft/35 px-3 py-2 text-sm text-ink">
                      <span className="font-medium text-danger">Reason:</span>{" "}
                      {item.takedownReason}
                    </p>
                  ) : null}

                  <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-secondary">
                    {item.takenDownBy?.name ? (
                      <div className="inline-flex gap-1">
                        <dt className="text-ink-muted">Removed by:</dt>
                        <dd>{item.takenDownBy.name}</dd>
                      </div>
                    ) : null}
                    {item.takenDownAt ? (
                      <div className="inline-flex gap-1">
                        <dt className="text-ink-muted">Removed on:</dt>
                        <dd>{formatDate(item.takenDownAt)}</dd>
                      </div>
                    ) : null}
                  </dl>
                </div>

                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busyKey === `restore:${item.id}`}
                  onClick={() => void handleRestoreResource(item)}
                  className="shrink-0"
                >
                  {busyKey === `restore:${item.id}`
                    ? "Restoring..."
                    : "Restore"}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};

function EmptyQueueState({
  icon: Icon,
  title,
  description,
}: {
  icon: typeof AlertCircle;
  title: string;
  description: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
      <Icon
        className="h-6 w-6 text-ink-muted"
        strokeWidth={1.5}
        aria-hidden="true"
      />
      <p className="text-sm font-medium text-ink">{title}</p>
      <p className="max-w-md text-xs leading-relaxed text-ink-secondary">
        {description}
      </p>
    </div>
  );
}

export default ModerationPage;
