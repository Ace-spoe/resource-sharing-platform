import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AskCoursePanel } from "../components/AskCoursePanel";
import { CourseInsightsPanel } from "../components/CourseInsightsPanel";
import { ModerationIntelligenceTab } from "../components/ModerationIntelligenceTab";
import { AuthProvider } from "../context/AuthContext";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const verifiedStudent = {
  id: "u-student-1",
  name: "Abel Kebede",
  email: "abel@aau.edu.et",
  role: "student",
  emailVerifiedAt: "2026-12-01T00:00:00.000Z",
  isAlumnus: false,
  moderatorScopes: [],
};

const INSIGHTS_FIXTURE = {
  success: true,
  data: {
    courseId: "course-csc101",
    courseCode: "CSC101",
    courseTitle: "Introduction to Programming",
    years: ["2024/25", "2023/24"],
    totalQuestions: 5,
    cached: true,
    topics: [
      {
        topicId: "topic-recursion",
        name: "Recursion",
        slug: "recursion",
        approved: true,
        questionCount: 3,
        byYear: { "2024/25": 2, "2023/24": 1 },
        sources: [
          {
            questionId: "q-1",
            resourceId: "res-mid-2024",
            title: "CSC101 Midterm Exam",
            pageNo: 4,
            academicYear: "2024/25",
            questionNumber: "2",
            excerpt: "Trace the recursive factorial call stack for n = 4.",
            approved: true,
            verificationStatus: "verified",
          },
        ],
      },
      {
        topicId: "topic-pointers",
        name: "Pointers",
        slug: "pointers",
        approved: false,
        questionCount: 2,
        byYear: { "2023/24": 2 },
        sources: [
          {
            questionId: "q-2",
            resourceId: "res-final-2023",
            title: "CSC101 Final Exam",
            pageNo: 7,
            academicYear: "2023/24",
            questionNumber: "5",
            excerpt: "Explain pointer arithmetic over a contiguous int array.",
            approved: false,
            verificationStatus: "unverified",
          },
        ],
      },
    ],
  },
};

const OCR_PAGE_FIXTURE = {
  id: "page-ocr-1",
  resourceId: "res-scan-1",
  pageNo: 3,
  text: "Recurslon base case stops inf1nite calls",
  extractionMethod: "ocr",
  ocrConfidence: 0.62,
  needsReview: true,
  reviewNote: null,
  resource: {
    id: "res-scan-1",
    title: "Scanned Midterm 2023",
    courseId: "course-csc101",
    verificationStatus: "unverified",
    course: { id: "course-csc101", code: "CSC101", title: "Intro to CS" },
  },
  updatedAt: "2026-12-20T09:00:00.000Z",
};

const TOPICS_FIXTURE = [
  {
    id: "topic-1",
    courseId: "course-csc101",
    name: "Recusion",
    slug: "recusion",
    approved: false,
    course: { id: "course-csc101", code: "CSC101", title: "Intro to CS" },
    questionCount: 1,
    questions: [
      {
        id: "q-mod-1",
        resourceId: "res-mid-2024",
        pageNo: 4,
        questionNumber: "2",
        text: "Define base case and recursive step.",
        academicYear: "2024/25",
        approved: false,
        resource: { id: "res-mid-2024", title: "CSC101 Midterm Exam" },
      },
    ],
  },
  {
    id: "topic-2",
    courseId: "course-csc101",
    name: "Sorting Algorithms",
    slug: "sorting-algorithms",
    approved: true,
    course: { id: "course-csc101", code: "CSC101", title: "Intro to CS" },
    questionCount: 0,
    questions: [],
  },
];

describe("CourseInsightsPanel", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders summary counts, topic bars, year breakdown, and page-deep source links", async () => {
    const user = userEvent.setup({ delay: null });
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse(INSIGHTS_FIXTURE)
    );

    render(
      <MemoryRouter>
        <CourseInsightsPanel courseId="course-csc101" courseCode="CSC101" />
      </MemoryRouter>
    );

    expect(
      await screen.findByRole("heading", {
        name: /topics by past exam frequency/i,
      })
    ).toBeInTheDocument();

    expect(screen.getByText("5")).toBeInTheDocument();
    expect(screen.getByText("2024/25, 2023/24")).toBeInTheDocument();
    expect(screen.getByText("Cached summary")).toBeInTheDocument();
    expect(screen.getByText("Recursion")).toBeInTheDocument();
    expect(screen.getByText("3 questions")).toBeInTheDocument();
    expect(screen.getByText("Approved")).toBeInTheDocument();
    expect(screen.getByText("Pointers")).toBeInTheDocument();
    expect(screen.getAllByText("Unreviewed").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("2 questions")).toBeInTheDocument();

    // Expand native <details> for Recursion source questions
    const toggle = screen.getAllByText(/source questions \(1\)/i)[0];
    await user.click(toggle);

    const sourceLink = await screen.findByRole("link", {
      name: /csc101 midterm exam/i,
    });
    expect(sourceLink).toHaveAttribute(
      "href",
      "/resources/res-mid-2024?page=4"
    );
    const sourceItem = sourceLink.closest("li")!;
    expect(within(sourceItem).getByText("Verified")).toBeInTheDocument();
    expect(screen.getByText("p. 4")).toBeInTheDocument();
    expect(
      screen.getByText(/trace the recursive factorial call stack/i)
    ).toBeInTheDocument();

    // Expand native <details> for Pointers source questions to verify Unverified badge
    const pointersToggle = screen.getAllByText(/source questions \(1\)/i)[1];
    await user.click(pointersToggle);

    const pointersSourceLink = await screen.findByRole("link", {
      name: /csc101 final exam/i,
    });
    const pointersSourceItem = pointersSourceLink.closest("li")!;
    expect(
      within(pointersSourceItem).getByText("Unverified")
    ).toBeInTheDocument();
  });

  it("renders a calm empty state when no past exam questions are extracted", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({
        success: true,
        data: {
          courseId: "course-csc101",
          courseCode: "CSC101",
          courseTitle: "Introduction to Programming",
          years: [],
          totalQuestions: 0,
          topics: [],
        },
      })
    );

    render(
      <MemoryRouter>
        <CourseInsightsPanel courseId="course-csc101" courseCode="CSC101" />
      </MemoryRouter>
    );

    expect(
      await screen.findByRole("heading", {
        name: /no past exam insights yet/i,
      })
    ).toBeInTheDocument();
  });
});

describe("AskCoursePanel", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  function renderAskPanel(onSwitchTab?: (tab: "archive" | "posts" | "files" | "insights" | "ask") => void) {
    return render(
      <AuthProvider>
        <MemoryRouter>
          <AskCoursePanel
            courseId="course-csc101"
            courseCode="CSC101"
            courseTitle="Introduction to Programming"
            onSwitchTab={onSwitchTab}
          />
        </MemoryRouter>
      </AuthProvider>
    );
  }

  it("shows login notice when signed out", () => {
    renderAskPanel();

    expect(
      screen.getByRole("link", { name: /^log in$/i })
    ).toHaveAttribute("href", "/login");
  });

  it("renders cited answer chips, collapsible excerpts, cached label, and extractive fallback", async () => {
    const user = userEvent.setup({ delay: null });
    localStorage.setItem("token", "valid-jwt");
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/api/users/me")) {
        return jsonResponse({ success: true, data: verifiedStudent });
      }
      if (url.endsWith("/api/courses/course-csc101/ask")) {
        return jsonResponse({
          success: true,
          data: {
            answer:
              "A base case terminates recursion [1], and stack frames unwind in LIFO order [2].",
            refused: false,
            cached: true,
            aiAvailable: false,
            retrievalMode: "tsvector_keyword",
            remainingQuota: 4,
            citations: [
              {
                index: 1,
                resourceId: "res-notes-1",
                title: "Recursion Lecture Notes",
                pageNo: 2,
                excerpt: "Every recursive function requires a terminating base case.",
                verificationStatus: "verified",
              },
              {
                index: 2,
                resourceId: "res-mid-2024",
                title: "CSC101 Midterm Exam",
                pageNo: 5,
                excerpt: "Stack frames return in last-in, first-out order.",
                verificationStatus: "unverified",
              },
            ],
          },
        });
      }
      return jsonResponse({ success: false, message: `Unhandled ${url}` }, 404);
    });

    renderAskPanel();

    await screen.findByPlaceholderText(/ask a question about this course/i);

    await user.type(
      screen.getByLabelText(/question about this course/i),
      "How does recursion terminate?"
    );
    await user.click(screen.getByRole("button", { name: /^ask$/i }));

    expect(
      await screen.findByText(/extractive excerpt from course files/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/cached result/i)).toBeInTheDocument();
    expect(screen.getByText("4 remaining today")).toBeInTheDocument();

    const inlineCitation1 = screen.getByRole("link", {
      name: /citation 1: recursion lecture notes, page 2/i,
    });
    expect(inlineCitation1).toHaveAttribute(
      "href",
      "/resources/res-notes-1?page=2"
    );

    const inlineCitation2 = screen.getByRole("link", {
      name: /citation 2: csc101 midterm exam, page 5/i,
    });
    expect(inlineCitation2).toHaveAttribute(
      "href",
      "/resources/res-mid-2024?page=5"
    );

    const excerptSummary = screen.getByText(/source excerpts \(2\)/i);
    await user.click(excerptSummary);

    expect(
      await screen.findByText(/every recursive function requires a terminating base case/i)
    ).toBeInTheDocument();
    expect(screen.getByText("Verified")).toBeInTheDocument();
    expect(screen.getByText("Unverified")).toBeInTheDocument();
  });

  it("renders a clean refusal state with zero citations when files do not cover the question", async () => {
    const user = userEvent.setup({ delay: null });
    localStorage.setItem("token", "valid-jwt");
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/api/users/me")) {
        return jsonResponse({ success: true, data: verifiedStudent });
      }
      if (url.endsWith("/api/courses/course-csc101/ask")) {
        return jsonResponse({
          success: true,
          data: {
            answer: "These course files do not cover this question.",
            refused: true,
            cached: false,
            aiAvailable: true,
            retrievalMode: "hybrid_floats",
            citations: [],
            remainingQuota: 3,
          },
        });
      }
      return jsonResponse({ success: false, message: `Unhandled ${url}` }, 404);
    });

    renderAskPanel();

    await user.type(
      screen.getByLabelText(/question about this course/i),
      "Explain quantum chromodynamics"
    );
    await user.click(screen.getByRole("button", { name: /^ask$/i }));

    expect(
      await screen.findByText(/these course files do not cover this question/i)
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("list", { name: /cited study resources/i })
    ).not.toBeInTheDocument();
  });

  it("shows a graceful 429 quota banner pointing to Search in Files and Archive", async () => {
    const user = userEvent.setup({ delay: null });
    const onSwitchTab = vi.fn();
    localStorage.setItem("token", "valid-jwt");
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/api/users/me")) {
        return jsonResponse({ success: true, data: verifiedStudent });
      }
      if (url.endsWith("/api/courses/course-csc101/ask")) {
        return jsonResponse(
          {
            success: false,
            message: "Daily AI question quota exceeded (5/5).",
          },
          429
        );
      }
      return jsonResponse({ success: false, message: `Unhandled ${url}` }, 404);
    });

    renderAskPanel(onSwitchTab);

    await user.type(
      screen.getByLabelText(/question about this course/i),
      "What is on the final?"
    );
    await user.click(screen.getByRole("button", { name: /^ask$/i }));

    expect(
      await screen.findByText(/daily question limit reached/i)
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /search in files/i }));
    expect(onSwitchTab).toHaveBeenCalledWith("files");

    await user.click(screen.getByRole("button", { name: /^archive$/i }));
    expect(onSwitchTab).toHaveBeenCalledWith("archive");
  });
});

describe("ModerationIntelligenceTab", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("edits and approves a low-confidence OCR page", async () => {
    const user = userEvent.setup({ delay: null });
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        if (url.endsWith("/api/moderation/ocr-pages")) {
          return jsonResponse({ success: true, data: [OCR_PAGE_FIXTURE] });
        }
        if (
          url.endsWith("/api/moderation/ocr-pages/page-ocr-1") &&
          init?.method === "PATCH"
        ) {
          return jsonResponse({
            success: true,
            data: { ...OCR_PAGE_FIXTURE, needsReview: false },
          });
        }
        return jsonResponse({ success: false, message: `Unhandled ${url}` }, 404);
      });

    render(
      <MemoryRouter>
        <ModerationIntelligenceTab />
      </MemoryRouter>
    );

    const pageLink = await screen.findByRole("link", {
      name: /scanned midterm 2023/i,
    });
    expect(pageLink).toHaveAttribute("href", "/resources/res-scan-1?page=3");
    expect(screen.getByText("62% confidence")).toBeInTheDocument();

    const textarea = screen.getByLabelText(/corrected text \(p\. 3\)/i);
    await user.clear(textarea);
    await user.type(textarea, "Recursion base case stops infinite calls.");

    const noteInput = screen.getByLabelText(/review note/i);
    await user.type(noteInput, "Fixed OCR typos");

    await user.click(screen.getByRole("button", { name: /approve & save/i }));

    expect(
      await screen.findByText(/approved ocr text for "scanned midterm 2023"/i)
    ).toBeInTheDocument();

    const patchCall = fetchSpy.mock.calls.find(
      ([url, init]) =>
        String(url).endsWith("/api/moderation/ocr-pages/page-ocr-1") &&
        init?.method === "PATCH"
    );
    expect(patchCall).toBeTruthy();
    expect(JSON.parse(String(patchCall?.[1]?.body))).toEqual({
      text: "Recursion base case stops infinite calls.",
      needsReview: false,
      reviewNote: "Fixed OCR typos",
    });
  });

  it("sends reviewNote: null when a moderator clears an existing review note", async () => {
    const user = userEvent.setup({ delay: null });
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        if (url.endsWith("/api/moderation/ocr-pages")) {
          return jsonResponse({
            success: true,
            data: [{ ...OCR_PAGE_FIXTURE, reviewNote: "Previous note" }],
          });
        }
        if (
          url.endsWith("/api/moderation/ocr-pages/page-ocr-1") &&
          init?.method === "PATCH"
        ) {
          return jsonResponse({
            success: true,
            data: { ...OCR_PAGE_FIXTURE, needsReview: false, reviewNote: null },
          });
        }
        return jsonResponse({ success: false, message: `Unhandled ${url}` }, 404);
      });

    render(
      <MemoryRouter>
        <ModerationIntelligenceTab />
      </MemoryRouter>
    );

    const noteInput = await screen.findByLabelText(/review note/i);
    expect(noteInput).toHaveValue("Previous note");
    await user.clear(noteInput);
    await user.click(screen.getByRole("button", { name: /approve & save/i }));

    expect(
      await screen.findByText(/approved ocr text for "scanned midterm 2023"/i)
    ).toBeInTheDocument();

    const patchCall = fetchSpy.mock.calls.find(
      ([url, init]) =>
        String(url).endsWith("/api/moderation/ocr-pages/page-ocr-1") &&
        init?.method === "PATCH"
    );
    expect(patchCall).toBeTruthy();
    expect(JSON.parse(String(patchCall?.[1]?.body))).toEqual({
      text: OCR_PAGE_FIXTURE.text,
      needsReview: false,
      reviewNote: null,
    });
  });

  it("approves an extracted Topic and Question and supports topic rename", async () => {
    const user = userEvent.setup({ delay: null });
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        if (url.endsWith("/api/moderation/ocr-pages")) {
          return jsonResponse({ success: true, data: [] });
        }
        if (url.endsWith("/api/moderation/topics")) {
          return jsonResponse({ success: true, data: TOPICS_FIXTURE });
        }
        if (
          url.endsWith("/api/moderation/topics/topic-1") &&
          init?.method === "PATCH"
        ) {
          const parsed = JSON.parse(String(init.body ?? "{}"));
          return jsonResponse({
            success: true,
            data: { ...TOPICS_FIXTURE[0], ...parsed },
          });
        }
        if (
          url.endsWith("/api/moderation/questions/q-mod-1") &&
          init?.method === "PATCH"
        ) {
          const parsed = JSON.parse(String(init.body ?? "{}"));
          return jsonResponse({
            success: true,
            data: { ...TOPICS_FIXTURE[0].questions[0], ...parsed },
          });
        }
        return jsonResponse({ success: false, message: `Unhandled ${url}` }, 404);
      });

    render(
      <MemoryRouter>
        <ModerationIntelligenceTab />
      </MemoryRouter>
    );

    await user.click(
      screen.getByRole("button", { name: /extracted topics & questions/i })
    );

    expect(await screen.findByText("Recusion")).toBeInTheDocument();

    // Rename topic
    const topicItem = screen.getByText("Recusion").closest("li")!;
    await user.click(
      within(topicItem).getByRole("button", { name: /^rename$/i })
    );
    const renameInput = screen.getByLabelText(/rename topic recusion/i);
    await user.clear(renameInput);
    await user.type(renameInput, "Recursion");
    await user.click(screen.getByRole("button", { name: /save name/i }));

    expect(
      await screen.findByText(/renamed topic to "recursion"/i)
    ).toBeInTheDocument();

    // Approve topic
    await user.click(screen.getByRole("button", { name: /approve topic/i }));
    expect(
      await screen.findByText(/approved topic "recursion"/i)
    ).toBeInTheDocument();

    // Approve nested question
    const questionRow = screen
      .getByText(/define base case and recursive step/i)
      .closest("li")!;
    await user.click(
      within(questionRow).getByRole("button", { name: /^approve$/i })
    );
    expect(
      await screen.findByText(/approved extracted question/i)
    ).toBeInTheDocument();

    expect(
      fetchSpy.mock.calls.some(
        ([url, init]) =>
          String(url).endsWith("/api/moderation/questions/q-mod-1") &&
          init?.method === "PATCH" &&
          JSON.parse(String(init.body)).approved === true
      )
    ).toBe(true);
  });
});
