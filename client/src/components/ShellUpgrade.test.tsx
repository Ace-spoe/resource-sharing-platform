import { act, render, renderHook, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../context/AuthContext";
import type { StudyResource } from "../types/api";
import {
  getPinnedCourseIds,
  togglePinnedCourse,
  usePinnedCourses,
} from "../utils/pinnedCourses";
import { CourseTabs, type CourseTabId } from "./CourseTabs";
import { Layout } from "./Layout";
import { ResourceRow } from "./ResourceRow";

const MOCK_DEPARTMENTS = {
  success: true,
  data: [
    { id: "dept-cs", name: "Computer Science", slug: "computer-science" },
    { id: "dept-math", name: "Mathematics", slug: "mathematics" },
  ],
};

const MOCK_COURSES = {
  success: true,
  data: [
    { id: "course-csc101", code: "CSC101", title: "Introduction to Programming" },
    { id: "course-mth102", code: "MTH102", title: "Linear Algebra" },
  ],
};

function mockCatalogFetch() {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url.includes("/api/departments")) {
      return new Response(JSON.stringify(MOCK_DEPARTMENTS), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url.includes("/api/courses")) {
      return new Response(JSON.stringify(MOCK_COURSES), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ success: true, data: [] }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  });
}

function renderShell(initialPath = "/courses") {
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={[initialPath]}>
        <Layout>
          <Routes>
            <Route path="/courses" element={<h1>Archive Home</h1>} />
            <Route path="/courses/:id" element={<h1>Course Page</h1>} />
            <Route path="/search" element={<h1>Search Page</h1>} />
          </Routes>
        </Layout>
      </MemoryRouter>
    </AuthProvider>
  );
}

describe("pinnedCourses utility and hook", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("handles empty and malformed localStorage safely", () => {
    expect(getPinnedCourseIds()).toEqual([]);

    localStorage.setItem("camparc.pinnedCourses", "{bad-json");
    expect(getPinnedCourseIds()).toEqual([]);

    localStorage.setItem("camparc.pinnedCourses", JSON.stringify(["a", 123, "a", ""]));
    expect(getPinnedCourseIds()).toEqual(["a"]);
  });

  it("persists pinned courses and syncs across same-tab and storage events", () => {
    const { result } = renderHook(() => usePinnedCourses());
    expect(result.current.pinnedIds).toEqual([]);

    act(() => {
      togglePinnedCourse("course-csc101");
    });
    expect(result.current.isPinned("course-csc101")).toBe(true);
    expect(JSON.parse(localStorage.getItem("camparc.pinnedCourses") ?? "[]")).toEqual([
      "course-csc101",
    ]);

    act(() => {
      result.current.togglePin("course-mth102");
    });
    expect(result.current.pinnedIds).toEqual(["course-csc101", "course-mth102"]);

    act(() => {
      localStorage.setItem("camparc.pinnedCourses", JSON.stringify(["course-mth102"]));
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: "camparc.pinnedCourses",
          newValue: JSON.stringify(["course-mth102"]),
        })
      );
    });
    expect(result.current.pinnedIds).toEqual(["course-mth102"]);
  });
});

describe("Sidebar and Layout shell", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders Departments and Courses, supports pinning and unpinning, and persists collapse state", async () => {
    const user = userEvent.setup({ delay: null });
    mockCatalogFetch();

    renderShell("/courses/course-csc101");

    const sidebar = screen.getByRole("complementary", {
      name: /course archive sidebar/i,
    });

    // Departments link to ?department=<slug>
    const csLink = await within(sidebar).findByRole("link", {
      name: "Computer Science",
    });
    expect(csLink).toHaveAttribute(
      "href",
      "/courses?department=computer-science"
    );

    // Active course highlight
    const cscLink = within(sidebar).getByRole("link", {
      name: /CSC101.*Introduction to Programming/i,
    });
    expect(cscLink).toHaveAttribute("aria-current", "page");

    // Pin a course -> Pinned courses section appears and persists
    expect(
      within(sidebar).queryByRole("region", { name: "Pinned courses" })
    ).not.toBeInTheDocument();

    await user.click(
      within(sidebar).getByRole("button", { name: "Pin CSC101" })
    );

    const pinnedSection = within(sidebar).getByRole("region", {
      name: "Pinned courses",
    });
    expect(within(pinnedSection).getByText("CSC101")).toBeInTheDocument();
    expect(getPinnedCourseIds()).toEqual(["course-csc101"]);

    // Unpin from Pinned courses section
    await user.click(
      within(pinnedSection).getByRole("button", { name: "Unpin CSC101" })
    );
    expect(
      within(sidebar).queryByRole("region", { name: "Pinned courses" })
    ).not.toBeInTheDocument();
    expect(getPinnedCourseIds()).toEqual([]);

    // Collapse & expand desktop sidebar
    const collapseBtn = screen.getByRole("button", {
      name: "Collapse sidebar",
    });
    expect(collapseBtn).toHaveAttribute("aria-expanded", "true");

    await user.click(collapseBtn);
    expect(localStorage.getItem("camparc.sidebarCollapsed")).toBe("true");
    expect(sidebar).toHaveAttribute("hidden");

    const expandBtn = screen.getByRole("button", { name: "Expand sidebar" });
    expect(expandBtn).toHaveAttribute("aria-expanded", "false");

    await user.click(expandBtn);
    expect(localStorage.getItem("camparc.sidebarCollapsed")).toBe("false");
    expect(sidebar).not.toHaveAttribute("hidden");
  });

  it("opens mobile drawer, closes on Escape, and restores focus to trigger", async () => {
    const user = userEvent.setup({ delay: null });
    mockCatalogFetch();

    renderShell("/courses");

    const openTrigger = screen.getByRole("button", { name: "Open menu" });
    expect(openTrigger).toHaveAttribute("aria-expanded", "false");

    await user.click(openTrigger);

    const drawer = screen.getByRole("dialog", { name: "Navigation drawer" });
    expect(drawer).toBeInTheDocument();
    expect(openTrigger).toHaveAttribute("aria-expanded", "true");

    await user.keyboard("{Escape}");
    expect(
      screen.queryByRole("dialog", { name: "Navigation drawer" })
    ).not.toBeInTheDocument();
    expect(openTrigger).toHaveAttribute("aria-expanded", "false");
    expect(openTrigger).toHaveFocus();
  });

  it("closes mobile drawer when clicking the backdrop", async () => {
    const user = userEvent.setup({ delay: null });
    mockCatalogFetch();

    renderShell("/courses");

    await user.click(screen.getByRole("button", { name: "Open menu" }));
    expect(
      screen.getByRole("dialog", { name: "Navigation drawer" })
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Close navigation drawer" })
    );
    expect(
      screen.queryByRole("dialog", { name: "Navigation drawer" })
    ).not.toBeInTheDocument();
  });

  it("handles sidebar fetch failures silently without crashing the shell", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Network down"));
    renderShell("/courses");

    expect(
      await screen.findByRole("heading", { name: "Archive Home" })
    ).toBeInTheDocument();
    expect(screen.getByText("No departments yet")).toBeInTheDocument();
    expect(screen.getByText("No courses yet")).toBeInTheDocument();
  });
});

describe("ResourceRow compact layout", () => {
  const baseResource: StudyResource = {
    id: "res-1",
    title: "CSC101 Midterm Exam 2024",
    resourceType: "past_exam",
    courseId: "course-csc101",
    course: { id: "course-csc101", code: "CSC101", title: "Intro to Programming" },
    academicYear: "2024/25",
    semester: "semester_1",
    examType: "midterm",
    teacherName: "Dr. Abebe",
    fileSize: 204800,
    verificationStatus: "verified",
    avgRating: "4.5",
    ratingCount: 6,
    createdAt: "2025-01-10T00:00:00.000Z",
  };

  it("renders score column, flair chips, metadata, and download link", () => {
    render(
      <MemoryRouter>
        <ResourceRow resource={baseResource} showCourse />
      </MemoryRouter>
    );

    expect(
      screen.getByLabelText("Resource rating 4.5 out of 5 from 6 ratings")
    ).toBeInTheDocument();
    expect(screen.getByText("4.5")).toBeInTheDocument();
    expect(screen.getByText("(6)")).toBeInTheDocument();
    expect(screen.getByText("CSC101")).toBeInTheDocument();
    expect(screen.getByText("Past exam")).toBeInTheDocument();
    expect(screen.getByText("Verified")).toBeInTheDocument();
    expect(screen.getByText("Dr. Abebe")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Download CSC101 Midterm Exam 2024" })
    ).toHaveAttribute("href", expect.stringContaining("/api/resources/res-1/download"));
  });

  it("renders quiet unrated state and hides course code when showCourse is false", () => {
    render(
      <MemoryRouter>
        <ResourceRow
          resource={{ ...baseResource, avgRating: 0, ratingCount: 0 }}
          showCourse={false}
        />
      </MemoryRouter>
    );

    expect(screen.getByText("No ratings")).toBeInTheDocument();
    expect(screen.queryByText("CSC101", { selector: "span" })).not.toBeInTheDocument();
  });
});

describe("CourseTabs", () => {
  it("supports arrow-key, Home, End roving focus and activation", async () => {
    const user = userEvent.setup({ delay: null });
    const onChange = vi.fn<(tab: CourseTabId) => void>();

    render(<CourseTabs activeTab="archive" onChange={onChange} />);

    const tablist = screen.getByRole("tablist", { name: "Course sections" });
    const tabs = within(tablist).getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual([
      "Archive",
      "Q&A & Requests",
      "Search in Files",
      "Insights",
      "Ask this Course",
    ]);

    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    expect(tabs[0]).toHaveAttribute("tabindex", "0");
    expect(tabs[1]).toHaveAttribute("aria-selected", "false");
    expect(tabs[1]).toHaveAttribute("tabindex", "-1");

    tabs[0].focus();
    await user.keyboard("{ArrowRight}");
    expect(tabs[1]).toHaveFocus();
    expect(onChange).not.toHaveBeenCalled();

    await user.keyboard("{Enter}");
    expect(onChange).toHaveBeenCalledWith("posts");

    await user.keyboard("{End}");
    expect(tabs[4]).toHaveFocus();

    await user.keyboard("{ArrowRight}");
    expect(tabs[0]).toHaveFocus();

    await user.keyboard("{ArrowLeft}");
    expect(tabs[4]).toHaveFocus();

    await user.keyboard("{Home}");
    expect(tabs[0]).toHaveFocus();

    await user.click(tabs[3]);
    expect(onChange).toHaveBeenCalledWith("insights");
  });
});
