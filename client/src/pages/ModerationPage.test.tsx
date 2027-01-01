import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../context/AuthContext";
import ModerationPage from "./ModerationPage";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const studentUser = {
  id: "u-student",
  name: "Sara Student",
  email: "sara@aau.edu.et",
  role: "student",
  emailVerifiedAt: "2026-12-01T00:00:00.000Z",
  isAlumnus: false,
  moderatorScopes: [],
};

const moderatorUser = {
  id: "u-mod",
  name: "Dawit Mod",
  email: "dawit@aau.edu.et",
  role: "moderator",
  emailVerifiedAt: "2026-12-01T00:00:00.000Z",
  isAlumnus: false,
  moderatorScopes: [
    {
      id: "scope-1",
      departmentId: "dept-cs",
      department: { id: "dept-cs", name: "Computer Science" },
    },
    {
      id: "scope-2",
      courseId: "course-101",
      course: { id: "course-101", code: "CSC101", title: "Intro to CS" },
    },
  ],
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

const unverifiedResource = {
  id: "res-1",
  title: "CSC101 Midterm Exam 2024",
  resourceType: "past_exam",
  courseId: "course-101",
  course: {
    id: "course-101",
    code: "CSC101",
    title: "Intro to CS",
    departments: [{ department: { id: "dept-cs", name: "Computer Science" } }],
  },
  academicYear: "2024/25",
  semester: "semester_1",
  examType: "midterm",
  teacherName: "Dr. Kebede",
  originalFilename: "midterm-original-2024.pdf",
  fileSize: 204800,
  verificationStatus: "unverified",
  uploader: { id: "u-student", name: "Sara Student" },
  createdAt: "2026-12-20T10:00:00.000Z",
};

const openReport = {
  id: "rep-1",
  resourceId: "res-2",
  reporterId: "u-student",
  reason: "Wrong course code",
  details: "This PDF belongs to CSC201, not CSC101.",
  status: "open",
  resource: {
    id: "res-2",
    title: "Algorithm Study Notes",
    courseId: "course-101",
    verificationStatus: "unverified",
    course: { id: "course-101", code: "CSC101", title: "Intro to CS" },
  },
  reporter: { id: "u-student", name: "Sara Student" },
  createdAt: "2026-12-21T08:00:00.000Z",
};

const pendingAlumniRequest = {
  id: "alum-1",
  userId: "u-alum",
  name: "Hanna Tesfaye",
  email: "hanna@example.com",
  graduationYear: 2023,
  departmentId: "dept-cs",
  department: { id: "dept-cs", name: "Computer Science" },
  note: "BSc CS cohort 2023",
  status: "pending",
  createdAt: "2026-12-22T09:00:00.000Z",
};

function renderPage() {
  localStorage.setItem("token", "test-jwt");
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={["/moderation"]}>
        <ModerationPage />
      </MemoryRouter>
    </AuthProvider>
  );
}

describe("ModerationPage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("blocks a Student with a calm Forbidden state", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({ success: true, data: studentUser })
    );

    renderPage();

    expect(
      await screen.findByRole("heading", { name: /forbidden/i })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/moderator or admin access is required/i)
    ).toBeInTheDocument();
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
  });

  it("shows scoped badges, hides Taken down tab from Moderator, and verifies a resource", async () => {
    const user = userEvent.setup({ delay: null });
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        if (url.endsWith("/api/users/me")) {
          return jsonResponse({ success: true, data: moderatorUser });
        }
        if (url.includes("/api/moderation/queue?tab=unverified")) {
          return jsonResponse({
            success: true,
            data: {
              tab: "unverified",
              scopes: { scopes: moderatorUser.moderatorScopes },
              items: [unverifiedResource],
            },
          });
        }
        if (url.endsWith("/api/resources/res-1/verify") && init?.method === "POST") {
          return jsonResponse({
            success: true,
            data: { ...unverifiedResource, verificationStatus: "verified" },
          });
        }
        return jsonResponse({ success: false, message: `Unhandled ${url}` }, 404);
      });

    renderPage();

    expect(
      await screen.findByRole("heading", { name: /moderation console/i })
    ).toBeInTheDocument();
    expect(screen.getByText("Department: Computer Science")).toBeInTheDocument();
    expect(screen.getByText("Course: CSC101")).toBeInTheDocument();
    expect(
      screen.queryByRole("tab", { name: /taken down/i })
    ).not.toBeInTheDocument();

    const resourceLink = await screen.findByRole("link", {
      name: /csc101 midterm exam 2024/i,
    });
    expect(resourceLink).toHaveAttribute("href", "/resources/res-1");
    expect(
      screen.getByText("midterm-original-2024.pdf (200 KB)")
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^verify$/i }));

    expect(
      await screen.findByText(/verified "csc101 midterm exam 2024"/i)
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /csc101 midterm exam 2024/i })
    ).not.toBeInTheDocument();

    expect(
      fetchSpy.mock.calls.some(
        ([url, init]) =>
          String(url).endsWith("/api/resources/res-1/verify") &&
          init?.method === "POST"
      )
    ).toBe(true);
  });

  it("resolves a Report and approves an Alumni Request", async () => {
    const user = userEvent.setup({ delay: null });
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        if (url.endsWith("/api/users/me")) {
          return jsonResponse({ success: true, data: moderatorUser });
        }
        if (url.includes("/api/moderation/queue?tab=unverified")) {
          return jsonResponse({
            success: true,
            data: { tab: "unverified", scopes: { scopes: [] }, items: [] },
          });
        }
        if (url.includes("/api/reports?status=open")) {
          return jsonResponse({ success: true, data: [openReport] });
        }
        if (url.endsWith("/api/reports/rep-1") && init?.method === "PATCH") {
          return jsonResponse({
            success: true,
            data: { ...openReport, status: "resolved" },
          });
        }
        if (url.includes("/api/alumni-requests?status=pending")) {
          return jsonResponse({ success: true, data: [pendingAlumniRequest] });
        }
        if (
          url.endsWith("/api/alumni-requests/alum-1/approve") &&
          init?.method === "POST"
        ) {
          return jsonResponse({
            success: true,
            data: { ...pendingAlumniRequest, status: "approved" },
          });
        }
        return jsonResponse({ success: false, message: `Unhandled ${url}` }, 404);
      });

    renderPage();

    await screen.findByRole("heading", { name: /moderation console/i });

    // Resolve a Report
    await user.click(screen.getByRole("tab", { name: /^reports$/i }));
    expect(
      await screen.findByRole("link", { name: /algorithm study notes/i })
    ).toBeInTheDocument();

    const noteInput = screen.getByLabelText(/resolution note/i);
    await user.type(noteInput, "Moved course tag to CSC201.");
    await user.click(screen.getByRole("button", { name: /^resolve$/i }));

    expect(
      await screen.findByText(/report marked as resolved/i)
    ).toBeInTheDocument();

    const patchCall = fetchSpy.mock.calls.find(
      ([url, init]) =>
        String(url).endsWith("/api/reports/rep-1") && init?.method === "PATCH"
    );
    expect(patchCall).toBeTruthy();
    expect(JSON.parse(String(patchCall?.[1]?.body))).toEqual({
      status: "resolved",
      resolutionNote: "Moved course tag to CSC201.",
    });

    // Approve an Alumni Request
    await user.click(screen.getByRole("tab", { name: /alumni requests/i }));
    expect(await screen.findByText("Hanna Tesfaye")).toBeInTheDocument();
    expect(screen.getByText("hanna@example.com")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^approve$/i }));
    expect(
      await screen.findByText(/approved alumni request for hanna tesfaye/i)
    ).toBeInTheDocument();

    expect(
      fetchSpy.mock.calls.some(
        ([url, init]) =>
          String(url).endsWith("/api/alumni-requests/alum-1/approve") &&
          init?.method === "POST"
      )
    ).toBe(true);
  });

  it("shows Taken down tab and restores a resource for Admin", async () => {
    const user = userEvent.setup({ delay: null });
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/api/users/me")) {
        return jsonResponse({ success: true, data: adminUser });
      }
      if (url.includes("/api/moderation/queue?tab=unverified")) {
        return jsonResponse({
          success: true,
          data: { tab: "unverified", scopes: { scopes: [] }, items: [] },
        });
      }
      if (url.includes("/api/moderation/queue?tab=taken_down")) {
        return jsonResponse({
          success: true,
          data: {
            tab: "taken_down",
            scopes: { scopes: [] },
            items: [
              {
                ...unverifiedResource,
                id: "res-td",
                title: "Duplicate Midterm PDF",
                verificationStatus: "taken_down",
                takedownReason: "Duplicate of existing verified file.",
                takenDownBy: { id: "u-admin", name: "Mekdes Admin" },
                takenDownAt: "2026-12-23T12:00:00.000Z",
              },
            ],
          },
        });
      }
      if (url.endsWith("/api/resources/res-td/restore") && init?.method === "POST") {
        return jsonResponse({
          success: true,
          data: { id: "res-td", verificationStatus: "unverified" },
        });
      }
      return jsonResponse({ success: false, message: `Unhandled ${url}` }, 404);
    });

    renderPage();

    expect(
      await screen.findByText(/all departments and courses/i)
    ).toBeInTheDocument();

    const takenDownTab = screen.getByRole("tab", { name: /taken down/i });
    await user.click(takenDownTab);

    const panel = await screen.findByRole("tabpanel", { name: /taken down/i });
    expect(
      await within(panel).findByText(/duplicate midterm pdf/i)
    ).toBeInTheDocument();
    expect(
      within(panel).getByText(/duplicate of existing verified file/i)
    ).toBeInTheDocument();

    await user.click(within(panel).getByRole("button", { name: /^restore$/i }));
    expect(
      await screen.findByText(/restored "duplicate midterm pdf"/i)
    ).toBeInTheDocument();
  });
});
