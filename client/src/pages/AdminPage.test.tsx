import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../context/AuthContext";
import AdminPage from "./AdminPage";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const moderatorUser = {
  id: "u-mod",
  name: "Dawit Mod",
  email: "dawit@aau.edu.et",
  role: "moderator",
  emailVerifiedAt: "2026-12-01T00:00:00.000Z",
  isAlumnus: false,
  moderatorScopes: [],
};

const adminUser = {
  id: "u-admin",
  name: "Mekdes Admin",
  email: "mekdes@aau.edu.et",
  role: "admin",
  emailVerifiedAt: "2026-12-01T00:00:00.000Z",
  isAlumnus: false,
  moderatorScopes: [],
};

const deptCS = {
  id: "dept-cs",
  name: "Computer Science",
  description: "Computing and algorithms",
  courseCount: 1,
};

const deptMath = {
  id: "dept-math",
  name: "Mathematics",
  description: "Pure and applied mathematics",
  courseCount: 0,
};

const course101 = {
  id: "course-101",
  code: "CSC101",
  title: "Introduction to Computer Science",
  departments: [deptCS],
  resourceCount: 4,
};

const unverifiedStudent = {
  id: "u-unver",
  name: "Abebe Bekila",
  email: "abebe@aau.edu.et",
  backupEmail: "abebe.personal@example.com",
  role: "student",
  emailVerifiedAt: null,
  isAlumnus: false,
};

const pendingAlumnus = {
  id: "u-alum",
  name: "Hanna Tesfaye",
  email: "hanna@example.com",
  role: "student",
  emailVerifiedAt: null,
  isAlumnus: false,
  hasPendingAlumniRequest: true,
};

const rejectedAlumnus = {
  id: "u-alum-rejected",
  name: "Yonas Girma",
  email: "yonas@example.com",
  role: "student",
  emailVerifiedAt: null,
  isAlumnus: true,
  hasPendingAlumniRequest: false,
};

const activeScope = {
  id: "scope-1",
  userId: "u-unver",
  departmentId: "dept-cs",
  user: {
    id: "u-unver",
    name: "Abebe Bekila",
    email: "abebe@aau.edu.et",
    role: "moderator",
  },
  department: { id: "dept-cs", name: "Computer Science" },
};

function renderPage() {
  localStorage.setItem("token", "test-jwt");
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={["/admin"]}>
        <AdminPage />
      </MemoryRouter>
    </AuthProvider>
  );
}

describe("AdminPage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("blocks a Moderator with a calm Forbidden state", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({ success: true, data: moderatorUser })
    );

    renderPage();

    expect(
      await screen.findByRole("heading", { name: /forbidden/i })
    ).toBeInTheDocument();
    expect(screen.getByText(/admin access is required/i)).toBeInTheDocument();
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
  });

  it("creates a Department and a Course attached to multiple Departments", async () => {
    const user = userEvent.setup({ delay: null });
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        if (url.endsWith("/api/users/me")) {
          return jsonResponse({ success: true, data: adminUser });
        }
        if (url.endsWith("/api/departments") && (!init?.method || init.method === "GET")) {
          return jsonResponse({ success: true, data: [deptCS, deptMath] });
        }
        if (url.endsWith("/api/courses") && (!init?.method || init.method === "GET")) {
          return jsonResponse({ success: true, data: [course101] });
        }
        if (url.endsWith("/api/departments") && init?.method === "POST") {
          const payload = JSON.parse(String(init.body));
          return jsonResponse(
            {
              success: true,
              data: {
                id: "dept-se",
                name: payload.name,
                description: payload.description ?? null,
                courseCount: 0,
              },
            },
            201
          );
        }
        if (url.endsWith("/api/courses") && init?.method === "POST") {
          const payload = JSON.parse(String(init.body));
          return jsonResponse(
            {
              success: true,
              data: {
                id: "course-202",
                code: payload.code,
                title: payload.title,
                departments: [deptCS, deptMath],
                resourceCount: 0,
              },
            },
            201
          );
        }
        return jsonResponse({ success: false, message: `Unhandled ${url}` }, 404);
      });

    renderPage();

    expect(
      await screen.findByRole("heading", { name: /admin console/i })
    ).toBeInTheDocument();
    expect(await screen.findByText("CSC101")).toBeInTheDocument();

    // Create Department
    await user.type(
      screen.getByLabelText(/department name/i),
      "Software Engineering"
    );
    await user.type(
      screen.getByLabelText(/description/i),
      "Systems design and engineering"
    );
    await user.click(
      screen.getByRole("button", { name: /create department/i })
    );

    expect(
      await screen.findByText(/created department "software engineering"/i)
    ).toBeInTheDocument();

    // Create Course across multiple Departments
    await user.type(screen.getByLabelText(/course code/i), "csc202");
    await user.type(
      screen.getByLabelText(/course title/i),
      "Discrete Mathematics"
    );
    await user.click(
      screen.getByRole("checkbox", { name: /computer science/i })
    );
    await user.click(screen.getByRole("checkbox", { name: /mathematics/i }));
    await user.click(screen.getByRole("button", { name: /create course/i }));

    expect(
      await screen.findByText(/created course csc202/i)
    ).toBeInTheDocument();

    const coursePost = fetchSpy.mock.calls.find(
      ([url, init]) =>
        String(url).endsWith("/api/courses") && init?.method === "POST"
    );
    expect(coursePost).toBeTruthy();
    expect(JSON.parse(String(coursePost?.[1]?.body))).toEqual({
      code: "CSC202",
      title: "Discrete Mathematics",
      departmentIds: ["dept-cs", "dept-math"],
    });
  });

  it("assigns and removes a ModeratorScope", async () => {
    const user = userEvent.setup({ delay: null });
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        if (url.endsWith("/api/users/me")) {
          return jsonResponse({ success: true, data: adminUser });
        }
        if (url.endsWith("/api/departments")) {
          return jsonResponse({ success: true, data: [deptCS, deptMath] });
        }
        if (url.endsWith("/api/courses")) {
          return jsonResponse({ success: true, data: [course101] });
        }
        if (url.includes("/api/admin/users")) {
          return jsonResponse({
            success: true,
            data: [unverifiedStudent, pendingAlumnus],
          });
        }
        if (
          url.endsWith("/api/admin/moderators") &&
          (!init?.method || init.method === "GET")
        ) {
          return jsonResponse({ success: true, data: [] });
        }
        if (url.endsWith("/api/admin/moderators") && init?.method === "POST") {
          return jsonResponse({ success: true, data: activeScope }, 201);
        }
        if (
          url.endsWith("/api/admin/moderators/scope-1") &&
          init?.method === "DELETE"
        ) {
          return new Response(null, { status: 204 });
        }
        return jsonResponse({ success: false, message: `Unhandled ${url}` }, 404);
      });

    renderPage();

    await screen.findByRole("heading", { name: /admin console/i });
    await user.click(screen.getByRole("tab", { name: /moderators/i }));

    const userSelect = await screen.findByLabelText(/^user/i);
    await within(userSelect).findByRole("option", { name: /abebe bekila/i });
    await user.selectOptions(userSelect, "u-unver");
    await user.selectOptions(screen.getByLabelText(/scope type/i), "department");
    await user.selectOptions(
      screen.getByLabelText(/^department/i),
      "dept-cs"
    );
    await user.click(
      screen.getByRole("button", { name: /assign moderator/i })
    );

    expect(
      await screen.findByText(/moderator scope assigned/i)
    ).toBeInTheDocument();
    expect(screen.getByText("Department: Computer Science")).toBeInTheDocument();

    const postCall = fetchSpy.mock.calls.find(
      ([url, init]) =>
        String(url).endsWith("/api/admin/moderators") && init?.method === "POST"
    );
    expect(JSON.parse(String(postCall?.[1]?.body))).toEqual({
      userId: "u-unver",
      departmentId: "dept-cs",
    });

    await user.click(screen.getByRole("button", { name: /^remove$/i }));
    expect(
      await screen.findByText(/moderator scope removed/i)
    ).toBeInTheDocument();
    expect(
      fetchSpy.mock.calls.some(
        ([url, init]) =>
          String(url).endsWith("/api/admin/moderators/scope-1") &&
          init?.method === "DELETE"
      )
    ).toBe(true);
  });

  it("displays Pending Alumni Request indicator and manually verifies a user email", async () => {
    const user = userEvent.setup({ delay: null });
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        if (url.endsWith("/api/users/me")) {
          return jsonResponse({ success: true, data: adminUser });
        }
        if (url.endsWith("/api/departments")) {
          return jsonResponse({ success: true, data: [deptCS] });
        }
        if (url.endsWith("/api/courses")) {
          return jsonResponse({ success: true, data: [course101] });
        }
        if (url.includes("/api/admin/users") && (!init?.method || init.method === "GET")) {
          return jsonResponse({
            success: true,
            data: [unverifiedStudent, pendingAlumnus, rejectedAlumnus],
          });
        }
        if (
          url.endsWith("/api/admin/users/u-unver/verify") &&
          init?.method === "POST"
        ) {
          return jsonResponse({
            success: true,
            message: "User email verified",
            data: {
              ...unverifiedStudent,
              emailVerifiedAt: "2026-12-30T10:00:00.000Z",
            },
          });
        }
        return jsonResponse({ success: false, message: `Unhandled ${url}` }, 404);
      });

    renderPage();

    await screen.findByRole("heading", { name: /admin console/i });
    await user.click(
      screen.getByRole("tab", { name: /users & manual verify/i })
    );

    expect(await screen.findByText("Abebe Bekila")).toBeInTheDocument();
    expect(screen.getByText("abebe.personal@example.com")).toBeInTheDocument();
    expect(screen.getAllByText("Pending Alumni Request")).toHaveLength(1);
    const rejectedRow = screen.getByText("Yonas Girma").closest("li");
    expect(rejectedRow).not.toBeNull();
    expect(
      within(rejectedRow!).queryByText("Pending Alumni Request")
    ).not.toBeInTheDocument();

    const verifyButtons = screen.getAllByRole("button", {
      name: /verify email/i,
    });
    await user.click(verifyButtons[0]);

    expect(
      await screen.findByText(/manually verified email for abebe bekila/i)
    ).toBeInTheDocument();
    expect(screen.getByText("Email verified")).toBeInTheDocument();

    expect(
      fetchSpy.mock.calls.some(
        ([url, init]) =>
          String(url).endsWith("/api/admin/users/u-unver/verify") &&
          init?.method === "POST"
      )
    ).toBe(true);
  });

  it("paginates users on the Users & manual verify tab", async () => {
    const user = userEvent.setup({ delay: null });
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = String(input);
        if (url.endsWith("/api/users/me")) {
          return jsonResponse({ success: true, data: adminUser });
        }
        if (url.endsWith("/api/departments")) {
          return jsonResponse({ success: true, data: [deptCS] });
        }
        if (url.endsWith("/api/courses")) {
          return jsonResponse({ success: true, data: [course101] });
        }
        if (url.includes("/api/admin/users")) {
          const parsed = new URL(url, "http://localhost");
          const page = Number(parsed.searchParams.get("page") ?? "1");
          return jsonResponse({
            success: true,
            data: page === 2 ? [pendingAlumnus] : [unverifiedStudent],
            pagination: {
              page,
              limit: 1,
              total: 2,
              totalPages: 2,
            },
          });
        }
        return jsonResponse({ success: false, message: `Unhandled ${url}` }, 404);
      });

    renderPage();

    await screen.findByRole("heading", { name: /admin console/i });
    await user.click(
      screen.getByRole("tab", { name: /users & manual verify/i })
    );

    expect(await screen.findByText("Abebe Bekila")).toBeInTheDocument();
    expect(screen.getByText("Page 1 of 2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /previous/i })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: /next/i }));

    expect(await screen.findByText("Hanna Tesfaye")).toBeInTheDocument();
    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /next/i })).toBeDisabled();

    expect(
      fetchSpy.mock.calls.some(([url]) =>
        String(url).includes("/api/admin/users?page=2")
      )
    ).toBe(true);
  });
});
