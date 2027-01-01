import {
  BookOpen,
  Building2,
  ChevronDown,
  ChevronRight,
  Pin,
  PinOff,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Upload,
  UserRound,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Link, NavLink, useLocation, useSearchParams } from "react-router-dom";
import { apiClient } from "../api/client";
import { useAuth } from "../context/AuthContext";
import type { ApiEnvelope, Course, Department } from "../types/api";
import { usePinnedCourses } from "../utils/pinnedCourses";
import { ArchAvatar } from "./ArchAvatar";

type DepartmentItem = Department & { slug?: string };

export interface SidebarProps {
  collapsed: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  mobileTriggerRef?: RefObject<HTMLButtonElement | null>;
}

function getDepartmentKey(department: DepartmentItem): string {
  return department.slug?.trim() || department.id;
}

function quickNavClass(isActive: boolean): string {
  return [
    "flex min-h-11 items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm font-medium transition-colors duration-150 lg:min-h-9",
    isActive
      ? "bg-accent-soft text-accent"
      : "text-ink-secondary hover:bg-subtle hover:text-ink",
  ].join(" ");
}

export function Sidebar({
  collapsed,
  mobileOpen,
  onCloseMobile,
  mobileTriggerRef,
}: SidebarProps) {
  const { user, loading: authLoading, isVerified, isModerator, isAdmin, logout } =
    useAuth();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { pinnedIds, isPinned, togglePin } = usePinnedCourses();

  const [departments, setDepartments] = useState<DepartmentItem[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const [departmentsOpen, setDepartmentsOpen] = useState(true);
  const [coursesOpen, setCoursesOpen] = useState(true);

  const mobileCloseBtnRef = useRef<HTMLButtonElement | null>(null);
  const wasMobileOpenRef = useRef(false);
  const lastLocationKeyRef = useRef(`${location.pathname}${location.search}`);

  // Quietly load Departments & Courses once for the sidebar rail.
  // Deferred by one microtask so page-level primary fetches run first.
  useEffect(() => {
    let cancelled = false;

    async function loadCatalog(): Promise<void> {
      try {
        const [deptRes, courseRes] = await Promise.allSettled([
          apiClient<ApiEnvelope<DepartmentItem[]> | { data?: DepartmentItem[] }>(
            "/departments",
            { suppressSlowBanner: true }
          ),
          apiClient<ApiEnvelope<Course[]> | { data?: Course[] }>("/courses", {
            suppressSlowBanner: true,
          }),
        ]);

        if (cancelled) return;

        if (
          deptRes.status === "fulfilled" &&
          Array.isArray(deptRes.value?.data)
        ) {
          setDepartments(deptRes.value.data);
        }
        if (
          courseRes.status === "fulfilled" &&
          Array.isArray(courseRes.value?.data)
        ) {
          setCourses(courseRes.value.data);
        }
      } catch {
        // Keep the shell usable even if optional sidebar metadata fails.
      } finally {
        if (!cancelled) {
          setCatalogLoaded(true);
        }
      }
    }

    queueMicrotask(() => {
      if (!cancelled) {
        void loadCatalog();
      }
    });

    return () => {
      cancelled = true;
    };
  }, []);

  // Close mobile drawer when route changes
  useEffect(() => {
    const nextKey = `${location.pathname}${location.search}`;
    if (lastLocationKeyRef.current !== nextKey) {
      lastLocationKeyRef.current = nextKey;
      if (mobileOpen) {
        onCloseMobile();
      }
    }
  }, [location.pathname, location.search, mobileOpen, onCloseMobile]);

  // Escape dismissal, scroll lock, and focus management for the mobile drawer
  useEffect(() => {
    if (mobileOpen) {
      wasMobileOpenRef.current = true;
      mobileCloseBtnRef.current?.focus();

      const previousOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";

      function handleKeyDown(event: KeyboardEvent): void {
        if (event.key === "Escape") {
          event.preventDefault();
          onCloseMobile();
        }
      }

      document.addEventListener("keydown", handleKeyDown);
      return () => {
        document.body.style.overflow = previousOverflow;
        document.removeEventListener("keydown", handleKeyDown);
      };
    }

    if (wasMobileOpenRef.current) {
      wasMobileOpenRef.current = false;
      mobileTriggerRef?.current?.focus();
    }
  }, [mobileOpen, onCloseMobile, mobileTriggerRef]);

  const activeDepartment = searchParams.get("department")?.trim() ?? "";

  const courseById = useMemo(() => {
    const map = new Map<string, Course>();
    for (const course of courses) {
      map.set(course.id, course);
    }
    return map;
  }, [courses]);

  const pinnedEntries = useMemo(
    () =>
      pinnedIds.map((id) => ({
        id,
        course: courseById.get(id) ?? null,
      })),
    [pinnedIds, courseById]
  );

  const uploadTarget = isVerified
    ? "/upload"
    : user
      ? "/verify-email"
      : "/login";

  function renderSidebarContent(isMobile: boolean) {
    return (
      <div className="quiet-scroll flex h-full flex-col gap-5 overflow-y-auto px-3 py-4">
        <nav aria-label={isMobile ? "Mobile archive navigation" : "Archive navigation"} className="space-y-0.5">
          <NavLink
            to="/courses"
            end
            onClick={isMobile ? onCloseMobile : undefined}
            className={({ isActive }) =>
              quickNavClass(isActive && !activeDepartment)
            }
          >
            <BookOpen className="h-4 w-4 shrink-0" strokeWidth={1.6} aria-hidden="true" />
            <span>Archive</span>
          </NavLink>

          <NavLink
            to="/search"
            onClick={isMobile ? onCloseMobile : undefined}
            className={({ isActive }) => quickNavClass(isActive)}
          >
            <Search className="h-4 w-4 shrink-0" strokeWidth={1.6} aria-hidden="true" />
            <span>Search</span>
          </NavLink>

          <Link
            to={uploadTarget}
            onClick={isMobile ? onCloseMobile : undefined}
            className={quickNavClass(location.pathname === "/upload")}
            aria-current={location.pathname === "/upload" ? "page" : undefined}
          >
            <Upload className="h-4 w-4 shrink-0" strokeWidth={1.6} aria-hidden="true" />
            <span>Upload</span>
          </Link>

          {user ? (
            <NavLink
              to={`/profile/${user.id}`}
              onClick={isMobile ? onCloseMobile : undefined}
              className={({ isActive }) => quickNavClass(isActive)}
            >
              <UserRound className="h-4 w-4 shrink-0" strokeWidth={1.6} aria-hidden="true" />
              <span>My profile</span>
            </NavLink>
          ) : null}

          {isModerator ? (
            <NavLink
              to="/moderation"
              onClick={isMobile ? onCloseMobile : undefined}
              className={({ isActive }) => quickNavClass(isActive)}
            >
              <ShieldCheck className="h-4 w-4 shrink-0" strokeWidth={1.6} aria-hidden="true" />
              <span>Moderation</span>
            </NavLink>
          ) : null}

          {isAdmin ? (
            <NavLink
              to="/admin"
              onClick={isMobile ? onCloseMobile : undefined}
              className={({ isActive }) => quickNavClass(isActive)}
            >
              <SlidersHorizontal className="h-4 w-4 shrink-0" strokeWidth={1.6} aria-hidden="true" />
              <span>Admin</span>
            </NavLink>
          ) : null}
        </nav>

        {pinnedEntries.length > 0 ? (
          <section aria-label="Pinned courses" className="space-y-1.5 border-t border-border pt-4">
            <h2 className="px-2.5 font-sans text-xs font-semibold text-ink-muted">
              Pinned courses
            </h2>
            <ul className="space-y-0.5">
              {pinnedEntries.map(({ id, course }) => {
                const isActiveCourse = location.pathname === `/courses/${id}`;
                const displayLabel = course ? course.code : id;

                return (
                  <li key={id} className="flex items-center gap-1">
                    <Link
                      to={`/courses/${id}`}
                      onClick={isMobile ? onCloseMobile : undefined}
                      className={[
                        "flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm transition-colors duration-150 lg:min-h-8",
                        isActiveCourse
                          ? "bg-accent-soft font-medium text-accent"
                          : "text-ink-secondary hover:bg-subtle hover:text-ink",
                      ].join(" ")}
                    >
                      <span className="shrink-0 font-mono text-xs font-medium text-ink tabular-nums">
                        {course ? course.code : id}
                      </span>
                      {course ? (
                        <span className="truncate text-xs">{course.title}</span>
                      ) : null}
                    </Link>
                    <button
                      type="button"
                      onClick={() => togglePin(id)}
                      aria-label={`Unpin ${displayLabel}`}
                      className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-accent transition-colors hover:bg-subtle hover:text-ink lg:h-7 lg:w-7"
                    >
                      <PinOff className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}

        <section aria-label="Departments" className="space-y-1.5 border-t border-border pt-4">
          <button
            type="button"
            onClick={() => setDepartmentsOpen((open) => !open)}
            aria-expanded={departmentsOpen}
            className="flex w-full cursor-pointer items-center justify-between rounded-md px-2.5 py-1 text-left font-sans text-xs font-semibold text-ink-muted transition-colors hover:bg-subtle hover:text-ink"
          >
            <span>Departments</span>
            {departmentsOpen ? (
              <ChevronDown className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
            )}
          </button>
          {departmentsOpen ? (
            departments.length > 0 ? (
              <ul className="space-y-0.5">
                {departments.map((department) => {
                  const key = getDepartmentKey(department);
                  const isActive =
                    location.pathname === "/courses" &&
                    (activeDepartment === key ||
                      activeDepartment === department.id);

                  return (
                    <li key={department.id}>
                      <Link
                        to={`/courses?department=${encodeURIComponent(key)}`}
                        onClick={isMobile ? onCloseMobile : undefined}
                        className={[
                          "flex min-h-11 items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm transition-colors duration-150 lg:min-h-8",
                          isActive
                            ? "bg-accent-soft font-medium text-accent"
                            : "text-ink-secondary hover:bg-subtle hover:text-ink",
                        ].join(" ")}
                      >
                        <Building2
                          className="h-3.5 w-3.5 shrink-0 text-ink-muted"
                          strokeWidth={1.6}
                          aria-hidden="true"
                        />
                        <span className="truncate">{department.name}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : catalogLoaded ? (
              <p className="px-2.5 text-xs text-ink-muted">
                No departments yet
              </p>
            ) : null
          ) : null}
        </section>

        <section aria-label="Courses" className="space-y-1.5 border-t border-border pt-4">
          <button
            type="button"
            onClick={() => setCoursesOpen((open) => !open)}
            aria-expanded={coursesOpen}
            className="flex w-full cursor-pointer items-center justify-between rounded-md px-2.5 py-1 text-left font-sans text-xs font-semibold text-ink-muted transition-colors hover:bg-subtle hover:text-ink"
          >
            <span>Courses</span>
            {coursesOpen ? (
              <ChevronDown className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
            )}
          </button>
          {coursesOpen ? (
            courses.length > 0 ? (
              <ul className="space-y-0.5">
                {courses.map((course) => {
                  const isActiveCourse =
                    location.pathname === `/courses/${course.id}`;
                  const pinned = isPinned(course.id);

                  return (
                    <li key={course.id} className="group flex items-center gap-1">
                      <Link
                        to={`/courses/${course.id}`}
                        onClick={isMobile ? onCloseMobile : undefined}
                        aria-current={isActiveCourse ? "page" : undefined}
                        className={[
                          "flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 py-1.5 transition-colors duration-150 lg:min-h-8",
                          isActiveCourse
                            ? "bg-accent-soft text-accent"
                            : "text-ink-secondary hover:bg-subtle hover:text-ink",
                        ].join(" ")}
                      >
                        <span
                          className={[
                            "shrink-0 font-mono text-xs font-medium tabular-nums",
                            isActiveCourse ? "text-accent" : "text-ink",
                          ].join(" ")}
                        >
                          {course.code}
                        </span>
                        <span className="truncate text-xs">{course.title}</span>
                      </Link>
                      <button
                        type="button"
                        onClick={() => togglePin(course.id)}
                        aria-pressed={pinned}
                        aria-label={
                          pinned
                            ? `Unpin ${course.code}`
                            : `Pin ${course.code}`
                        }
                        className={[
                          "inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors lg:h-7 lg:w-7",
                          pinned
                            ? "text-accent hover:bg-subtle"
                            : "text-ink-muted opacity-100 hover:bg-subtle hover:text-ink lg:opacity-0 lg:group-hover:opacity-100 lg:focus-visible:opacity-100",
                        ].join(" ")}
                      >
                        <Pin
                          className={[
                            "h-3.5 w-3.5",
                            pinned ? "fill-accent/20" : "",
                          ].join(" ")}
                          strokeWidth={1.6}
                          aria-hidden="true"
                        />
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : catalogLoaded ? (
              <p className="px-2.5 text-xs text-ink-muted">No courses yet</p>
            ) : null
          ) : null}
        </section>

        {isMobile ? (
          <div className="mt-auto border-t border-border pt-4 md:hidden">
            {authLoading ? null : user ? (
              <div className="space-y-2">
                <Link
                  to={`/profile/${user.id}`}
                  onClick={onCloseMobile}
                  className="flex min-h-11 items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium text-ink transition-colors hover:bg-subtle"
                >
                  <ArchAvatar config={user.avatarConfig} size="sm" />
                  <span className="truncate">{user.name ?? user.email}</span>
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    onCloseMobile();
                    logout();
                  }}
                  className="flex min-h-11 w-full cursor-pointer items-center justify-center rounded-lg border border-border-strong bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors hover:bg-subtle"
                >
                  Log out
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <Link
                  to="/login"
                  onClick={onCloseMobile}
                  className="flex min-h-11 items-center justify-center rounded-lg border border-border-strong bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors hover:bg-subtle"
                >
                  Log in
                </Link>
                <Link
                  to="/signup"
                  onClick={onCloseMobile}
                  className="flex min-h-11 items-center justify-center rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-accent-hover"
                >
                  Sign up
                </Link>
              </div>
            )}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <>
      <aside
        id="desktop-sidebar"
        aria-label="Course archive sidebar"
        hidden={collapsed}
        className={
          collapsed
            ? "hidden"
            : "hidden w-[248px] shrink-0 border-r border-border bg-surface/70 lg:block"
        }
      >
        <div className="quiet-scroll sticky top-14 max-h-[calc(100vh-3.5rem)] overflow-y-auto">
          {renderSidebarContent(false)}
        </div>
      </aside>

      {mobileOpen ? (
        <div
          id="mobile-sidebar-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation drawer"
          className="fixed inset-0 z-40 flex lg:hidden"
        >
          <button
            type="button"
            aria-label="Close navigation drawer"
            tabIndex={-1}
            onClick={onCloseMobile}
            className="fixed inset-0 cursor-default bg-ink/30 backdrop-blur-[1px]"
          />

          <div className="relative z-10 flex h-full w-[min(18rem,82vw)] flex-col border-r border-border bg-surface [box-shadow:var(--shadow-hairline)]">
            <div className="flex h-14 shrink-0 items-center justify-between border-b border-border px-4">
              <span className="font-serif text-base font-semibold text-ink">
                Browse archive
              </span>
              <button
                ref={mobileCloseBtnRef}
                type="button"
                onClick={onCloseMobile}
                aria-label="Close navigation"
                className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg text-ink-secondary transition-colors hover:bg-subtle hover:text-ink"
              >
                <X className="h-5 w-5" strokeWidth={1.6} aria-hidden="true" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {renderSidebarContent(true)}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

export default Sidebar;
