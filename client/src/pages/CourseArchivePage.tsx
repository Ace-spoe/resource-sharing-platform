import {
  ArrowLeft,
  BookOpen,
  ChevronRight,
  FilePlus2,
  FolderOpen,
  Search,
  Upload,
} from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { apiClient, ApiError } from "../api/client";
import { AskCoursePanel } from "../components/AskCoursePanel";
import { CourseContextRail } from "../components/CourseContextRail";
import { CourseFileSearchPanel } from "../components/CourseFileSearchPanel";
import { CourseInsightsPanel } from "../components/CourseInsightsPanel";
import { CoursePostsPanel } from "../components/CoursePostsPanel";
import { CourseTabs, type CourseTabId } from "../components/CourseTabs";
import ResourceRow, {
  type StudyResourceLike,
} from "../components/ResourceRow";
import {
  Banner,
  Button,
  CodePill,
  controlBaseClasses,
  controlStateClasses,
  Skeleton,
  Tag,
} from "../components/ui";
import type {
  ApiEnvelope,
  Course,
  MissingExamSlot,
} from "../types/api";
import {
  ARCHIVE_EXAM_TYPE_ORDER,
  buildUploadLink,
  formatAcademicYear,
  formatExamType,
  formatSemester,
  RESOURCE_TYPE_OPTIONS,
} from "../utils/archive";

interface ArchiveApiExamGroup {
  examType: string;
  resources: StudyResourceLike[];
}

interface ArchiveApiSemesterGroup {
  semester: string;
  examGroups: ArchiveApiExamGroup[];
  resources?: StudyResourceLike[];
}

interface ArchiveApiYearGroup {
  academicYear: string;
  semesters: ArchiveApiSemesterGroup[];
  totalResources?: number;
}

interface ArchiveApiData {
  course: Course;
  years: ArchiveApiYearGroup[];
  missingExams: MissingExamSlot[];
  totalResources?: number;
  otherResources?: StudyResourceLike[];
}

type SemesterSlotEntry =
  | { kind: "group"; examType: string; resources: StudyResourceLike[] }
  | { kind: "missing"; slot: MissingExamSlot };

function getDepartmentLabels(course: Course): string[] {
  if (course.departments && course.departments.length > 0) {
    return course.departments.map((dept) => dept.name);
  }
  if (course.department && course.department.trim()) {
    return [course.department.trim()];
  }
  return [];
}

function getExamOrderRank(examType: string): number {
  const index = ARCHIVE_EXAM_TYPE_ORDER.indexOf(examType);
  return index === -1 ? ARCHIVE_EXAM_TYPE_ORDER.length : index;
}

function getTotalArchiveCount(data: ArchiveApiData): number {
  if (typeof data.totalResources === "number") return data.totalResources;
  const yearCount = data.years.reduce((sum, year) => {
    if (typeof year.totalResources === "number") return sum + year.totalResources;
    return (
      sum +
      year.semesters.reduce(
        (semSum, sem) =>
          semSum +
          sem.examGroups.reduce(
            (groupSum, group) => groupSum + group.resources.length,
            0
          ),
        0
      )
    );
  }, 0);
  return yearCount + (data.otherResources?.length ?? 0);
}

function buildSemesterSlots(
  examGroups: ArchiveApiExamGroup[],
  missingForSemester: MissingExamSlot[]
): SemesterSlotEntry[] {
  const entries: SemesterSlotEntry[] = examGroups
    .filter((group) => group.resources.length > 0)
    .map((group) => ({
      kind: "group",
      examType: group.examType,
      resources: group.resources,
    }));

  for (const slot of missingForSemester) {
    const alreadyExists = entries.some(
      (entry) => entry.kind === "group" && entry.examType === slot.examType
    );
    if (!alreadyExists) {
      entries.push({ kind: "missing", slot });
    }
  }

  return entries.sort((a, b) => {
    const typeA = a.kind === "group" ? a.examType : a.slot.examType;
    const typeB = b.kind === "group" ? b.examType : b.slot.examType;
    return getExamOrderRank(typeA) - getExamOrderRank(typeB);
  });
}

function getYearResourceCount(yearGroup: ArchiveApiYearGroup): number {
  if (typeof yearGroup.totalResources === "number") {
    return yearGroup.totalResources;
  }
  return yearGroup.semesters.reduce(
    (sum, sem) =>
      sum +
      sem.examGroups.reduce(
        (groupSum, group) => groupSum + group.resources.length,
        0
      ),
    0
  );
}

const VALID_COURSE_TABS = new Set<CourseTabId>([
  "archive",
  "posts",
  "files",
  "insights",
  "ask",
]);

type ResourceSortMode = "top" | "new" | "discussed";

function sortResources(
  items: StudyResourceLike[],
  mode: ResourceSortMode
): StudyResourceLike[] {
  const copy = [...items];
  copy.sort((a, b) => {
    if (mode === "discussed") {
      const ca = typeof a.commentCount === "number" ? a.commentCount : 0;
      const cb = typeof b.commentCount === "number" ? b.commentCount : 0;
      if (cb !== ca) return cb - ca;
    } else if (mode === "top") {
      const ra = Number(a.avgRating ?? a.averageRating ?? 0);
      const rb = Number(b.avgRating ?? b.averageRating ?? 0);
      if (rb !== ra) return rb - ra;
      const na = a.ratingCount ?? 0;
      const nb = b.ratingCount ?? 0;
      if (nb !== na) return nb - na;
    }
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
  return copy;
}

function parseCourseTab(raw: string | null): CourseTabId {
  if (raw && VALID_COURSE_TABS.has(raw as CourseTabId)) {
    return raw as CourseTabId;
  }
  return "archive";
}

const CourseArchivePage = () => {
  const { id = "" } = useParams<{ id: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = parseCourseTab(searchParams.get("tab"));
  const [sortMode, setSortMode] = useState<ResourceSortMode>("new");

  const handleTabChange = useCallback(
    (nextTab: CourseTabId) => {
      const next = new URLSearchParams(searchParams);
      if (nextTab === "archive") {
        next.delete("tab");
      } else {
        next.set("tab", nextTab);
      }
      if (nextTab !== "posts") {
        next.delete("compose");
        next.delete("year");
        next.delete("semester");
        next.delete("examType");
      }
      setSearchParams(next);
    },
    [searchParams, setSearchParams]
  );

  const handleRequestMissingExam = useCallback(
    (slot?: MissingExamSlot) => {
      const next = new URLSearchParams(searchParams);
      next.set("tab", "posts");
      next.set("compose", "resource_request");
      if (slot) {
        next.set("year", slot.academicYear);
        next.set("semester", slot.semester);
        next.set("examType", slot.examType);
      } else {
        next.delete("year");
        next.delete("semester");
        next.delete("examType");
      }
      setSearchParams(next);
    },
    [searchParams, setSearchParams]
  );

  const [archive, setArchive] = useState<ArchiveApiData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; status?: number } | null>(
    null
  );

  // Applied filter state sent to GET /api/courses/:id/archive
  const [appliedType, setAppliedType] = useState("");
  const [appliedTeacher, setAppliedTeacher] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");

  // Controlled form inputs
  const [teacherDraft, setTeacherDraft] = useState("");
  const [searchDraft, setSearchDraft] = useState("");
  const [reloadNonce, setReloadNonce] = useState(0);

  const hasActiveFilters = Boolean(
    appliedType || appliedTeacher || appliedSearch
  );

  const loadArchive = useCallback(async (isCancelled: () => boolean) => {
    if (!id) {
      setError({ message: "Course not found.", status: 404 });
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setError(null);

      const params = new URLSearchParams();
      if (appliedType) params.set("type", appliedType);
      if (appliedTeacher) params.set("teacherName", appliedTeacher);
      if (appliedSearch) params.set("search", appliedSearch);
      const query = params.toString();

      const res = await apiClient<ApiEnvelope<ArchiveApiData>>(
        `/courses/${encodeURIComponent(id)}/archive${query ? `?${query}` : ""}`
      );

      if (!isCancelled()) {
        setArchive(res.data);
      }
    } catch (err) {
      if (!isCancelled()) {
        if (err instanceof ApiError) {
          setError({ message: err.message, status: err.status });
        } else {
          setError({
            message:
              err instanceof Error
                ? err.message
                : "Could not load course archive",
          });
        }
      }
    } finally {
      if (!isCancelled()) setLoading(false);
    }
  }, [id, appliedType, appliedTeacher, appliedSearch]);

  useEffect(() => {
    let cancelled = false;
    void loadArchive(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [loadArchive, reloadNonce]);

  function handleFilterSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAppliedSearch(searchDraft.trim());
    setAppliedTeacher(teacherDraft.trim());
  }

  function handleClearFilters() {
    setAppliedType("");
    setAppliedTeacher("");
    setAppliedSearch("");
    setTeacherDraft("");
    setSearchDraft("");
  }

  if (loading && !archive) {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-label="Loading course archive"
        className="space-y-6"
      >
        <Skeleton className="h-4 w-40" />
        <div className="space-y-3 rounded-xl border border-border bg-surface p-6">
          <Skeleton className="h-5 w-24" />
          <Skeleton className="h-8 w-2/3" />
          <Skeleton className="h-4 w-1/3" />
        </div>
        <div className="space-y-2">
          <Skeleton className="h-20 w-full rounded-xl" />
          <Skeleton className="h-20 w-full rounded-xl" />
        </div>
      </div>
    );
  }

  if (error && !archive) {
    return (
      <div className="space-y-5">
        <Link
          to="/courses"
          className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-ink-secondary transition-colors hover:text-accent sm:min-h-9"
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
          <span>Back to courses</span>
        </Link>

        <Banner
          tone="error"
          title={
            error.status === 404
              ? "Course not found"
              : "Could not load course archive"
          }
          action={
            error.status === 404 ? undefined : (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setReloadNonce((n) => n + 1)}
              >
                Try again
              </Button>
            )
          }
        >
          <p>
            {error.status === 404
              ? "This course may have been removed or the link may be incorrect."
              : error.message}
          </p>
        </Banner>
      </div>
    );
  }

  if (!archive) return null;

  const { course, years, missingExams = [], otherResources = [] } = archive;
  const departments = getDepartmentLabels(course);
  const totalResources = getTotalArchiveCount(archive);
  const courseUploadUrl = buildUploadLink({ courseId: course.id });

  return (
    <div className="space-y-8">
      <nav aria-label="Breadcrumb" className="text-sm text-ink-muted">
        <ol className="flex flex-wrap items-center gap-1.5">
          <li>
            <Link
              to="/courses"
              className="inline-flex min-h-11 items-center gap-1 text-ink-secondary transition-colors hover:text-accent sm:min-h-0"
            >
              <ArrowLeft
                className="h-3.5 w-3.5"
                strokeWidth={1.6}
                aria-hidden="true"
              />
              <span>Courses</span>
            </Link>
          </li>
          <li aria-hidden="true" className="flex items-center">
            <ChevronRight className="h-3.5 w-3.5 text-border-strong" strokeWidth={1.6} />
          </li>
          <li aria-current="page" className="font-mono text-xs font-medium text-ink">
            {course.code}
          </li>
        </ol>
      </nav>

      <div className="space-y-4">
        <div className="rounded-xl border border-border bg-surface p-5 sm:p-6">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 space-y-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <CodePill>{course.code}</CodePill>
                <span className="font-mono text-xs text-ink-muted tabular-nums">
                  {totalResources}{" "}
                  {totalResources === 1 ? "Study Resource" : "Study Resources"}
                </span>
              </div>

              <h1 className="font-serif text-3xl font-medium tracking-tight text-ink">
                {course.title}
              </h1>

              {course.description ? (
                <p className="max-w-2xl text-sm leading-relaxed text-ink-secondary">
                  {course.description}
                </p>
              ) : null}

              {departments.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <span className="mr-1 text-xs text-ink-muted">Departments:</span>
                  {departments.map((name) => (
                    <Tag key={name}>{name}</Tag>
                  ))}
                </div>
              ) : null}
            </div>

            <Link
              to={courseUploadUrl}
              className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg border border-transparent bg-accent px-4 py-2 text-sm font-medium text-white whitespace-nowrap transition-colors duration-150 hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <Upload className="h-4 w-4 shrink-0" strokeWidth={1.6} aria-hidden="true" />
              <span>Upload to this course</span>
            </Link>
          </div>
        </div>

        <CourseTabs activeTab={activeTab} onChange={handleTabChange} />
      </div>

      <div className="flex items-start gap-6">
        <div className="min-w-0 flex-1">
      {activeTab === "posts" ? (
        <div
          id="course-panel-posts"
          role="tabpanel"
          aria-labelledby="course-tab-posts"
        >
          <CoursePostsPanel courseId={course.id} courseCode={course.code} />
        </div>
      ) : activeTab === "files" ? (
        <div
          id="course-panel-files"
          role="tabpanel"
          aria-labelledby="course-tab-files"
        >
          <CourseFileSearchPanel courseId={course.id} courseCode={course.code} />
        </div>
      ) : activeTab === "insights" ? (
        <div
          id="course-panel-insights"
          role="tabpanel"
          aria-labelledby="course-tab-insights"
        >
          <CourseInsightsPanel courseId={course.id} courseCode={course.code} />
        </div>
      ) : activeTab === "ask" ? (
        <div
          id="course-panel-ask"
          role="tabpanel"
          aria-labelledby="course-tab-ask"
        >
          <AskCoursePanel
            courseId={course.id}
            courseCode={course.code}
            courseTitle={course.title}
            onSwitchTab={handleTabChange}
          />
        </div>
      ) : (
        <div
          id="course-panel-archive"
          role="tabpanel"
          aria-labelledby="course-tab-archive"
          className="space-y-8"
        >
          {missingExams.length > 0 ? (
        <section
          aria-label="Missing exams summary"
          className="rounded-xl border border-dashed border-border-strong bg-subtle/60 px-4 py-3.5 sm:px-5"
        >
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-ink-secondary">
              <span className="font-mono font-medium text-ink tabular-nums">
                {missingExams.length}
              </span>{" "}
              missing {missingExams.length === 1 ? "exam slot" : "exam slots"}{" "}
              identified in archived semesters.
            </p>
          </div>
          <ul className="mt-2.5 flex flex-wrap gap-2">
            {missingExams.map((slot) => {
              const slotLabel = `${slot.academicYear} ${formatSemester(slot.semester)} ${formatExamType(slot.examType)}`;
              const uploadUrl = buildUploadLink({
                courseId: course.id,
                academicYear: slot.academicYear,
                semester: slot.semester,
                examType: slot.examType,
                resourceType: "past_exam",
              });

              return (
                <li key={`${slot.academicYear}-${slot.semester}-${slot.examType}`}>
                  <Link
                    to={uploadUrl}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-dashed border-border-strong bg-surface px-2.5 py-1 text-xs font-medium text-ink-secondary transition-colors hover:border-accent hover:text-accent sm:min-h-8"
                  >
                    <FilePlus2
                      className="h-3.5 w-3.5 shrink-0"
                      strokeWidth={1.6}
                      aria-hidden="true"
                    />
                    <span className="font-mono tabular-nums">{slot.academicYear}</span>
                    <span>
                      {formatSemester(slot.semester)}{" "}
                      {formatExamType(slot.examType)}
                    </span>
                    <span className="sr-only"> — upload {slotLabel}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <section aria-label="Filter course archive" className="space-y-3">
        <form
          onSubmit={handleFilterSubmit}
          className="grid items-center gap-3 rounded-xl border border-border bg-surface p-4 sm:grid-cols-[minmax(0,1.25fr)_minmax(10rem,1fr)_minmax(0,0.9fr)_auto]"
        >
          <div className="relative">
            <label htmlFor="archive-filter-search" className="sr-only">
              Search within course
            </label>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
              strokeWidth={1.6}
              aria-hidden="true"
            />
            <input
              id="archive-filter-search"
              type="search"
              value={searchDraft}
              onChange={(event) => setSearchDraft(event.target.value)}
              placeholder="Search titles or topics"
              className={[
                controlBaseClasses,
                controlStateClasses(false),
                "pl-9 text-sm",
              ].join(" ")}
            />
          </div>

          <div>
            <label htmlFor="archive-filter-type" className="sr-only">
              Resource type
            </label>
            <select
              id="archive-filter-type"
              aria-label="Filter by resource type"
              value={appliedType}
              onChange={(event) => setAppliedType(event.target.value)}
              className={[
                controlBaseClasses,
                controlStateClasses(false),
                "h-11 appearance-none cursor-pointer whitespace-nowrap truncate pr-10 text-sm",
              ].join(" ")}
            >
              <option value="">All types</option>
              {RESOURCE_TYPE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="archive-filter-teacher" className="sr-only">
              Filter by teacher name
            </label>
            <input
              id="archive-filter-teacher"
              type="text"
              value={teacherDraft}
              onChange={(event) => setTeacherDraft(event.target.value)}
              placeholder="Teacher name"
              className={[
                controlBaseClasses,
                controlStateClasses(false),
                "text-sm",
              ].join(" ")}
            />
          </div>

          <div className="flex items-center gap-2">
            <Button type="submit" variant="secondary" className="flex-1 sm:flex-none">
              Filter
            </Button>
            {hasActiveFilters ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleClearFilters}
              >
                Clear
              </Button>
            ) : null}
          </div>
        </form>

        {error ? (
          <Banner tone="error" title="Could not refresh archive">
            <p>{error.message}</p>
          </Banner>
        ) : null}

        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-ink-muted">Sort papers</span>
          <div
            role="group"
            aria-label="Sort archive resources"
            className="inline-flex rounded-lg border border-border bg-surface p-0.5"
          >
            {(
              [
                ["top", "Top"],
                ["new", "New"],
                ["discussed", "Most discussed"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setSortMode(value)}
                className={[
                  "cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                  sortMode === value
                    ? "bg-accent-soft text-accent"
                    : "text-ink-muted hover:text-ink",
                ].join(" ")}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {loading ? (
        <div
          role="status"
          aria-live="polite"
          aria-label="Updating archive"
          className="space-y-3"
        >
          <Skeleton className="h-20 w-full rounded-xl" />
          <Skeleton className="h-20 w-full rounded-xl" />
        </div>
      ) : years.length === 0 && otherResources.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface px-6 py-12 text-center">
          <FolderOpen
            className="mx-auto h-6 w-6 text-ink-muted"
            strokeWidth={1.6}
            aria-hidden="true"
          />
          <h2 className="mt-3 font-serif text-xl font-medium text-ink">
            {hasActiveFilters
              ? "No Study Resources match these filters"
              : "No Study Resources archived yet"}
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-ink-secondary">
            {hasActiveFilters
              ? "Try broadening your search, resource type, or teacher filter."
              : "Help build this course archive by uploading a past exam, lecture notes, or slides."}
          </p>
          <div className="mt-5 flex justify-center gap-3">
            {hasActiveFilters ? (
              <Button variant="secondary" size="sm" onClick={handleClearFilters}>
                Clear filters
              </Button>
            ) : (
              <Link
                to={courseUploadUrl}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-accent-hover sm:min-h-9"
              >
                <Upload className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
                <span>Upload first resource</span>
              </Link>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-10">
          {years.map((yearGroup) => {
            const yearTotal = getYearResourceCount(yearGroup);

            return (
              <section
                key={yearGroup.academicYear}
                aria-labelledby={`year-${yearGroup.academicYear}`}
                className="space-y-5"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border pb-2.5">
                  <h2
                    id={`year-${yearGroup.academicYear}`}
                    className="font-serif text-2xl font-medium text-ink"
                  >
                    <span className="font-mono text-xl tabular-nums">
                      {formatAcademicYear(yearGroup.academicYear)}
                    </span>
                  </h2>
                  <span className="font-mono text-xs text-ink-muted tabular-nums">
                    {yearTotal} {yearTotal === 1 ? "item" : "items"}
                  </span>
                </div>

                <div className="space-y-6">
                  {yearGroup.semesters.map((semesterGroup) => {
                    const missingForSemester = missingExams.filter(
                      (slot) =>
                        slot.academicYear === yearGroup.academicYear &&
                        slot.semester === semesterGroup.semester
                    );
                    const slots = buildSemesterSlots(
                      semesterGroup.examGroups,
                      missingForSemester
                    );

                    return (
                      <div
                        key={`${yearGroup.academicYear}-${semesterGroup.semester}`}
                        className="space-y-3"
                      >
                        <h3 className="font-sans text-sm font-semibold text-ink-secondary">
                          {formatSemester(semesterGroup.semester)}
                        </h3>

                        <div className="space-y-3">
                          {slots.map((entry) => {
                            if (entry.kind === "missing") {
                              const { slot } = entry;
                              const label = formatExamType(slot.examType);
                              const uploadUrl = buildUploadLink({
                                courseId: course.id,
                                academicYear: slot.academicYear,
                                semester: slot.semester,
                                examType: slot.examType,
                                resourceType: "past_exam",
                              });

                              return (
                                <div
                                  key={`missing-${slot.academicYear}-${slot.semester}-${slot.examType}`}
                                  data-testid={`missing-slot-${slot.academicYear}-${slot.semester}-${slot.examType}`}
                                  className="flex flex-col gap-2 rounded-xl border border-dashed border-border-strong bg-canvas px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                                >
                                  <div className="flex items-center gap-2.5 text-sm text-ink-muted">
                                    <FilePlus2
                                      className="h-4 w-4 shrink-0 text-ink-muted"
                                      strokeWidth={1.6}
                                      aria-hidden="true"
                                    />
                                    <span>{label} — not archived yet</span>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
                                    <button
                                      type="button"
                                      onClick={() => handleRequestMissingExam(slot)}
                                      className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-accent-border bg-accent-soft/50 px-3 py-1.5 text-xs font-medium text-accent transition-colors hover:bg-accent-soft sm:min-h-8"
                                    >
                                      <span>Request this paper</span>
                                    </button>
                                    <Link
                                      to={uploadUrl}
                                      className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-border-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:border-accent hover:text-accent sm:min-h-8"
                                    >
                                      <Upload
                                        className="h-3.5 w-3.5 shrink-0"
                                        strokeWidth={1.6}
                                        aria-hidden="true"
                                      />
                                      <span>Upload</span>
                                    </Link>
                                  </div>
                                </div>
                              );
                            }

                            return (
                              <div
                                key={`${yearGroup.academicYear}-${semesterGroup.semester}-${entry.examType}`}
                                className="overflow-hidden rounded-xl border border-border bg-surface"
                              >
                                <div className="flex items-center justify-between border-b border-border bg-subtle/60 px-4 py-2 sm:px-5">
                                  <h4 className="text-xs font-medium text-ink-secondary">
                                    {formatExamType(entry.examType)}
                                  </h4>
                                  <span className="font-mono text-xs text-ink-muted tabular-nums">
                                    {entry.resources.length}
                                  </span>
                                </div>
                                <div className="divide-y divide-border">
                                  {sortResources(entry.resources, sortMode).map((resource) => (
                                    <ResourceRow
                                      key={resource.id}
                                      resource={resource}
                                      showCourse={false}
                                    />
                                  ))}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}

          {otherResources.length > 0 ? (
            <section
              aria-labelledby="other-materials-heading"
              className="space-y-3"
            >
              <div className="flex items-baseline justify-between gap-2 border-b border-border pb-2.5">
                <h2
                  id="other-materials-heading"
                  className="font-serif text-2xl font-medium text-ink"
                >
                  Other Study Resources
                </h2>
                <span className="font-mono text-xs text-ink-muted tabular-nums">
                  {otherResources.length}
                </span>
              </div>
              <div className="overflow-hidden rounded-xl border border-border bg-surface">
                <div className="divide-y divide-border">
                  {sortResources(otherResources, sortMode).map((resource) => (
                    <ResourceRow
                      key={resource.id}
                      resource={resource}
                      showCourse={false}
                    />
                  ))}
                </div>
              </div>
            </section>
          ) : null}

          <div className="flex items-center gap-2 border-t border-border pt-5 text-xs text-ink-muted">
            <BookOpen className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
            <span>
              Unverified items are published immediately on upload and reviewed
              by a Moderator when flagged or during archive checks.
            </span>
          </div>
        </div>
      )}
        </div>
      )}
        </div>

        <CourseContextRail
          courseId={course.id}
          courseCode={course.code}
          totalResources={totalResources}
          missingExamsCount={missingExams.length}
          onRequestExam={() => handleRequestMissingExam()}
        />
      </div>
    </div>
  );
};

export default CourseArchivePage;
