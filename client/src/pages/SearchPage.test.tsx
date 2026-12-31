import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import SearchPage from "./SearchPage";

const DEPARTMENTS = [
  { id: "dept-cs", name: "Computer Science", slug: "computer-science", courseCount: 5 },
  { id: "dept-math", name: "Mathematics", slug: "mathematics", courseCount: 3 },
];

const COURSES = [
  { id: "course-csc101", code: "CSC101", title: "Introduction to Programming" },
  { id: "course-csc201", code: "CSC201", title: "Data Structures" },
];

const TAGS = [
  { id: "tag-1", name: "graphs" },
  { id: "tag-2", name: "recursion" },
];

const SAMPLE_RESOURCES = [
  {
    id: "res-1",
    title: "Data Structures Midterm",
    resourceType: "past_exam",
    courseId: "course-csc201",
    course: { id: "course-csc201", code: "CSC201", title: "Data Structures" },
    academicYear: "2024/25",
    semester: "semester_1",
    examType: "midterm",
    teacherName: "Dr. Selam",
    fileSize: 312000,
    verificationStatus: "verified",
    avgRating: 4.8,
    ratingCount: 5,
    createdAt: "2025-02-01T00:00:00.000Z",
  },
];

function mockFetchForSearch(
  overrides: {
    resources?: unknown[];
    pagination?: { page: number; limit: number; total: number; totalPages: number };
  } = {}
) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url.includes("/api/departments")) {
      return new Response(JSON.stringify({ success: true, data: DEPARTMENTS }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url.includes("/api/courses")) {
      return new Response(JSON.stringify({ success: true, data: COURSES }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url.includes("/api/tags")) {
      return new Response(JSON.stringify({ success: true, data: TAGS }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    const items = overrides.resources ?? SAMPLE_RESOURCES;
    const pagination = overrides.pagination ?? {
      page: 1,
      limit: 10,
      total: items.length,
      totalPages: items.length > 0 ? 1 : 0,
    };
    return new Response(
      JSON.stringify({ success: true, data: items, pagination }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  });
}

function getResourceRequestUrls(
  fetchSpy: { mock: { calls: unknown[][] } }
): string[] {
  return fetchSpy.mock.calls
    .map((args) => String(args[0]))
    .filter((url) => url.includes("/api/resources?"));
}

describe("SearchPage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("syncs URL filters to API query params and renders results", async () => {
    const fetchSpy = mockFetchForSearch();

    render(
      <MemoryRouter
        initialEntries={[
          "/search?search=midterm&department=computer-science&verificationStatus=taken_down&sort=top_rated",
        ]}
      >
        <SearchPage />
      </MemoryRouter>
    );

    const titleLink = await screen.findByText("Data Structures Midterm");
    const row = titleLink.closest("article");
    expect(row).not.toBeNull();
    expect(within(row!).getByText("CSC201")).toBeInTheDocument();
    expect(within(row!).getByText("Verified")).toBeInTheDocument();
    expect(within(row!).getByText("Dr. Selam")).toBeInTheDocument();

    const resourceUrls = getResourceRequestUrls(fetchSpy);
    expect(resourceUrls.length).toBeGreaterThanOrEqual(1);
    const firstParams = new URL(resourceUrls[0], "http://localhost").searchParams;
    expect(firstParams.get("search")).toBe("midterm");
    expect(firstParams.get("department")).toBe("computer-science");
    expect(firstParams.get("sort")).toBe("top_rated");
    // Public search must never send taken_down
    expect(firstParams.get("verificationStatus")).toBeNull();
  });

  it("updates API query when teacherName and academicYear change", async () => {
    const user = userEvent.setup({ delay: null });
    const fetchSpy = mockFetchForSearch();

    render(
      <MemoryRouter initialEntries={["/search"]}>
        <SearchPage />
      </MemoryRouter>
    );

    await screen.findByText("Data Structures Midterm");

    const teacherInput = screen.getByLabelText(/teacher name/i);
    await user.type(teacherInput, "Dr. Selam");

    const yearInput = screen.getByLabelText(/academic year/i);
    await user.type(yearInput, "2024/25");

    await waitFor(() => {
      const urls = getResourceRequestUrls(fetchSpy);
      const latest = urls[urls.length - 1] ?? "";
      expect(latest).toContain("teacherName=Dr.+Selam");
      expect(latest).toContain("academicYear=2024%2F25");
    });

    // Active chips rendered for both filters
    expect(
      await screen.findByText("Teacher: Dr. Selam")
    ).toBeInTheDocument();
    expect(screen.getByText("Year: 2024/25")).toBeInTheDocument();
  });

  it("renders empty state and clears active filters", async () => {
    const user = userEvent.setup({ delay: null });
    const fetchSpy = mockFetchForSearch({
      resources: [],
      pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
    });

    render(
      <MemoryRouter initialEntries={["/search?search=nonexistent&type=past_exam"]}>
        <SearchPage />
      </MemoryRouter>
    );

    expect(
      await screen.findByRole("heading", { name: /no matching study resources/i })
    ).toBeInTheDocument();
    expect(screen.getByText("Search: nonexistent")).toBeInTheDocument();
    expect(screen.getByText("Type: Past exam")).toBeInTheDocument();

    const clearButtons = screen.getAllByRole("button", {
      name: /clear all filters/i,
    });
    await user.click(clearButtons[0]);

    await waitFor(() => {
      const urls = getResourceRequestUrls(fetchSpy);
      const latestParams = new URL(urls[urls.length - 1], "http://localhost")
        .searchParams;
      expect(latestParams.get("search")).toBeNull();
      expect(latestParams.get("type")).toBeNull();
    });
  });

  it("supports accessible pagination controls", async () => {
    const user = userEvent.setup({ delay: null });
    const fetchSpy = mockFetchForSearch({
      resources: SAMPLE_RESOURCES,
      pagination: { page: 1, limit: 10, total: 25, totalPages: 3 },
    });

    render(
      <MemoryRouter initialEntries={["/search"]}>
        <SearchPage />
      </MemoryRouter>
    );

    expect(await screen.findByText("Page 1 of 3")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /previous/i })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: /next/i }));

    await waitFor(() => {
      const urls = getResourceRequestUrls(fetchSpy);
      const latestParams = new URL(urls[urls.length - 1], "http://localhost")
        .searchParams;
      expect(latestParams.get("page")).toBe("2");
    });
  });
});
