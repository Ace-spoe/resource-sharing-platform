import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import CourseFileSearchPanel from "../components/CourseFileSearchPanel";
import HighlightText from "../components/HighlightText";
import PdfViewer from "../components/PdfViewer";
import { AuthProvider } from "../context/AuthContext";
import ResourceDetailPage from "./ResourceDetailPage";
import SearchPage from "./SearchPage";
import UploadResourcePage from "./UploadResourcePage";

const verifiedUser = {
  id: "user-1",
  name: "Selamawit Tadesse",
  email: "selam@aau.edu.et",
  role: "student",
  emailVerifiedAt: "2026-12-20T09:00:00.000Z",
  isAlumnus: false,
  moderatorScopes: [],
};

const sampleCourses = [
  {
    id: "course-csc101",
    code: "CSC101",
    title: "Introduction to Algorithms",
    departments: [{ id: "dept-cs", name: "Computer Science" }],
  },
  {
    id: "course-csc204",
    code: "CSC204",
    title: "Operating Systems",
    departments: [{ id: "dept-cs", name: "Computer Science" }],
  },
];

const sampleDepartments = [
  {
    id: "dept-cs",
    name: "Computer Science",
    slug: "computer-science",
    courseCount: 2,
  },
];

const samplePageMatches = [
  {
    resourceId: "res-dijkstra",
    title: "Algorithms Final Paper 2024",
    courseId: "course-csc101",
    courseCode: "CSC101",
    courseTitle: "Introduction to Algorithms",
    resourceType: "past_exam",
    academicYear: "2024/25",
    semester: "semester_1",
    examType: "final",
    verificationStatus: "verified",
    pageNo: 4,
    ocrConfidence: 0.42,
    needsReview: true,
    snippet: "Apply Dijkstra's shortest path algorithm.",
    highlights: [
      { text: "Apply ", match: false },
      { text: "Dijkstra", match: true },
      { text: "'s shortest path algorithm.", match: false },
    ],
    score: 0.91,
  },
];

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("HighlightText", () => {
  it("escapes <script>alert(1)</script> as literal text without injecting HTML", () => {
    const xss = "<script>alert(1)</script>";
    const { container } = render(
      <HighlightText
        segments={[
          { text: "Safe prefix ", match: false },
          { text: xss, match: true },
          { text: " safe suffix", match: false },
        ]}
      />
    );

    expect(container.querySelector("script")).toBeNull();
    const mark = container.querySelector("mark");
    expect(mark).not.toBeNull();
    expect(mark?.textContent).toBe(xss);
    expect(container.textContent).toBe(`Safe prefix ${xss} safe suffix`);
  });

  it("renders plain fallback text when segments are absent", () => {
    const xss = "<img src=x onerror=alert(1)>";
    const { container } = render(<HighlightText fallback={xss} />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toBe(xss);
  });
});

describe("CourseFileSearchPanel", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("calls /api/search, shows page badge and OCR warning, and links to ?page=N", async () => {
    const user = userEvent.setup({ delay: null });
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({
        success: true,
        data: {
          query: "Dijkstra",
          items: samplePageMatches,
          total: 1,
        },
      })
    );

    render(
      <MemoryRouter>
        <CourseFileSearchPanel courseId="course-csc101" courseCode="CSC101" />
      </MemoryRouter>
    );

    await user.type(
      screen.getByLabelText(/search inside csc101 files/i),
      "Dijkstra"
    );
    await user.click(screen.getByRole("button", { name: /search files/i }));

    expect(
      await screen.findByText("Algorithms Final Paper 2024")
    ).toBeInTheDocument();
    expect(screen.getByText("p. 4")).toBeInTheDocument();
    expect(screen.getByText("Needs OCR review")).toBeInTheDocument();
    expect(screen.getByText("Verified")).toBeInTheDocument();

    const mark = screen.getByText("Dijkstra");
    expect(mark.tagName).toBe("MARK");

    const openLink = screen.getByRole("link", { name: /open p\. 4/i });
    expect(openLink).toHaveAttribute("href", "/resources/res-dijkstra?page=4");

    const calledUrl = String(fetchSpy.mock.calls[0]?.[0] ?? "");
    expect(calledUrl).toContain("/api/search?");
    const params = new URL(calledUrl, "http://localhost").searchParams;
    expect(params.get("q")).toBe("Dijkstra");
    expect(params.get("course")).toBe("course-csc101");
  });
});

describe("SearchPage Inside files mode", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("switches to Inside files mode, queries /api/search, and links to ?page=N", async () => {
    const user = userEvent.setup({ delay: null });
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes("/api/departments")) {
          return jsonResponse({ success: true, data: sampleDepartments });
        }
        if (url.includes("/api/courses")) {
          return jsonResponse({ success: true, data: sampleCourses });
        }
        if (url.includes("/api/tags")) {
          return jsonResponse({ success: true, data: [] });
        }
        if (url.includes("/api/search?")) {
          return jsonResponse({
            success: true,
            data: {
              query: "Dijkstra",
              items: samplePageMatches,
              total: 1,
            },
          });
        }
        return jsonResponse({
          success: true,
          data: [],
          pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
        });
      });

    render(
      <MemoryRouter initialEntries={["/search?search=Dijkstra"]}>
        <SearchPage />
      </MemoryRouter>
    );

    const insideFilesButton = await screen.findByRole("button", {
      name: /inside files/i,
    });
    await user.click(insideFilesButton);

    expect(
      await screen.findByText("Algorithms Final Paper 2024")
    ).toBeInTheDocument();
    expect(screen.getByText("p. 4")).toBeInTheDocument();
    expect(screen.getByText("Needs OCR review")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /open p\. 4/i })
    ).toHaveAttribute("href", "/resources/res-dijkstra?page=4");

    await waitFor(() => {
      const searchCall = fetchSpy.mock.calls.find(([url]) =>
        String(url).includes("/api/search?")
      );
      expect(searchCall).toBeDefined();
      const params = new URL(String(searchCall?.[0]), "http://localhost")
        .searchParams;
      expect(params.get("q")).toBe("Dijkstra");
    });
  });
});

describe("ResourceDetailPage + PdfViewer deep-link & OCR warning", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("preserves query string, replaces old hash, and shows Page N chip in PdfViewer", () => {
    render(
      <PdfViewer
        resourceId="res-7"
        title="Graph Theory Notes"
        fileUrl="https://cdn.example.com/notes.pdf?token=abc#page=2"
        fileName="notes.pdf"
        mimeType="application/pdf"
        initialPage={7}
      />
    );

    expect(screen.getByText("Page 7")).toBeInTheDocument();
    const iframe = screen.getByTitle("Preview of Graph Theory Notes");
    expect(iframe).toHaveAttribute(
      "src",
      "https://cdn.example.com/notes.pdf?token=abc#page=7"
    );
  });

  it("honors ?page=7 on ResourceDetailPage and displays low-confidence OCR notice", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/api/resources/res-ocr/ratings")) {
        return jsonResponse({
          success: true,
          data: {
            id: "res-ocr",
            title: "Scanned Midterm",
            avgRating: 0,
            ratingCount: 0,
            ratings: [],
          },
        });
      }
      if (url.endsWith("/api/resources/res-ocr")) {
        return jsonResponse({
          success: true,
          data: {
            id: "res-ocr",
            title: "Scanned Midterm",
            resourceType: "past_exam",
            courseId: "course-csc101",
            course: {
              id: "course-csc101",
              code: "CSC101",
              title: "Introduction to Algorithms",
            },
            fileUrl: "https://cdn.example.com/scanned.pdf?v=2",
            originalFilename: "scanned.pdf",
            mimeType: "application/pdf",
            verificationStatus: "unverified",
            needsOcrReview: true,
            lowConfidencePages: [7, 2, 7],
            createdAt: "2026-12-25T12:00:00.000Z",
          },
        });
      }
      return jsonResponse({ success: false, message: "Unexpected call" }, 404);
    });

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={["/resources/res-ocr?page=7"]}>
          <Routes>
            <Route path="/resources/:id" element={<ResourceDetailPage />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    );

    expect(
      await screen.findByRole("heading", { name: "Scanned Midterm" })
    ).toBeInTheDocument();

    expect(screen.getByText("Page 7")).toBeInTheDocument();
    expect(screen.getByTitle("Preview of Scanned Midterm")).toHaveAttribute(
      "src",
      "https://cdn.example.com/scanned.pdf?v=2#page=7"
    );

    expect(
      screen.getByText(/low ocr confidence detected/i)
    ).toBeInTheDocument();
    expect(screen.getByText("pages 2, 7")).toBeInTheDocument();
  });
});

describe("UploadResourcePage Smart Upload & privacy checkbox", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("pre-fills editable fields from /api/resources/suggest and shows review note", async () => {
    localStorage.setItem("token", "jwt-verified");
    const user = userEvent.setup({ delay: null });

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        if (url.endsWith("/api/users/me")) {
          return jsonResponse({ success: true, data: verifiedUser });
        }
        if (url.endsWith("/api/courses")) {
          return jsonResponse({ success: true, data: sampleCourses });
        }
        if (url.endsWith("/api/resources/suggest") && init?.method === "POST") {
          return jsonResponse({
            success: true,
            data: {
              suggested: true,
              title: "CSC204 Final Exam 2024/25",
              courseId: "course-csc204",
              academicYear: "2024/25",
              semester: "semester_2",
              resourceType: "past_exam",
              examType: "final",
              tags: ["deadlocks", "paging"],
            },
          });
        }
        return jsonResponse({ success: false, message: "Unexpected call" }, 404);
      });

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={["/upload"]}>
          <Routes>
            <Route path="/upload" element={<UploadResourcePage />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    );

    const fileInput = await screen.findByLabelText(/resource file/i);
    await user.upload(
      fileInput,
      new File(["%PDF-1.4"], "os-final.pdf", { type: "application/pdf" })
    );

    await waitFor(() => {
      expect(
        screen.getByRole("option", { name: /CSC204/i })
      ).toBeInTheDocument();
    });

    await user.click(
      screen.getByRole("button", { name: /suggest details from file/i })
    );

    expect(
      await screen.findByText(
        /confirm that this file contains no personal data before requesting suggestions/i
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /check the privacy confirmation checkbox below before sending this file for suggestions/i
      )
    ).toBeInTheDocument();
    expect(
      fetchSpy.mock.calls.some(([url]) =>
        String(url).endsWith("/api/resources/suggest")
      )
    ).toBe(false);

    await user.click(
      screen.getByLabelText(/i confirm this file contains no personal data/i)
    );
    await user.click(
      screen.getByRole("button", { name: /suggest details from file/i })
    );

    expect(
      await screen.findByText(/suggested from file — review before uploading/i)
    ).toBeInTheDocument();

    expect(screen.getByLabelText(/^title/i)).toHaveValue(
      "CSC204 Final Exam 2024/25"
    );
    expect(screen.getByLabelText(/^course/i)).toHaveValue("course-csc204");
    expect(screen.getByLabelText(/academic year/i)).toHaveValue("2024/25");
    expect(screen.getByLabelText(/semester/i)).toHaveValue("semester_2");
    expect(screen.getByLabelText(/exam type/i)).toHaveValue("final");
    expect(screen.getByLabelText(/tags/i)).toHaveValue("deadlocks, paging");

    const suggestCall = fetchSpy.mock.calls.find(([url]) =>
      String(url).endsWith("/api/resources/suggest")
    );
    expect(suggestCall?.[1]?.body).toBeInstanceOf(FormData);
    expect((suggestCall?.[1]?.body as FormData).get("noPiiConfirmed")).toBe(
      "true"
    );
  });

  it("falls back gracefully when suggest returns suggested: false", async () => {
    localStorage.setItem("token", "jwt-verified");
    const user = userEvent.setup({ delay: null });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/api/users/me")) {
        return jsonResponse({ success: true, data: verifiedUser });
      }
      if (url.endsWith("/api/courses")) {
        return jsonResponse({ success: true, data: sampleCourses });
      }
      if (url.endsWith("/api/resources/suggest") && init?.method === "POST") {
        return jsonResponse({
          success: true,
          data: {
            suggested: false,
            fallbackReason: "ai_unavailable",
            tags: [],
          },
        });
      }
      return jsonResponse({ success: false, message: "Unexpected call" }, 404);
    });

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={["/upload"]}>
          <Routes>
            <Route path="/upload" element={<UploadResourcePage />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    );

    const fileInput = await screen.findByLabelText(/resource file/i);
    await user.upload(
      fileInput,
      new File(["%PDF-1.4"], "notes.pdf", { type: "application/pdf" })
    );

    await user.click(
      screen.getByLabelText(/i confirm this file contains no personal data/i)
    );
    await user.click(
      screen.getByRole("button", { name: /suggest details from file/i })
    );

    expect(
      await screen.findByText(/automatic suggestions are unavailable right now/i)
    ).toBeInTheDocument();
  });

  it("requires privacy confirmation checkbox before submitting upload", async () => {
    localStorage.setItem("token", "jwt-verified");
    const user = userEvent.setup({ delay: null });

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = String(input);
        if (url.endsWith("/api/users/me")) {
          return jsonResponse({ success: true, data: verifiedUser });
        }
        if (url.endsWith("/api/courses")) {
          return jsonResponse({ success: true, data: sampleCourses });
        }
        return jsonResponse({ success: false, message: "Unexpected call" }, 404);
      });

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={["/upload"]}>
          <Routes>
            <Route path="/upload" element={<UploadResourcePage />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    );

    const fileInput = await screen.findByLabelText(/resource file/i);
    await user.upload(
      fileInput,
      new File(["%PDF-1.4"], "midterm.pdf", { type: "application/pdf" })
    );

    await waitFor(() => {
      expect(
        screen.getByRole("option", { name: /CSC101/i })
      ).toBeInTheDocument();
    });

    await user.selectOptions(screen.getByLabelText(/^course/i), "course-csc101");
    await user.type(screen.getByLabelText(/^title/i), "Algorithms Midterm");

    await user.click(
      screen.getByRole("button", { name: /upload study resource/i })
    );

    expect(
      await screen.findByText(
        /confirm that this file contains no personal data before uploading/i
      )
    ).toBeInTheDocument();

    const uploadCall = fetchSpy.mock.calls.find(
      ([url, init]) =>
        String(url).endsWith("/api/resources") && init?.method === "POST"
    );
    expect(uploadCall).toBeUndefined();
  });
});
