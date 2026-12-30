import { ArrowRight, BookOpen, Search } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { apiClient } from "../api/client";
import type { ApiEnvelope, Course, Department } from "../types/api";
import {
  Banner,
  Button,
  CodePill,
  controlBaseClasses,
  controlStateClasses,
  Skeleton,
  Tag,
} from "./ui";

type DepartmentOption = Department & { slug?: string };

function getDepartmentLabels(course: Course): string[] {
  if (course.departments && course.departments.length > 0) {
    return course.departments.map((dept) => dept.name);
  }
  if (course.department && course.department.trim()) {
    return [course.department.trim()];
  }
  return [];
}

function getResourceCount(course: Course): number | undefined {
  if (typeof course.resourceCount === "number") return course.resourceCount;
  if (typeof course._count?.resources === "number") return course._count.resources;
  return undefined;
}

function getDepartmentKey(department: DepartmentOption): string {
  return department.slug?.trim() || department.id;
}

const CoursesPage = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedDepartment = searchParams.get("department")?.trim() ?? "";

  const [quickQuery, setQuickQuery] = useState("");
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const loadCourses = useCallback(
    async (departmentFilter: string, isCancelled: () => boolean) => {
      try {
        setLoading(true);
        setError(null);

        const query = departmentFilter
          ? `?department=${encodeURIComponent(departmentFilter)}`
          : "";
        const res = await apiClient<ApiEnvelope<Course[]> | { data?: Course[] }>(
          `/courses${query}`
        );

        if (!isCancelled()) {
          setCourses(Array.isArray(res?.data) ? res.data : []);
        }
      } catch (err) {
        if (!isCancelled()) {
          const message =
            err instanceof Error ? err.message : "Could not load courses";
          setError(message || "Could not load courses");
        }
      } finally {
        if (!isCancelled()) setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    let cancelled = false;
    void loadCourses(selectedDepartment, () => cancelled);
    return () => {
      cancelled = true;
    };
  }, [loadCourses, selectedDepartment, reloadNonce]);

  useEffect(() => {
    let cancelled = false;

    async function loadDepartments(): Promise<void> {
      try {
        const res = await apiClient<
          ApiEnvelope<DepartmentOption[]> | { data?: DepartmentOption[] }
        >("/departments", { suppressSlowBanner: true });
        if (!cancelled && Array.isArray(res?.data)) {
          setDepartments(res.data);
        }
      } catch {
        // Keep the course archive usable even if department metadata fails to load.
        if (!cancelled) {
          setDepartments([]);
        }
      }
    }

    void loadDepartments();

    return () => {
      cancelled = true;
    };
  }, []);

  function handleSelectDepartment(deptKey: string) {
    const next = new URLSearchParams(searchParams);
    if (deptKey) {
      next.set("department", deptKey);
    } else {
      next.delete("department");
    }
    setSearchParams(next);
  }

  function handleQuickSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = quickQuery.trim();
    if (!trimmed) {
      navigate("/search");
      return;
    }
    navigate(`/search?search=${encodeURIComponent(trimmed)}`);
  }

  const activeDepartmentLabel = (() => {
    if (!selectedDepartment) return "";
    const match = departments.find(
      (dept) =>
        getDepartmentKey(dept) === selectedDepartment ||
        dept.id === selectedDepartment
    );
    return match?.name ?? selectedDepartment;
  })();

  return (
    <div className="space-y-8">
      <section className="space-y-5">
        <div className="max-w-2xl space-y-2.5">
          <h1 className="font-serif text-3xl font-medium tracking-tight text-ink sm:text-4xl">
            Course archive
          </h1>
          <p className="text-base leading-relaxed text-ink-secondary">
            Find past exams, lecture notes, and slides organized by Department
            and Course.
          </p>
        </div>

        <form
          onSubmit={handleQuickSearchSubmit}
          role="search"
          aria-label="Quick search archive"
          className="flex max-w-2xl flex-col gap-2.5 sm:flex-row sm:items-center"
        >
          <div className="relative flex-1">
            <label htmlFor="archive-quick-search" className="sr-only">
              Search Study Resources
            </label>
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
              strokeWidth={1.6}
              aria-hidden="true"
            />
            <input
              id="archive-quick-search"
              type="search"
              value={quickQuery}
              onChange={(event) => setQuickQuery(event.target.value)}
              placeholder="Search exams, notes, course codes, or teachers"
              className={[
                controlBaseClasses,
                controlStateClasses(false),
                "pl-10",
              ].join(" ")}
            />
          </div>
          <Button type="submit" variant="primary" className="sm:shrink-0">
            Search archive
          </Button>
        </form>

        {departments.length > 0 ? (
          <nav
            aria-label="Filter courses by department"
            className="flex flex-wrap items-center gap-2"
          >
            <button
              type="button"
              aria-pressed={!selectedDepartment}
              onClick={() => handleSelectDepartment("")}
              className={[
                "inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors duration-150 sm:min-h-9 cursor-pointer",
                !selectedDepartment
                  ? "border-accent bg-accent text-white"
                  : "border-border bg-surface text-ink-secondary hover:border-border-strong hover:text-ink",
              ].join(" ")}
            >
              <span>All departments</span>
            </button>

            {departments.map((department) => {
              const key = getDepartmentKey(department);
              const isActive =
                selectedDepartment === key ||
                selectedDepartment === department.id;
              const count =
                typeof department.courseCount === "number"
                  ? department.courseCount
                  : department._count?.courses;

              return (
                <button
                  key={department.id}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => handleSelectDepartment(key)}
                  className={[
                    "inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors duration-150 sm:min-h-9 cursor-pointer",
                    isActive
                      ? "border-accent bg-accent text-white"
                      : "border-border bg-surface text-ink-secondary hover:border-border-strong hover:text-ink",
                  ].join(" ")}
                >
                  <span>{department.name}</span>
                  {typeof count === "number" ? (
                    <span
                      className={[
                        "font-mono text-xs tabular-nums",
                        isActive ? "text-white/85" : "text-ink-muted",
                      ].join(" ")}
                    >
                      {count}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>
        ) : null}
      </section>

      {loading ? (
        <div
          role="status"
          aria-live="polite"
          aria-label="Loading courses"
          className="grid gap-3 sm:grid-cols-2"
        >
          {[0, 1, 2, 3].map((item) => (
            <div
              key={item}
              className="space-y-3 rounded-xl border border-border bg-surface p-5"
            >
              <div className="flex items-center justify-between gap-3">
                <Skeleton className="h-5 w-20" />
                <Skeleton className="h-4 w-24" />
              </div>
              <Skeleton className="h-5 w-3/4" />
              <Skeleton className="h-4 w-1/2" />
            </div>
          ))}
        </div>
      ) : error ? (
        <Banner
          tone="error"
          title="Could not load courses"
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
      ) : courses.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface px-6 py-12 text-center">
          <BookOpen
            className="mx-auto h-6 w-6 text-ink-muted"
            strokeWidth={1.6}
            aria-hidden="true"
          />
          <h2 className="mt-3 font-serif text-xl font-medium text-ink">
            {selectedDepartment
              ? `No courses in ${activeDepartmentLabel}`
              : "No courses in the archive yet"}
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-ink-secondary">
            {selectedDepartment
              ? "Try another Department or return to the full course catalog."
              : "An Admin will add Departments and Courses shortly. Check back once the initial catalog is published."}
          </p>
          {selectedDepartment ? (
            <div className="mt-5">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => handleSelectDepartment("")}
              >
                Show all departments
              </Button>
            </div>
          ) : null}
        </div>
      ) : (
        <section aria-label="Courses" className="space-y-3">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="font-sans text-sm font-medium text-ink-secondary">
              {selectedDepartment ? activeDepartmentLabel : "All courses"}
            </h2>
            <span className="font-mono text-xs text-ink-muted tabular-nums">
              {courses.length} {courses.length === 1 ? "course" : "courses"}
            </span>
          </div>

          <ul className="grid gap-3 sm:grid-cols-2">
            {courses.map((course) => {
              const departmentLabels = getDepartmentLabels(course);
              const resourceCount = getResourceCount(course);

              return (
                <li key={course.id}>
                  <Link
                    to={`/courses/${course.id}`}
                    className="group flex h-full flex-col justify-between gap-4 rounded-xl border border-border bg-surface p-5 transition-colors duration-150 hover:border-accent-border"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-3">
                        <CodePill>{course.code}</CodePill>
                        {typeof resourceCount === "number" ? (
                          <span className="font-mono text-xs text-ink-muted tabular-nums">
                            {resourceCount}{" "}
                            {resourceCount === 1
                              ? "Study Resource"
                              : "Study Resources"}
                          </span>
                        ) : null}
                      </div>

                      <h3 className="font-serif text-lg font-medium leading-snug text-ink transition-colors group-hover:text-accent">
                        {course.title}
                      </h3>
                    </div>

                    <div className="flex items-center justify-between gap-3 border-t border-border/70 pt-3">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        {departmentLabels.length > 0 ? (
                          departmentLabels.map((label) => (
                            <Tag key={label}>{label}</Tag>
                          ))
                        ) : (
                          <span className="text-xs text-ink-muted">
                            General catalog
                          </span>
                        )}
                      </div>
                      <ArrowRight
                        className="h-4 w-4 shrink-0 text-ink-muted transition-colors group-hover:text-accent"
                        strokeWidth={1.6}
                        aria-hidden="true"
                      />
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
};

export default CoursesPage;
