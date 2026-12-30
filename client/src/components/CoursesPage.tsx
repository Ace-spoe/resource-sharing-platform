import { ArrowRight, BookOpen } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiClient } from "../api/client";
import type { ApiEnvelope, Course } from "../types/api";
import { Banner, CodePill, Skeleton } from "./ui";

function formatDepartmentNames(course: Course): string {
  if (course.departments && course.departments.length > 0) {
    return course.departments.map((dept) => dept.name).join(", ");
  }
  return course.department ?? "";
}

function getResourceCount(course: Course): number | undefined {
  if (typeof course.resourceCount === "number") return course.resourceCount;
  if (typeof course._count?.resources === "number") return course._count.resources;
  return undefined;
}

const CoursesPage = () => {
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [courses, setCourses] = useState<Course[]>([]);

  useEffect(() => {
    let cancelled = false;

    async function getCourses(): Promise<void> {
      try {
        setLoading(true);
        setError(null);

        const res = await apiClient<ApiEnvelope<Course[]> | { data?: Course[] }>(
          "/courses"
        );

        if (!cancelled) {
          setCourses(res.data ?? []);
        }
      } catch (err) {
        if (!cancelled) {
          const message =
            err instanceof Error ? err.message : "Could not load courses";
          setError(message || "Could not load courses");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void getCourses();

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="space-y-8">
      <section className="max-w-2xl space-y-3">
        <h1 className="font-serif text-3xl font-medium tracking-tight text-ink sm:text-4xl">
          Course archive
        </h1>
        <p className="text-base leading-relaxed text-ink-secondary">
          Browse university past exams, lecture notes, and slides organized by{" "}
          Department and Course. Every Study Resource displays its Verification
          Status so you know what has been checked.
        </p>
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
              className="rounded-xl border border-border bg-surface p-5 space-y-3"
            >
              <Skeleton className="h-5 w-20" />
              <Skeleton className="h-5 w-3/4" />
              <Skeleton className="h-4 w-1/2" />
            </div>
          ))}
        </div>
      ) : error ? (
        <Banner tone="error" title="Could not load courses">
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
            No courses in the archive yet
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-ink-secondary">
            An Admin will add Departments and Courses shortly. Check back once
            the initial catalog is published.
          </p>
        </div>
      ) : (
        <section aria-label="Courses">
          <ul className="grid gap-3 sm:grid-cols-2">
            {courses.map((course) => {
              const departmentLabel = formatDepartmentNames(course);
              const resourceCount = getResourceCount(course);

              return (
                <li key={course.id}>
                  <Link
                    to={`/courses/${course.id}`}
                    className="group flex h-full flex-col justify-between gap-4 rounded-xl border border-border bg-surface p-5 transition-colors duration-150 hover:border-accent-border hover:bg-surface"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-3">
                        <CodePill>{course.code}</CodePill>
                        {typeof resourceCount === "number" ? (
                          <span className="font-mono text-xs text-ink-muted tabular-nums">
                            {resourceCount}{" "}
                            {resourceCount === 1 ? "resource" : "resources"}
                          </span>
                        ) : null}
                      </div>

                      <h2 className="font-serif text-lg font-medium leading-snug text-ink transition-colors group-hover:text-accent">
                        {course.title}
                      </h2>
                    </div>

                    <div className="flex items-center justify-between gap-3 border-t border-border/70 pt-3 text-xs text-ink-muted">
                      <span className="truncate">
                        {departmentLabel || "General catalog"}
                      </span>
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
