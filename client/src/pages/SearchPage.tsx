import {
  AlertTriangle,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { apiClient } from "../api/client";
import { HighlightText } from "../components/HighlightText";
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
  VerificationBadge,
} from "../components/ui";
import type {
  ApiEnvelope,
  Course,
  Department,
  PageSearchResponse,
  PageSearchResultItem,
  PaginationMeta,
  TagItem,
} from "../types/api";
import {
  buildResourceSearchParams,
  EXAM_TYPE_OPTIONS,
  formatExamType,
  formatResourceType,
  formatSemester,
  RESOURCE_TYPE_OPTIONS,
  sanitizePublicVerificationStatus,
  SEMESTER_OPTIONS,
  SORT_OPTIONS,
  VERIFICATION_FILTER_OPTIONS,
} from "../utils/archive";

type DepartmentOption = Department & { slug?: string };

interface ActiveChip {
  key: string;
  label: string;
}

const FILTER_KEYS = [
  "search",
  "department",
  "course",
  "type",
  "academicYear",
  "semester",
  "examType",
  "teacherName",
  "tag",
  "verificationStatus",
] as const;

const SearchPage = () => {
  const [searchParams, setSearchParams] = useSearchParams();

  // Canonical values read from URL search params
  const isFilesMode = searchParams.get("mode") === "files";
  const urlSearch = searchParams.get("search") ?? "";
  const urlFileQuery = isFilesMode
    ? (searchParams.get("search") ?? searchParams.get("q") ?? "")
    : urlSearch;
  const urlDepartment = searchParams.get("department") ?? "";
  const urlCourse = searchParams.get("course") ?? "";
  const urlType = searchParams.get("type") ?? "";
  const urlAcademicYear = searchParams.get("academicYear") ?? "";
  const urlSemester = searchParams.get("semester") ?? "";
  const urlExamType = searchParams.get("examType") ?? "";
  const urlTeacherName = searchParams.get("teacherName") ?? "";
  const urlTag = searchParams.get("tag") ?? "";
  const urlVerificationStatus = sanitizePublicVerificationStatus(
    searchParams.get("verificationStatus")
  );
  const urlSort = searchParams.get("sort") || "newest";
  const parsedPage = Number(searchParams.get("page") ?? "1");
  const urlPage =
    Number.isInteger(parsedPage) && parsedPage >= 1 ? parsedPage : 1;

  // Draft values for text inputs so typing feels instant and supports debounce + Enter
  const [searchDraft, setSearchDraft] = useState(
    isFilesMode ? urlFileQuery : urlSearch
  );
  const [yearDraft, setYearDraft] = useState(urlAcademicYear);
  const [teacherDraft, setTeacherDraft] = useState(urlTeacherName);

  // Sync drafts when URL changes externally (chip remove, clear all, back/forward)
  useEffect(() => {
    setSearchDraft(isFilesMode ? urlFileQuery : urlSearch);
  }, [isFilesMode, urlFileQuery, urlSearch]);

  useEffect(() => {
    setYearDraft(urlAcademicYear);
  }, [urlAcademicYear]);

  useEffect(() => {
    setTeacherDraft(urlTeacherName);
  }, [urlTeacherName]);

  // Dropdown options loaded once
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [tags, setTags] = useState<TagItem[]>([]);

  // Results state
  const [resources, setResources] = useState<StudyResourceLike[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: urlPage,
    limit: 10,
    total: 0,
    totalPages: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [fileResults, setFileResults] = useState<PageSearchResultItem[]>([]);
  const [fileTotal, setFileTotal] = useState(0);
  const [fileLoading, setFileLoading] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const updateParams = useCallback(
    (
      updates: Record<string, string | null | undefined>,
      options: { resetPage?: boolean; replace?: boolean } = {}
    ) => {
      const { resetPage = true, replace = false } = options;
      const next = new URLSearchParams(searchParams);

      for (const [key, value] of Object.entries(updates)) {
        const trimmed = typeof value === "string" ? value.trim() : "";
        if (trimmed) {
          next.set(key, trimmed);
        } else {
          next.delete(key);
        }
      }

      if (resetPage) {
        next.delete("page");
      }

      if (next.toString() !== searchParams.toString()) {
        setSearchParams(next, { replace });
      }
    },
    [searchParams, setSearchParams]
  );

  // Debounce text input changes into URL search params so live typing updates results
  useEffect(() => {
    if (
      yearDraft.trim() === urlAcademicYear.trim() &&
      teacherDraft.trim() === urlTeacherName.trim()
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      updateParams(
        {
          academicYear: yearDraft,
          teacherName: teacherDraft,
        },
        { resetPage: true, replace: true }
      );
    }, 250);

    return () => window.clearTimeout(timer);
  }, [yearDraft, teacherDraft, urlAcademicYear, urlTeacherName, updateParams]);

  // Load filter dropdown options once
  useEffect(() => {
    let cancelled = false;

    async function loadOptions(): Promise<void> {
      const [deptResult, courseResult, tagResult] = await Promise.allSettled([
        apiClient<ApiEnvelope<DepartmentOption[]>>("/departments", {
          suppressSlowBanner: true,
        }),
        apiClient<ApiEnvelope<Course[]>>("/courses", {
          suppressSlowBanner: true,
        }),
        apiClient<ApiEnvelope<TagItem[]>>("/tags", {
          suppressSlowBanner: true,
        }),
      ]);

      if (cancelled) return;

      if (deptResult.status === "fulfilled" && Array.isArray(deptResult.value?.data)) {
        setDepartments(deptResult.value.data);
      }
      if (
        courseResult.status === "fulfilled" &&
        Array.isArray(courseResult.value?.data)
      ) {
        setCourses(courseResult.value.data);
      }
      if (tagResult.status === "fulfilled" && Array.isArray(tagResult.value?.data)) {
        setTags(tagResult.value.data);
      }
    }

    void loadOptions();

    return () => {
      cancelled = true;
    };
  }, []);

  // Fetch matching Study Resources whenever URL params change
  useEffect(() => {
    if (isFilesMode) return;

    let cancelled = false;

    async function loadResources(): Promise<void> {
      try {
        setLoading(true);
        setError(null);

        const apiParams = buildResourceSearchParams({
          search: urlSearch,
          department: urlDepartment,
          course: urlCourse,
          type: urlType,
          academicYear: urlAcademicYear,
          semester: urlSemester,
          examType: urlExamType,
          teacherName: urlTeacherName,
          tag: urlTag,
          verificationStatus: urlVerificationStatus,
          sort: urlSort,
          page: urlPage,
        });

        const res = await apiClient<ApiEnvelope<StudyResourceLike[]>>(
          `/resources?${apiParams.toString()}`
        );

        if (!cancelled) {
          const items = Array.isArray(res?.data) ? res.data : [];
          setResources(items);
          setPagination({
            page: res?.pagination?.page ?? urlPage,
            limit: res?.pagination?.limit ?? 10,
            total: res?.pagination?.total ?? items.length,
            totalPages:
              res?.pagination?.totalPages ?? (items.length > 0 ? 1 : 0),
          });
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Could not load Study Resources"
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadResources();

    return () => {
      cancelled = true;
    };
  }, [
    isFilesMode,
    urlSearch,
    urlDepartment,
    urlCourse,
    urlType,
    urlAcademicYear,
    urlSemester,
    urlExamType,
    urlTeacherName,
    urlTag,
    urlVerificationStatus,
    urlSort,
    urlPage,
    reloadNonce,
  ]);

  // Fetch matching pages inside indexed Study Resources when in "Inside files" mode
  const trimmedFileQuery = urlFileQuery.trim();
  const activeFileResults = trimmedFileQuery ? fileResults : [];
  const activeFileTotal = trimmedFileQuery ? fileTotal : 0;
  const activeFileError = trimmedFileQuery ? fileError : null;
  const activeFileLoading = trimmedFileQuery ? fileLoading : false;

  useEffect(() => {
    if (!isFilesMode || !trimmedFileQuery) return;

    let cancelled = false;

    async function loadFileMatches(): Promise<void> {
      try {
        setFileLoading(true);
        setFileError(null);

        const params = new URLSearchParams({ q: trimmedFileQuery });
        if (urlCourse.trim()) params.set("course", urlCourse.trim());
        if (urlDepartment.trim()) params.set("department", urlDepartment.trim());

        const res = await apiClient<
          ApiEnvelope<PageSearchResponse> | PageSearchResponse
        >(`/search?${params.toString()}`);

        const payload =
          "data" in res && res.data ? res.data : (res as PageSearchResponse);
        const items = Array.isArray(payload?.items) ? payload.items : [];

        if (!cancelled) {
          setFileResults(items);
          setFileTotal(
            typeof payload?.total === "number" ? payload.total : items.length
          );
        }
      } catch (err) {
        if (!cancelled) {
          setFileError(
            err instanceof Error
              ? err.message
              : "Could not search inside Study Resource files"
          );
          setFileResults([]);
          setFileTotal(0);
        }
      } finally {
        if (!cancelled) setFileLoading(false);
      }
    }

    void loadFileMatches();

    return () => {
      cancelled = true;
    };
  }, [isFilesMode, trimmedFileQuery, urlCourse, urlDepartment, reloadNonce]);

  function handleModeChange(nextMode: "resources" | "files") {
    const next = new URLSearchParams(searchParams);
    next.delete("page");
    next.delete("q");

    const trimmedDraft = searchDraft.trim();
    if (trimmedDraft) {
      next.set("search", trimmedDraft);
    }

    if (nextMode === "files") {
      next.set("mode", "files");
    } else {
      next.delete("mode");
    }

    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next);
    }
  }

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    updateParams({
      search: searchDraft,
      q: "",
      academicYear: yearDraft,
      teacherName: teacherDraft,
    });
  }

  function handleFilterFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    updateParams({
      search: searchDraft,
      q: "",
      academicYear: yearDraft,
      teacherName: teacherDraft,
    });
    setMobileFiltersOpen(false);
  }

  function handleRemoveFilter(key: string) {
    if (key === "search") {
      setSearchDraft("");
      updateParams({ search: "", q: "" });
      return;
    }
    if (key === "academicYear") setYearDraft("");
    if (key === "teacherName") setTeacherDraft("");
    updateParams({ [key]: "" });
  }

  function handleClearAllFilters() {
    setSearchDraft("");
    setYearDraft("");
    setTeacherDraft("");
    const next = new URLSearchParams();
    if (isFilesMode) {
      next.set("mode", "files");
    } else if (urlSort && urlSort !== "newest") {
      next.set("sort", urlSort);
    }
    setSearchParams(next);
  }

  function handlePageChange(nextPage: number) {
    if (nextPage < 1) return;
    if (pagination.totalPages > 0 && nextPage > pagination.totalPages) return;
    updateParams(
      { page: nextPage === 1 ? "" : String(nextPage) },
      { resetPage: false }
    );
  }

  const activeChips: ActiveChip[] = [];
  if (isFilesMode ? urlFileQuery.trim() : urlSearch) {
    activeChips.push({
      key: "search",
      label: `Search: ${isFilesMode ? urlFileQuery.trim() : urlSearch}`,
    });
  }
  if (urlDepartment) {
    const match = departments.find(
      (d) => (d.slug && d.slug === urlDepartment) || d.id === urlDepartment
    );
    activeChips.push({
      key: "department",
      label: `Department: ${match?.name ?? urlDepartment}`,
    });
  }
  if (urlCourse) {
    const match = courses.find(
      (c) => c.id === urlCourse || c.code.toLowerCase() === urlCourse.toLowerCase()
    );
    activeChips.push({
      key: "course",
      label: `Course: ${match ? match.code : urlCourse}`,
    });
  }
  if (urlType) {
    activeChips.push({
      key: "type",
      label: `Type: ${formatResourceType(urlType)}`,
    });
  }
  if (urlAcademicYear) {
    activeChips.push({
      key: "academicYear",
      label: `Year: ${urlAcademicYear}`,
    });
  }
  if (urlSemester) {
    activeChips.push({
      key: "semester",
      label: formatSemester(urlSemester),
    });
  }
  if (urlExamType) {
    activeChips.push({
      key: "examType",
      label: `Exam: ${formatExamType(urlExamType)}`,
    });
  }
  if (urlTeacherName) {
    activeChips.push({
      key: "teacherName",
      label: `Teacher: ${urlTeacherName}`,
    });
  }
  if (urlTag) {
    activeChips.push({ key: "tag", label: `Tag: ${urlTag}` });
  }
  if (urlVerificationStatus) {
    activeChips.push({
      key: "verificationStatus",
      label:
        urlVerificationStatus === "verified" ? "Verified" : "Unverified",
    });
  }

  const hasActiveFilters = isFilesMode
    ? Boolean(urlFileQuery.trim() || urlDepartment.trim() || urlCourse.trim())
    : FILTER_KEYS.some((key) =>
        key === "verificationStatus"
          ? Boolean(urlVerificationStatus)
          : Boolean(searchParams.get(key)?.trim())
      );

  const tagOptionNames = tags.map((tag) => tag.name);
  if (urlTag && !tagOptionNames.includes(urlTag)) {
    tagOptionNames.unshift(urlTag);
  }

  const totalPages = pagination.totalPages || 0;
  const currentPage = pagination.page || urlPage;

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div className="space-y-2">
          <h1 className="font-serif text-3xl font-medium tracking-tight text-ink sm:text-4xl">
            Search archive
          </h1>
          <p className="max-w-2xl text-base leading-relaxed text-ink-secondary">
            {isFilesMode
              ? "Search inside extracted text of indexed Study Resources by keyword or phrase."
              : "Filter Study Resources by Department, Course, academic year, semester, exam type, teacher, or Verification Status."}
          </p>
        </div>

        <div
          role="group"
          aria-label="Search mode"
          className="inline-flex w-fit rounded-lg border border-border bg-subtle p-1"
        >
          <button
            type="button"
            aria-pressed={!isFilesMode}
            onClick={() => handleModeChange("resources")}
            className={[
              "inline-flex min-h-11 items-center rounded-md px-3.5 text-sm font-medium transition-colors cursor-pointer sm:min-h-9",
              !isFilesMode
                ? "border border-border-strong bg-surface text-ink"
                : "border border-transparent text-ink-secondary hover:text-ink",
            ].join(" ")}
          >
            Resources
          </button>
          <button
            type="button"
            aria-pressed={isFilesMode}
            onClick={() => handleModeChange("files")}
            className={[
              "inline-flex min-h-11 items-center rounded-md px-3.5 text-sm font-medium transition-colors cursor-pointer sm:min-h-9",
              isFilesMode
                ? "border border-border-strong bg-surface text-ink"
                : "border border-transparent text-ink-secondary hover:text-ink",
            ].join(" ")}
          >
            Inside files
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <form
          onSubmit={handleSearchSubmit}
          role="search"
          aria-label="Search Study Resources"
          className="flex flex-1 gap-2"
        >
          <div className="relative flex-1">
            <label htmlFor="search-query-input" className="sr-only">
              Search query
            </label>
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
              strokeWidth={1.6}
              aria-hidden="true"
            />
            <input
              id="search-query-input"
              type="search"
              value={searchDraft}
              onChange={(event) => setSearchDraft(event.target.value)}
              placeholder={
                isFilesMode
                  ? "Search inside PDF and scan text (e.g. Dijkstra, eigenvector)"
                  : "Search titles, course codes, descriptions, or teachers"
              }
              className={[
                controlBaseClasses,
                controlStateClasses(false),
                "pl-10",
              ].join(" ")}
            />
          </div>
          <Button type="submit" variant="primary">
            Search
          </Button>
        </form>

        <div className="flex items-center gap-2 sm:shrink-0">
          <button
            type="button"
            aria-expanded={mobileFiltersOpen}
            aria-controls="search-filters-panel"
            onClick={() => setMobileFiltersOpen((open) => !open)}
            className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg border border-border-strong bg-surface px-3.5 py-2 text-sm font-medium text-ink transition-colors hover:bg-subtle lg:hidden cursor-pointer"
          >
            <SlidersHorizontal
              className="h-4 w-4 shrink-0 text-ink-secondary"
              strokeWidth={1.6}
              aria-hidden="true"
            />
            <span>Filters</span>
            {activeChips.length > 0 ? (
              <span className="rounded-md bg-accent-soft px-1.5 py-0.5 font-mono text-xs font-medium text-accent tabular-nums">
                {activeChips.length}
              </span>
            ) : null}
          </button>

          {!isFilesMode ? (
            <div className="flex items-center gap-2">
              <label
                htmlFor="search-sort-select"
                className="sr-only sm:not-sr-only sm:text-sm sm:text-ink-secondary"
              >
                Sort
              </label>
              <select
                id="search-sort-select"
                aria-label="Sort results"
                value={urlSort}
                onChange={(event) => updateParams({ sort: event.target.value })}
                className={[
                  controlBaseClasses,
                  controlStateClasses(false),
                  "h-11 w-auto min-w-36 appearance-none cursor-pointer py-2 pr-10 text-sm",
                ].join(" ")}
              >
                {SORT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </div>
      </div>

      <div className="lg:grid lg:grid-cols-[260px_minmax(0,1fr)] lg:items-start lg:gap-8">
        <aside
          id="search-filters-panel"
          aria-label="Search filters"
          className={[
            "mb-6 rounded-xl border border-border bg-surface p-4 lg:mb-0 lg:block",
            mobileFiltersOpen ? "block" : "hidden",
          ].join(" ")}
        >
          <form onSubmit={handleFilterFormSubmit} className="space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-2.5">
              <h2 className="font-sans text-sm font-semibold text-ink">
                Filters
              </h2>
              {hasActiveFilters ? (
                <button
                  type="button"
                  onClick={handleClearAllFilters}
                  className="text-xs font-medium text-accent transition-colors hover:text-accent-hover cursor-pointer"
                >
                  Clear all
                </button>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="filter-department"
                className="block text-xs font-medium text-ink-secondary"
              >
                Department
              </label>
              <select
                id="filter-department"
                value={urlDepartment}
                onChange={(event) =>
                  updateParams({ department: event.target.value })
                }
                className={[
                  controlBaseClasses,
                  controlStateClasses(false),
                  "cursor-pointer text-sm",
                ].join(" ")}
              >
                <option value="">All departments</option>
                {departments.map((department) => {
                  const value = department.slug?.trim() || department.id;
                  return (
                    <option key={department.id} value={value}>
                      {department.name}
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="filter-course"
                className="block text-xs font-medium text-ink-secondary"
              >
                Course
              </label>
              <select
                id="filter-course"
                value={urlCourse}
                onChange={(event) =>
                  updateParams({ course: event.target.value })
                }
                className={[
                  controlBaseClasses,
                  controlStateClasses(false),
                  "cursor-pointer text-sm",
                ].join(" ")}
              >
                <option value="">All courses</option>
                {courses.map((course) => (
                  <option key={course.id} value={course.id}>
                    {course.code} — {course.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="filter-type"
                className="block text-xs font-medium text-ink-secondary"
              >
                Resource type
              </label>
              <select
                id="filter-type"
                value={urlType}
                onChange={(event) => updateParams({ type: event.target.value })}
                className={[
                  controlBaseClasses,
                  controlStateClasses(false),
                  "cursor-pointer text-sm",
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

            <div className="space-y-1.5">
              <label
                htmlFor="filter-academic-year"
                className="block text-xs font-medium text-ink-secondary"
              >
                Academic year
              </label>
              <input
                id="filter-academic-year"
                type="text"
                value={yearDraft}
                onChange={(event) => setYearDraft(event.target.value)}
                placeholder="e.g. 2024/25"
                className={[
                  controlBaseClasses,
                  controlStateClasses(false),
                  "font-mono text-sm tabular-nums",
                ].join(" ")}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="filter-semester"
                className="block text-xs font-medium text-ink-secondary"
              >
                Semester
              </label>
              <select
                id="filter-semester"
                value={urlSemester}
                onChange={(event) =>
                  updateParams({ semester: event.target.value })
                }
                className={[
                  controlBaseClasses,
                  controlStateClasses(false),
                  "cursor-pointer text-sm",
                ].join(" ")}
              >
                <option value="">All semesters</option>
                {SEMESTER_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="filter-exam-type"
                className="block text-xs font-medium text-ink-secondary"
              >
                Exam type
              </label>
              <select
                id="filter-exam-type"
                value={urlExamType}
                onChange={(event) =>
                  updateParams({ examType: event.target.value })
                }
                className={[
                  controlBaseClasses,
                  controlStateClasses(false),
                  "cursor-pointer text-sm",
                ].join(" ")}
              >
                <option value="">All exam types</option>
                {EXAM_TYPE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="filter-teacher-name"
                className="block text-xs font-medium text-ink-secondary"
              >
                Teacher name
              </label>
              <input
                id="filter-teacher-name"
                type="text"
                value={teacherDraft}
                onChange={(event) => setTeacherDraft(event.target.value)}
                placeholder="Filter by instructor"
                className={[
                  controlBaseClasses,
                  controlStateClasses(false),
                  "text-sm",
                ].join(" ")}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="filter-tag"
                className="block text-xs font-medium text-ink-secondary"
              >
                Tag
              </label>
              <select
                id="filter-tag"
                value={urlTag}
                onChange={(event) => updateParams({ tag: event.target.value })}
                className={[
                  controlBaseClasses,
                  controlStateClasses(false),
                  "cursor-pointer text-sm",
                ].join(" ")}
              >
                <option value="">All tags</option>
                {tagOptionNames.map((tagName) => (
                  <option key={tagName} value={tagName}>
                    {tagName}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="filter-verification-status"
                className="block text-xs font-medium text-ink-secondary"
              >
                Verification Status
              </label>
              <select
                id="filter-verification-status"
                value={urlVerificationStatus}
                onChange={(event) =>
                  updateParams({ verificationStatus: event.target.value })
                }
                className={[
                  controlBaseClasses,
                  controlStateClasses(false),
                  "cursor-pointer text-sm",
                ].join(" ")}
              >
                <option value="">Any status</option>
                {VERIFICATION_FILTER_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <Button type="submit" variant="secondary" fullWidth size="sm">
              Apply filters
            </Button>
          </form>
        </aside>

        <section aria-label="Search results" className="min-w-0 space-y-4">
          {activeChips.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              {activeChips.map((chip) => (
                <span
                  key={chip.key}
                  className="inline-flex min-h-8 items-center gap-1 rounded-md border border-accent-border bg-accent-soft pl-2.5 pr-1 text-xs font-medium text-accent"
                >
                  <span>{chip.label}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveFilter(chip.key)}
                    aria-label={`Remove filter ${chip.label}`}
                    className="inline-flex h-7 w-7 items-center justify-center rounded text-accent transition-colors hover:bg-accent/10 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                  </button>
                </span>
              ))}
              <button
                type="button"
                onClick={handleClearAllFilters}
                className="min-h-8 px-2 text-xs font-medium text-ink-secondary underline decoration-border-strong underline-offset-2 transition-colors hover:text-ink cursor-pointer"
              >
                Clear all filters
              </button>
            </div>
          ) : null}

          {isFilesMode ? (
            <>
              <div className="flex items-baseline justify-between gap-3">
                <p className="text-sm text-ink-secondary">
                  {!trimmedFileQuery ? (
                    "Search inside indexed Study Resources"
                  ) : activeFileLoading ? (
                    "Searching inside files..."
                  ) : (
                    <>
                      <span className="font-mono font-medium text-ink tabular-nums">
                        {activeFileTotal}
                      </span>{" "}
                      matching {activeFileTotal === 1 ? "page" : "pages"}
                    </>
                  )}
                </p>
              </div>

              {!trimmedFileQuery ? (
                <div className="rounded-xl border border-border bg-surface px-6 py-12 text-center">
                  <Search
                    className="mx-auto h-6 w-6 text-ink-muted"
                    strokeWidth={1.6}
                    aria-hidden="true"
                  />
                  <h2 className="mt-3 font-serif text-xl font-medium text-ink">
                    Search inside Study Resource files
                  </h2>
                  <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-ink-secondary">
                    Enter a keyword or phrase above to find exact matching pages
                    inside indexed PDFs and scans. You can narrow results by
                    Department or Course.
                  </p>
                </div>
              ) : activeFileLoading ? (
                <div
                  role="status"
                  aria-live="polite"
                  aria-label="Loading page search results"
                  className="space-y-3 rounded-xl border border-border bg-surface p-4"
                >
                  {[0, 1, 2].map((row) => (
                    <div key={row} className="space-y-2 py-2">
                      <div className="flex gap-2">
                        <Skeleton className="h-5 w-1/2" />
                        <Skeleton className="h-5 w-14" />
                      </div>
                      <Skeleton className="h-4 w-full" />
                      <Skeleton className="h-4 w-3/4" />
                    </div>
                  ))}
                </div>
              ) : activeFileError ? (
                <Banner
                  tone="error"
                  title="Could not search inside files"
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
                  <p>{activeFileError}</p>
                </Banner>
              ) : activeFileResults.length === 0 ? (
                <div className="rounded-xl border border-border bg-surface px-6 py-12 text-center">
                  <Search
                    className="mx-auto h-6 w-6 text-ink-muted"
                    strokeWidth={1.6}
                    aria-hidden="true"
                  />
                  <h2 className="mt-3 font-serif text-xl font-medium text-ink">
                    No matching pages
                  </h2>
                  <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-ink-secondary">
                    No indexed Study Resource pages matched{" "}
                    <span className="font-medium text-ink">
                      “{trimmedFileQuery}”
                    </span>
                    . Try a different phrase or clear Department and Course
                    filters.
                  </p>
                  {hasActiveFilters ? (
                    <div className="mt-5">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={handleClearAllFilters}
                      >
                        Clear all filters
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : (
                <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
                  {activeFileResults.map((item) => {
                    const targetHref = `/resources/${item.resourceId}?page=${item.pageNo}`;
                    const metaParts = [
                      item.courseTitle || null,
                      formatResourceType(item.resourceType),
                      item.academicYear || null,
                      item.semester ? formatSemester(item.semester) : null,
                      item.examType ? formatExamType(item.examType) : null,
                    ].filter(Boolean);

                    return (
                      <li
                        key={`${item.resourceId}-${item.pageNo}`}
                        className="p-4 transition-colors hover:bg-subtle/40 sm:p-5"
                      >
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                          <div className="min-w-0 flex-1 space-y-2">
                            <div className="flex flex-wrap items-center gap-2">
                              {item.courseCode ? (
                                <CodePill>{item.courseCode}</CodePill>
                              ) : null}
                              <Link
                                to={targetHref}
                                className="font-medium text-ink transition-colors hover:text-accent hover:underline"
                              >
                                {item.title}
                              </Link>
                              <CodePill>p. {item.pageNo}</CodePill>
                              <VerificationBadge
                                status={item.verificationStatus}
                              />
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
              )}
            </>
          ) : (
            <>
              <div className="flex items-baseline justify-between gap-3">
                <p className="text-sm text-ink-secondary">
                  {loading ? (
                    "Searching archive..."
                  ) : (
                    <>
                      <span className="font-mono font-medium text-ink tabular-nums">
                        {pagination.total}
                      </span>{" "}
                      {pagination.total === 1 ? "Study Resource" : "Study Resources"}
                    </>
                  )}
                </p>
              </div>

              {loading ? (
                <div
                  role="status"
                  aria-live="polite"
                  aria-label="Loading search results"
                  className="space-y-2 rounded-xl border border-border bg-surface p-4"
                >
                  {[0, 1, 2, 3].map((row) => (
                    <div key={row} className="space-y-2 py-2">
                      <Skeleton className="h-5 w-2/3" />
                      <Skeleton className="h-4 w-1/2" />
                    </div>
                  ))}
                </div>
              ) : error ? (
                <Banner
                  tone="error"
                  title="Could not load search results"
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
              ) : resources.length === 0 ? (
                <div className="rounded-xl border border-border bg-surface px-6 py-12 text-center">
                  <Search
                    className="mx-auto h-6 w-6 text-ink-muted"
                    strokeWidth={1.6}
                    aria-hidden="true"
                  />
                  <h2 className="mt-3 font-serif text-xl font-medium text-ink">
                    No matching Study Resources
                  </h2>
                  <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-ink-secondary">
                    {hasActiveFilters
                      ? "Adjust or clear your filters to browse more of the archive."
                      : "No Study Resources have been uploaded yet."}
                  </p>
                  {hasActiveFilters ? (
                    <div className="mt-5">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={handleClearAllFilters}
                      >
                        Clear all filters
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : (
                <>
                  <div className="overflow-hidden rounded-xl border border-border bg-surface">
                    <div className="divide-y divide-border">
                      {resources.map((resource) => (
                        <ResourceRow
                          key={resource.id}
                          resource={resource}
                          showCourse={true}
                        />
                      ))}
                    </div>
                  </div>

                  {totalPages > 1 ? (
                    <nav
                      aria-label="Pagination"
                      className="flex flex-col items-center justify-between gap-3 border-t border-border pt-4 sm:flex-row"
                    >
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={currentPage <= 1}
                        onClick={() => handlePageChange(currentPage - 1)}
                      >
                        <ChevronLeft
                          className="h-4 w-4 shrink-0"
                          strokeWidth={1.6}
                          aria-hidden="true"
                        />
                        <span>Previous</span>
                      </Button>

                      <span className="font-mono text-xs text-ink-secondary tabular-nums">
                        Page {currentPage} of {totalPages}
                      </span>

                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={currentPage >= totalPages}
                        onClick={() => handlePageChange(currentPage + 1)}
                      >
                        <span>Next</span>
                        <ChevronRight
                          className="h-4 w-4 shrink-0"
                          strokeWidth={1.6}
                          aria-hidden="true"
                        />
                      </Button>
                    </nav>
                  ) : null}
                </>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
};

export default SearchPage;
