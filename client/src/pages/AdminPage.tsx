import {
  BookOpen,
  CheckCircle2,
  Clock3,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { Link } from "react-router-dom";
import { apiClient } from "../api/client";
import {
  Banner,
  Button,
  CodePill,
  SelectField,
  Skeleton,
  Spinner,
  Tag,
  TextAreaField,
  TextField,
} from "../components/ui";
import { useAuth } from "../context/AuthContext";
import type {
  ApiEnvelope,
  Course,
  Department,
  ModeratorScope,
  PaginationMeta,
  User,
} from "../types/api";

type AdminTab = "catalog" | "moderators" | "users";
type VerifiedFilter = "all" | "unverified" | "verified";

interface RawDepartmentJoin {
  department: Department;
}

interface AdminCourse extends Omit<Course, "departments"> {
  departments?: Array<Department | RawDepartmentJoin>;
}

interface AdminModeratorScope extends ModeratorScope {
  user?: Pick<User, "id" | "name" | "email" | "role"> | null;
}

function extractList<T>(payload: ApiEnvelope<T[]> | T[] | null | undefined): T[] {
  if (!payload) return [];
  if (Array.isArray(payload)) return payload;
  return Array.isArray(payload.data) ? payload.data : [];
}

function extractItem<T>(payload: ApiEnvelope<T> | T | null | undefined): T | null {
  if (!payload) return null;
  if (typeof payload === "object" && "data" in payload) {
    return (payload as ApiEnvelope<T>).data ?? null;
  }
  return payload as T;
}

function extractCourseDepartments(course: AdminCourse): Department[] {
  if (!course.departments) return [];
  return course.departments
    .map((entry) => ("department" in entry ? entry.department : entry))
    .filter((dept): dept is Department => Boolean(dept?.id && dept?.name));
}

function formatRole(role: string): string {
  if (role === "admin") return "Admin";
  if (role === "moderator") return "Moderator";
  return "Student";
}

const TABS: Array<{ id: AdminTab; label: string; icon: typeof BookOpen }> = [
  { id: "catalog", label: "Departments & courses", icon: BookOpen },
  { id: "moderators", label: "Moderators", icon: ShieldCheck },
  { id: "users", label: "Users & manual verify", icon: Users },
];

const AdminPage = () => {
  const { user, loading: authLoading, isAdmin, isModerator } = useAuth();
  const [activeTab, setActiveTab] = useState<AdminTab>("catalog");
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const [notice, setNotice] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  // Catalog tab state
  const [departments, setDepartments] = useState<Department[]>([]);
  const [courses, setCourses] = useState<AdminCourse[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const [deptName, setDeptName] = useState("");
  const [deptDescription, setDeptDescription] = useState("");
  const [creatingDept, setCreatingDept] = useState(false);

  const [courseCode, setCourseCode] = useState("");
  const [courseTitle, setCourseTitle] = useState("");
  const [selectedDeptIds, setSelectedDeptIds] = useState<string[]>([]);
  const [courseFormError, setCourseFormError] = useState<string | null>(null);
  const [creatingCourse, setCreatingCourse] = useState(false);

  // Moderators tab state
  const [moderatorScopes, setModeratorScopes] = useState<AdminModeratorScope[]>(
    []
  );
  const [loadingModerators, setLoadingModerators] = useState(false);
  const [moderatorsError, setModeratorsError] = useState<string | null>(null);

  const [modUserSearch, setModUserSearch] = useState("");
  const [modUserOptions, setModUserOptions] = useState<User[]>([]);
  const [searchingModUsers, setSearchingModUsers] = useState(false);
  const [selectedModUserId, setSelectedModUserId] = useState("");
  const [scopeType, setScopeType] = useState<"department" | "course">(
    "department"
  );
  const [scopeTargetId, setScopeTargetId] = useState("");
  const [assigningScope, setAssigningScope] = useState(false);
  const [removingScopeId, setRemovingScopeId] = useState<string | null>(null);

  // Users tab state
  const [users, setUsers] = useState<User[]>([]);
  const [usersPage, setUsersPage] = useState(1);
  const [usersPagination, setUsersPagination] = useState<PaginationMeta | null>(
    null
  );
  const [userSearchInput, setUserSearchInput] = useState("");
  const [verifiedFilter, setVerifiedFilter] = useState<VerifiedFilter>("all");
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [verifyingUserId, setVerifyingUserId] = useState<string | null>(null);

  const loadCatalog = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingCatalog(true);
    setCatalogError(null);
    try {
      const [deptRes, courseRes] = await Promise.all([
        apiClient<ApiEnvelope<Department[]> | Department[]>("/departments"),
        apiClient<ApiEnvelope<AdminCourse[]> | AdminCourse[]>("/courses"),
      ]);
      setDepartments(extractList(deptRes));
      setCourses(extractList(courseRes));
    } catch (err) {
      setCatalogError(
        err instanceof Error
          ? err.message
          : "Could not load Departments and Courses."
      );
    } finally {
      setLoadingCatalog(false);
    }
  }, [isAdmin]);

  const loadModeratorUsers = useCallback(
    async (search = "") => {
      if (!isAdmin) return;
      setSearchingModUsers(true);
      try {
        const params = new URLSearchParams();
        if (search.trim()) params.set("search", search.trim());
        const query = params.toString();
        const res = await apiClient<ApiEnvelope<User[]> | User[]>(
          `/admin/users${query ? `?${query}` : ""}`
        );
        const list = extractList(res);
        setModUserOptions(list);
        setSelectedModUserId((prev) =>
          list.some((item) => item.id === prev) ? prev : (list[0]?.id ?? "")
        );
      } catch {
        setModUserOptions([]);
      } finally {
        setSearchingModUsers(false);
      }
    },
    [isAdmin]
  );

  const loadModerators = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingModerators(true);
    setModeratorsError(null);
    try {
      const [scopeRes, deptRes, courseRes] = await Promise.all([
        apiClient<ApiEnvelope<AdminModeratorScope[]> | AdminModeratorScope[]>(
          "/admin/moderators"
        ),
        apiClient<ApiEnvelope<Department[]> | Department[]>("/departments"),
        apiClient<ApiEnvelope<AdminCourse[]> | AdminCourse[]>("/courses"),
      ]);
      setModeratorScopes(extractList(scopeRes));
      setDepartments(extractList(deptRes));
      setCourses(extractList(courseRes));
    } catch (err) {
      setModeratorsError(
        err instanceof Error
          ? err.message
          : "Could not load Moderator scope assignments."
      );
    } finally {
      setLoadingModerators(false);
    }
  }, [isAdmin]);

  const loadUsers = useCallback(
    async (search: string, filter: VerifiedFilter, page = 1) => {
      if (!isAdmin) return;
      setLoadingUsers(true);
      setUsersError(null);
      try {
        const params = new URLSearchParams();
        if (search.trim()) params.set("search", search.trim());
        if (filter === "verified") params.set("verified", "true");
        if (filter === "unverified") params.set("verified", "false");
        params.set("page", String(page));
        const query = params.toString();
        const res = await apiClient<ApiEnvelope<User[]> | User[]>(
          `/admin/users${query ? `?${query}` : ""}`
        );
        setUsers(extractList(res));
        if (!Array.isArray(res) && res?.pagination) {
          setUsersPagination(res.pagination);
          setUsersPage(res.pagination.page);
        } else {
          setUsersPagination(null);
          setUsersPage(page);
        }
      } catch (err) {
        setUsersError(
          err instanceof Error ? err.message : "Could not load users."
        );
      } finally {
        setLoadingUsers(false);
      }
    },
    [isAdmin]
  );

  useEffect(() => {
    if (authLoading || !isAdmin) return;
    if (activeTab === "catalog") {
      void loadCatalog();
    } else if (activeTab === "moderators") {
      void loadModerators();
      void loadModeratorUsers("");
    } else if (activeTab === "users") {
      void loadUsers(userSearchInput, verifiedFilter, 1);
    }
    // Intentionally omit userSearchInput so typing does not re-fetch on every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, isAdmin, activeTab, loadCatalog, loadModerators, loadModeratorUsers, loadUsers]);

  const handleTabKeyDown = (
    e: KeyboardEvent<HTMLButtonElement>,
    index: number
  ) => {
    let nextIndex: number | null = null;
    if (e.key === "ArrowRight") nextIndex = (index + 1) % TABS.length;
    else if (e.key === "ArrowLeft")
      nextIndex = (index - 1 + TABS.length) % TABS.length;
    else if (e.key === "Home") nextIndex = 0;
    else if (e.key === "End") nextIndex = TABS.length - 1;

    if (nextIndex !== null) {
      e.preventDefault();
      setActiveTab(TABS[nextIndex].id);
      tabRefs.current[nextIndex]?.focus();
    }
  };

  const handleCreateDepartment = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmedName = deptName.trim();
    if (!trimmedName) return;

    setCreatingDept(true);
    setNotice(null);
    try {
      const payload: Record<string, string> = { name: trimmedName };
      const trimmedDesc = deptDescription.trim();
      if (trimmedDesc) payload.description = trimmedDesc;

      const res = await apiClient<ApiEnvelope<Department> | Department>(
        "/departments",
        {
          method: "POST",
          body: JSON.stringify(payload),
        }
      );
      const created = extractItem(res);
      if (created) {
        setDepartments((prev) =>
          [...prev, created].sort((a, b) => a.name.localeCompare(b.name))
        );
      } else {
        await loadCatalog();
      }
      setDeptName("");
      setDeptDescription("");
      setNotice({
        tone: "success",
        text: `Created Department "${created?.name ?? trimmedName}".`,
      });
    } catch (err) {
      setNotice({
        tone: "error",
        text:
          err instanceof Error
            ? err.message
            : "Could not create Department.",
      });
    } finally {
      setCreatingDept(false);
    }
  };

  const toggleCourseDepartment = (departmentId: string) => {
    setCourseFormError(null);
    setSelectedDeptIds((prev) =>
      prev.includes(departmentId)
        ? prev.filter((id) => id !== departmentId)
        : [...prev, departmentId]
    );
  };

  const handleCreateCourse = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setCourseFormError(null);
    setNotice(null);

    const trimmedCode = courseCode.trim().toUpperCase();
    const trimmedTitle = courseTitle.trim();
    if (!trimmedCode || !trimmedTitle) {
      setCourseFormError("Course code and title are required.");
      return;
    }
    if (selectedDeptIds.length === 0) {
      setCourseFormError("Select at least one Department for this Course.");
      return;
    }

    setCreatingCourse(true);
    try {
      const res = await apiClient<ApiEnvelope<AdminCourse> | AdminCourse>(
        "/courses",
        {
          method: "POST",
          body: JSON.stringify({
            code: trimmedCode,
            title: trimmedTitle,
            departmentIds: selectedDeptIds,
          }),
        }
      );
      const created = extractItem(res);
      if (created) {
        setCourses((prev) =>
          [...prev, created].sort((a, b) => a.code.localeCompare(b.code))
        );
        setDepartments((prev) =>
          prev.map((dept) =>
            selectedDeptIds.includes(dept.id)
              ? {
                  ...dept,
                  courseCount: (dept.courseCount ?? dept._count?.courses ?? 0) + 1,
                }
              : dept
          )
        );
      } else {
        await loadCatalog();
      }
      setCourseCode("");
      setCourseTitle("");
      setSelectedDeptIds([]);
      setNotice({
        tone: "success",
        text: `Created Course ${created?.code ?? trimmedCode}.`,
      });
    } catch (err) {
      setNotice({
        tone: "error",
        text:
          err instanceof Error ? err.message : "Could not create Course.",
      });
    } finally {
      setCreatingCourse(false);
    }
  };

  const handleAssignModerator = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setNotice(null);
    if (!selectedModUserId || !scopeTargetId) {
      setNotice({
        tone: "error",
        text: "Select both a user and a Department or Course scope.",
      });
      return;
    }

    setAssigningScope(true);
    try {
      const body =
        scopeType === "department"
          ? { userId: selectedModUserId, departmentId: scopeTargetId }
          : { userId: selectedModUserId, courseId: scopeTargetId };

      const res = await apiClient<
        ApiEnvelope<AdminModeratorScope> | AdminModeratorScope
      >("/admin/moderators", {
        method: "POST",
        body: JSON.stringify(body),
      });
      const created = extractItem(res);
      if (created) {
        setModeratorScopes((prev) => [created, ...prev]);
      } else {
        await loadModerators();
      }
      setNotice({
        tone: "success",
        text: "Moderator scope assigned.",
      });
    } catch (err) {
      setNotice({
        tone: "error",
        text:
          err instanceof Error
            ? err.message
            : "Could not assign Moderator scope.",
      });
    } finally {
      setAssigningScope(false);
    }
  };

  const handleRemoveModeratorScope = async (scope: AdminModeratorScope) => {
    setRemovingScopeId(scope.id);
    setNotice(null);
    try {
      await apiClient(`/admin/moderators/${scope.id}`, { method: "DELETE" });
      setModeratorScopes((prev) => prev.filter((item) => item.id !== scope.id));
      setNotice({
        tone: "success",
        text: "Moderator scope removed.",
      });
    } catch (err) {
      setNotice({
        tone: "error",
        text:
          err instanceof Error
            ? err.message
            : "Could not remove Moderator scope.",
      });
    } finally {
      setRemovingScopeId(null);
    }
  };

  const handleVerifyUserEmail = async (targetUser: User) => {
    setVerifyingUserId(targetUser.id);
    setNotice(null);
    try {
      const res = await apiClient<ApiEnvelope<User> | User>(
        `/admin/users/${targetUser.id}/verify`,
        { method: "POST" }
      );
      const updated = extractItem(res);
      setUsers((prev) =>
        prev.map((item) =>
          item.id === targetUser.id
            ? {
                ...item,
                ...(updated ?? {}),
                emailVerifiedAt:
                  updated?.emailVerifiedAt ?? new Date().toISOString(),
              }
            : item
        )
      );
      setNotice({
        tone: "success",
        text: `Manually verified email for ${targetUser.name ?? targetUser.email}.`,
      });
    } catch (err) {
      setNotice({
        tone: "error",
        text:
          err instanceof Error
            ? err.message
            : "Could not verify this user's email.",
      });
    } finally {
      setVerifyingUserId(null);
    }
  };

  const handleUsersSearchSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void loadUsers(userSearchInput, verifiedFilter, 1);
  };

  const handleVerifiedFilterChange = (nextFilter: VerifiedFilter) => {
    setVerifiedFilter(nextFilter);
    void loadUsers(userSearchInput, nextFilter, 1);
  };

  if (authLoading) {
    return (
      <div className="mx-auto flex w-full max-w-5xl items-center justify-center py-16">
        <Spinner label="Checking Admin permissions..." />
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="mx-auto w-full max-w-lg py-8">
        <section
          aria-labelledby="admin-forbidden-heading"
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
                id="admin-forbidden-heading"
                className="font-serif text-2xl font-medium tracking-tight text-ink"
              >
                Forbidden
              </h1>
              <p className="text-sm leading-relaxed text-ink-secondary">
                Admin access is required to manage Departments, Courses,
                Moderator scopes, and manual account verification.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-3 pt-1">
            {isModerator ? (
              <Link
                to="/moderation"
                className="inline-flex min-h-11 items-center rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-accent-hover"
              >
                Open Moderation console
              </Link>
            ) : (
              <Link
                to="/courses"
                className="inline-flex min-h-11 items-center rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-accent-hover"
              >
                Browse Courses
              </Link>
            )}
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

  const scopeTargets =
    scopeType === "department"
      ? departments.map((dept) => ({ id: dept.id, label: dept.name }))
      : courses.map((course) => ({
          id: course.id,
          label: `${course.code} — ${course.title}`,
        }));

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 py-4 sm:py-6">
      <header className="flex flex-col gap-3 border-b border-border pb-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1.5">
          <h1 className="font-serif text-2xl font-medium tracking-tight text-ink sm:text-3xl">
            Admin console
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-ink-secondary">
            Manage Departments and Courses, assign Moderator scopes, and
            manually verify user emails when verification messages are delayed.
          </p>
        </div>

        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            if (activeTab === "catalog") void loadCatalog();
            else if (activeTab === "moderators") {
              void loadModerators();
              void loadModeratorUsers(modUserSearch);
            } else void loadUsers(userSearchInput, verifiedFilter, usersPage);
          }}
          className="self-start"
        >
          <RefreshCw className="h-4 w-4 shrink-0" strokeWidth={1.6} aria-hidden="true" />
          <span>Refresh</span>
        </Button>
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
        aria-label="Admin sections"
        className="flex flex-wrap gap-1 border-b border-border"
      >
        {TABS.map((tab, index) => {
          const Icon = tab.icon;
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[index] = el;
              }}
              id={`admin-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={`admin-panel-${tab.id}`}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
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

      {activeTab === "catalog" ? (
        <section
          id="admin-panel-catalog"
          role="tabpanel"
          aria-labelledby="admin-tab-catalog"
          className="space-y-6"
        >
          {catalogError ? (
            <Banner tone="error" role="alert">
              <p>{catalogError}</p>
            </Banner>
          ) : null}

          <div className="grid gap-6 lg:grid-cols-2">
            <form
              onSubmit={handleCreateDepartment}
              className="rounded-xl border border-border bg-surface p-5 sm:p-6 space-y-4"
            >
              <h2 className="font-serif text-lg font-medium text-ink">
                Create Department
              </h2>
              <TextField
                label="Department name"
                value={deptName}
                onChange={(e) => setDeptName(e.target.value)}
                placeholder="For example: Software Engineering"
                required
              />
              <TextAreaField
                label="Description"
                optional
                rows={2}
                value={deptDescription}
                onChange={(e) => setDeptDescription(e.target.value)}
                placeholder="Short summary of the academic unit"
              />
              <Button type="submit" disabled={creatingDept}>
                <Plus className="h-4 w-4 shrink-0" strokeWidth={1.6} aria-hidden="true" />
                <span>{creatingDept ? "Creating..." : "Create Department"}</span>
              </Button>
            </form>

            <form
              onSubmit={handleCreateCourse}
              className="rounded-xl border border-border bg-surface p-5 sm:p-6 space-y-4"
            >
              <h2 className="font-serif text-lg font-medium text-ink">
                Create Course
              </h2>
              {courseFormError ? (
                <Banner tone="error" role="alert">
                  <p>{courseFormError}</p>
                </Banner>
              ) : null}
              <div className="grid gap-4 sm:grid-cols-3">
                <TextField
                  label="Course code"
                  value={courseCode}
                  onChange={(e) => {
                    setCourseFormError(null);
                    setCourseCode(e.target.value);
                  }}
                  placeholder="CSC201"
                  className="font-mono uppercase tabular-nums"
                  required
                />
                <TextField
                  label="Course title"
                  fieldClassName="sm:col-span-2"
                  value={courseTitle}
                  onChange={(e) => {
                    setCourseFormError(null);
                    setCourseTitle(e.target.value);
                  }}
                  placeholder="Data Structures and Algorithms"
                  required
                />
              </div>

              <fieldset className="space-y-2">
                <legend className="text-sm font-medium text-ink">
                  Departments{" "}
                  <span className="text-danger" aria-hidden="true">
                    *
                  </span>
                </legend>
                {departments.length === 0 ? (
                  <p className="text-xs text-ink-muted">
                    Create a Department first before adding Courses.
                  </p>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {departments.map((dept) => {
                      const checked = selectedDeptIds.includes(dept.id);
                      return (
                        <label
                          key={dept.id}
                          className={[
                            "flex min-h-10 cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-sm transition-colors",
                            checked
                              ? "border-accent-border bg-accent-soft text-ink"
                              : "border-border bg-surface text-ink-secondary hover:bg-subtle",
                          ].join(" ")}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleCourseDepartment(dept.id)}
                            className="h-4 w-4 accent-accent cursor-pointer"
                          />
                          <span className="truncate">{dept.name}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </fieldset>

              <Button
                type="submit"
                disabled={creatingCourse || departments.length === 0}
              >
                <Plus className="h-4 w-4 shrink-0" strokeWidth={1.6} aria-hidden="true" />
                <span>{creatingCourse ? "Creating..." : "Create Course"}</span>
              </Button>
            </form>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-border bg-surface">
              <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
                <h2 className="font-serif text-base font-medium text-ink">
                  Departments
                </h2>
                <CodePill>{departments.length}</CodePill>
              </div>
              {loadingCatalog ? (
                <div className="space-y-3 p-5">
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-full" />
                </div>
              ) : departments.length === 0 ? (
                <p className="p-5 text-sm text-ink-muted">
                  No Departments created yet.
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {departments.map((dept) => {
                    const count =
                      dept.courseCount ?? dept._count?.courses ?? 0;
                    return (
                      <li
                        key={dept.id}
                        className="flex items-start justify-between gap-3 px-5 py-3.5"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-sm font-medium text-ink">
                            {dept.name}
                          </p>
                          {dept.description ? (
                            <p className="text-xs leading-relaxed text-ink-secondary">
                              {dept.description}
                            </p>
                          ) : null}
                        </div>
                        <Tag className="shrink-0 tabular-nums">
                          {count} {count === 1 ? "course" : "courses"}
                        </Tag>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="rounded-xl border border-border bg-surface">
              <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
                <h2 className="font-serif text-base font-medium text-ink">
                  Courses
                </h2>
                <CodePill>{courses.length}</CodePill>
              </div>
              {loadingCatalog ? (
                <div className="space-y-3 p-5">
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-full" />
                </div>
              ) : courses.length === 0 ? (
                <p className="p-5 text-sm text-ink-muted">
                  No Courses created yet.
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {courses.map((course) => {
                    const courseDepts = extractCourseDepartments(course);
                    const count =
                      course.resourceCount ?? course._count?.resources ?? 0;
                    return (
                      <li key={course.id} className="space-y-2 px-5 py-3.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <CodePill>{course.code}</CodePill>
                              <Link
                                to={`/courses/${course.id}`}
                                className="text-sm font-medium text-ink hover:text-accent hover:underline"
                              >
                                {course.title}
                              </Link>
                            </div>
                          </div>
                          <Tag className="shrink-0 tabular-nums">
                            {count} {count === 1 ? "resource" : "resources"}
                          </Tag>
                        </div>
                        {courseDepts.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {courseDepts.map((dept) => (
                              <Tag key={dept.id}>{dept.name}</Tag>
                            ))}
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </section>
      ) : activeTab === "moderators" ? (
        <section
          id="admin-panel-moderators"
          role="tabpanel"
          aria-labelledby="admin-tab-moderators"
          className="space-y-6"
        >
          {moderatorsError ? (
            <Banner tone="error" role="alert">
              <p>{moderatorsError}</p>
            </Banner>
          ) : null}

          <div className="rounded-xl border border-border bg-surface p-5 sm:p-6 space-y-4">
            <div className="space-y-1">
              <h2 className="font-serif text-lg font-medium text-ink">
                Assign Moderator scope
              </h2>
              <p className="text-xs leading-relaxed text-ink-secondary">
                Assigning a Department or Course scope promotes a Student to
                Moderator for that scope. Removing a Moderator&apos;s final scope
                returns them to Student.
              </p>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <TextField
                label="Search user"
                fieldClassName="flex-1"
                value={modUserSearch}
                onChange={(e) => setModUserSearch(e.target.value)}
                placeholder="Search by name or email"
              />
              <Button
                variant="secondary"
                disabled={searchingModUsers}
                onClick={() => void loadModeratorUsers(modUserSearch)}
              >
                <Search className="h-4 w-4 shrink-0" strokeWidth={1.6} aria-hidden="true" />
                <span>{searchingModUsers ? "Searching..." : "Find users"}</span>
              </Button>
            </div>

            <form
              onSubmit={handleAssignModerator}
              className="grid gap-4 pt-1 sm:grid-cols-3 sm:items-end"
            >
              <SelectField
                label="User"
                value={selectedModUserId}
                onChange={(e) => setSelectedModUserId(e.target.value)}
                required
              >
                <option value="">Select a user</option>
                {modUserOptions.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {candidate.name ?? candidate.email} ({candidate.email})
                  </option>
                ))}
              </SelectField>

              <SelectField
                label="Scope type"
                value={scopeType}
                onChange={(e) => {
                  const next = e.target.value as "department" | "course";
                  setScopeType(next);
                  setScopeTargetId("");
                }}
              >
                <option value="department">Department</option>
                <option value="course">Course</option>
              </SelectField>

              <SelectField
                label={scopeType === "department" ? "Department" : "Course"}
                value={scopeTargetId}
                onChange={(e) => setScopeTargetId(e.target.value)}
                required
              >
                <option value="">
                  {scopeType === "department"
                    ? "Select a Department"
                    : "Select a Course"}
                </option>
                {scopeTargets.map((target) => (
                  <option key={target.id} value={target.id}>
                    {target.label}
                  </option>
                ))}
              </SelectField>

              <div className="sm:col-span-3">
                <Button type="submit" disabled={assigningScope}>
                  <ShieldCheck
                    className="h-4 w-4 shrink-0"
                    strokeWidth={1.6}
                    aria-hidden="true"
                  />
                  <span>
                    {assigningScope ? "Assigning..." : "Assign moderator"}
                  </span>
                </Button>
              </div>
            </form>
          </div>

          <div className="rounded-xl border border-border bg-surface">
            <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
              <h2 className="font-serif text-base font-medium text-ink">
                Active Moderator scopes
              </h2>
              <CodePill>{moderatorScopes.length}</CodePill>
            </div>
            {loadingModerators ? (
              <div className="space-y-3 p-5">
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-full" />
              </div>
            ) : moderatorScopes.length === 0 ? (
              <p className="p-5 text-sm text-ink-muted">
                No Moderator scope assignments yet.
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {moderatorScopes.map((scope) => (
                  <li
                    key={scope.id}
                    className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium text-ink">
                          {scope.user?.name ?? scope.user?.email ?? "Moderator"}
                        </span>
                        {scope.user?.role ? (
                          <Tag>{formatRole(scope.user.role)}</Tag>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-ink-secondary">
                        {scope.user?.email ? <span>{scope.user.email}</span> : null}
                        {scope.course ? (
                          <CodePill>
                            Course: {scope.course.code}
                          </CodePill>
                        ) : scope.department ? (
                          <Tag>Department: {scope.department.name}</Tag>
                        ) : null}
                      </div>
                    </div>

                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={removingScopeId === scope.id}
                      onClick={() => void handleRemoveModeratorScope(scope)}
                      className="self-start sm:self-center"
                    >
                      <Trash2
                        className="h-4 w-4 shrink-0"
                        strokeWidth={1.6}
                        aria-hidden="true"
                      />
                      <span>
                        {removingScopeId === scope.id ? "Removing..." : "Remove"}
                      </span>
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      ) : (
        <section
          id="admin-panel-users"
          role="tabpanel"
          aria-labelledby="admin-tab-users"
          className="space-y-4"
        >
          {usersError ? (
            <Banner tone="error" role="alert">
              <p>{usersError}</p>
            </Banner>
          ) : null}

          <form
            onSubmit={handleUsersSearchSubmit}
            className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4 sm:flex-row sm:items-end sm:p-5"
          >
            <TextField
              label="Search users"
              fieldClassName="flex-1"
              value={userSearchInput}
              onChange={(e) => setUserSearchInput(e.target.value)}
              placeholder="Name or email address"
            />
            <SelectField
              label="Verification filter"
              fieldClassName="sm:w-52"
              value={verifiedFilter}
              onChange={(e) =>
                handleVerifiedFilterChange(e.target.value as VerifiedFilter)
              }
            >
              <option value="all">All users</option>
              <option value="unverified">Unverified only</option>
              <option value="verified">Verified only</option>
            </SelectField>
            <Button type="submit" variant="secondary" disabled={loadingUsers}>
              <Search className="h-4 w-4 shrink-0" strokeWidth={1.6} aria-hidden="true" />
              <span>Search</span>
            </Button>
          </form>

          <div className="rounded-xl border border-border bg-surface">
            <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
              <h2 className="font-serif text-base font-medium text-ink">
                Accounts
              </h2>
              <CodePill>{usersPagination?.total ?? users.length}</CodePill>
            </div>
            {loadingUsers ? (
              <div className="space-y-3 p-5">
                <Skeleton className="h-14 w-full" />
                <Skeleton className="h-14 w-full" />
              </div>
            ) : users.length === 0 ? (
              <p className="p-5 text-sm text-ink-muted">
                No users matched this filter.
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {users.map((account) => {
                  const isEmailVerified = Boolean(account.emailVerifiedAt);
                  const showPendingAlumni = Boolean(
                    account.hasPendingAlumniRequest
                  );

                  return (
                    <li
                      key={account.id}
                      className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-center lg:justify-between"
                    >
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium text-ink">
                            {account.name ?? "Unnamed user"}
                          </span>
                          <Tag>{formatRole(account.role)}</Tag>
                          {account.isAlumnus ? <Tag>Alumnus</Tag> : null}
                          {isEmailVerified ? (
                            <span className="inline-flex items-center gap-1 rounded-md border border-verified-border bg-verified-soft px-2 py-0.5 text-xs font-medium text-verified">
                              <CheckCircle2
                                className="h-3.5 w-3.5 shrink-0"
                                strokeWidth={1.6}
                                aria-hidden="true"
                              />
                              <span>Email verified</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-md border border-unverified-border bg-unverified-soft px-2 py-0.5 text-xs font-medium text-unverified">
                              <Clock3
                                className="h-3.5 w-3.5 shrink-0"
                                strokeWidth={1.6}
                                aria-hidden="true"
                              />
                              <span>Unverified</span>
                            </span>
                          )}
                          {showPendingAlumni ? (
                            <Tag className="border-unverified-border bg-unverified-soft text-unverified">
                              Pending Alumni Request
                            </Tag>
                          ) : null}
                        </div>

                        <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-secondary">
                          <div className="inline-flex gap-1">
                            <dt className="text-ink-muted">Email:</dt>
                            <dd className="text-ink">{account.email}</dd>
                          </div>
                          {account.backupEmail ? (
                            <div className="inline-flex gap-1">
                              <dt className="text-ink-muted">Backup email:</dt>
                              <dd>{account.backupEmail}</dd>
                            </div>
                          ) : null}
                        </dl>
                      </div>

                      {!isEmailVerified ? (
                        <Button
                          size="sm"
                          disabled={verifyingUserId === account.id}
                          onClick={() => void handleVerifyUserEmail(account)}
                          className="self-start lg:self-center shrink-0"
                        >
                          {verifyingUserId === account.id
                            ? "Verifying..."
                            : "Verify email"}
                        </Button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
            {usersPagination && usersPagination.totalPages > 1 ? (
              <div className="flex items-center justify-between gap-3 border-t border-border px-5 py-3.5">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={loadingUsers || usersPage <= 1}
                  onClick={() =>
                    void loadUsers(
                      userSearchInput,
                      verifiedFilter,
                      usersPage - 1
                    )
                  }
                >
                  Previous
                </Button>
                <span className="text-xs text-ink-secondary tabular-nums">
                  Page {usersPage} of {usersPagination.totalPages}
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={
                    loadingUsers || usersPage >= usersPagination.totalPages
                  }
                  onClick={() =>
                    void loadUsers(
                      userSearchInput,
                      verifiedFilter,
                      usersPage + 1
                    )
                  }
                >
                  Next
                </Button>
              </div>
            ) : null}
          </div>
        </section>
      )}
    </div>
  );
};

export default AdminPage;
