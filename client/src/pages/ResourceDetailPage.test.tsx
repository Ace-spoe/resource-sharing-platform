import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../context/AuthContext";
import ResourceDetailPage from "./ResourceDetailPage";

const verifiedStudent = {
  id: "user-student-1",
  name: "Mekdes Alemu",
  email: "mekdes@aau.edu.et",
  role: "student",
  emailVerifiedAt: "2026-12-20T09:00:00.000Z",
  isAlumnus: false,
  moderatorScopes: [],
};

const scopedModerator = {
  id: "user-mod-1",
  name: "Dawit Tesfaye",
  email: "dawit@aau.edu.et",
  role: "moderator",
  emailVerifiedAt: "2026-12-01T09:00:00.000Z",
  isAlumnus: false,
  moderatorScopes: [
    {
      id: "scope-1",
      courseId: "course-csc101",
      departmentId: null,
    },
  ],
};

const sampleResource = {
  id: "res-123",
  title: "Algorithms Midterm Exam",
  description: "Full midterm paper with grading rubric.",
  resourceType: "past_exam",
  courseId: "course-csc101",
  course: {
    id: "course-csc101",
    code: "CSC101",
    title: "Introduction to Algorithms",
    departments: [{ id: "dept-cs", name: "Computer Science" }],
  },
  academicYear: "2024/25",
  semester: "semester_1",
  examType: "midterm",
  teacherName: "Dr. Girma",
  fileUrl: "https://res.cloudinary.com/demo/raw/upload/midterm.pdf",
  originalFilename: "csc101-midterm-2024.pdf",
  fileSize: 245760,
  mimeType: "application/pdf",
  verificationStatus: "unverified",
  avgRating: 4.0,
  ratingCount: 1,
  tags: ["sorting", "recursion"],
  uploader: { id: "user-other", name: "Yohannes Bekele" },
  createdAt: "2026-12-25T12:00:00.000Z",
};

const sampleRatingsPayload = {
  id: "res-123",
  title: "Algorithms Midterm Exam",
  avgRating: 4.0,
  ratingCount: 1,
  ratings: [
    {
      id: "rat-1",
      score: 4,
      review: "Clear scan, missing last page answer.",
      user: { name: "Hanna Kebede" },
      createdAt: "2026-12-26T10:00:00.000Z",
    },
  ],
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function renderDetailPage(token?: string) {
  if (token) {
    localStorage.setItem("token", token);
  }
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={["/resources/res-123"]}>
        <Routes>
          <Route path="/resources/:id" element={<ResourceDetailPage />} />
          <Route path="/courses/:id" element={<div>Course Archive View</div>} />
          <Route path="/login" element={<div>Login View</div>} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>
  );
}

describe("ResourceDetailPage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("renders metadata, VerificationBadge, and PdfViewer download fallback", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/api/resources/res-123/ratings")) {
        return jsonResponse({ success: true, data: sampleRatingsPayload });
      }
      if (url.endsWith("/api/resources/res-123")) {
        return jsonResponse({ success: true, data: sampleResource });
      }
      return jsonResponse({ success: false, message: "Unexpected call" }, 404);
    });

    renderDetailPage();

    expect(
      await screen.findByRole("heading", { name: "Algorithms Midterm Exam" })
    ).toBeInTheDocument();

    expect(screen.getByText("Unverified")).toBeInTheDocument();
    const metadataSection = within(
      screen.getByRole("region", { name: /archival metadata/i })
    );
    expect(metadataSection.getByText("2024/25")).toBeInTheDocument();
    expect(metadataSection.getByText("Semester 1")).toBeInTheDocument();
    expect(metadataSection.getByText("Midterm")).toBeInTheDocument();
    expect(metadataSection.getByText("Dr. Girma")).toBeInTheDocument();
    expect(metadataSection.getByText("Yohannes Bekele")).toBeInTheDocument();
    expect(metadataSection.getByText("sorting")).toBeInTheDocument();
    expect(metadataSection.getByText("recursion")).toBeInTheDocument();

    // PdfViewer renders iframe and explicit Download PDF fallback link
    expect(
      screen.getByTitle("Preview of Algorithms Midterm Exam")
    ).toBeInTheDocument();
    const downloadLinks = screen.getAllByRole("link", {
      name: /download pdf/i,
    });
    expect(downloadLinks.length).toBeGreaterThanOrEqual(1);
    expect(downloadLinks[0]).toHaveAttribute(
      "href",
      expect.stringContaining("/api/resources/res-123/download")
    );

    // Explicit quiet helper line focused on resource file, not teacher
    expect(
      screen.getByText(/rate the clarity and usefulness of this resource file/i)
    ).toBeInTheDocument();
  });

  it("submits a 1–5 Resource Rating and refreshes ratings", async () => {
    const user = userEvent.setup({ delay: null });
    let ratingSaved = false;

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        const method = init?.method ?? "GET";

        if (url.endsWith("/api/users/me")) {
          return jsonResponse({ success: true, data: verifiedStudent });
        }
        if (url.endsWith("/api/resources/res-123/ratings") && method === "GET") {
          return jsonResponse({
            success: true,
            data: ratingSaved
              ? {
                  ...sampleRatingsPayload,
                  avgRating: 4.5,
                  ratingCount: 2,
                  ratings: [
                    {
                      id: "rat-2",
                      userId: verifiedStudent.id,
                      score: 5,
                      review: "Super crisp and complete scan.",
                      user: { id: verifiedStudent.id, name: verifiedStudent.name },
                      createdAt: "2026-12-30T10:00:00.000Z",
                    },
                    ...sampleRatingsPayload.ratings,
                  ],
                }
              : sampleRatingsPayload,
          });
        }
        if (url.endsWith("/api/resources/res-123/ratings") && method === "PUT") {
          ratingSaved = true;
          return jsonResponse({
            success: true,
            message: "Rating saved",
            data: { score: 5, review: "Super crisp and complete scan.", avgRating: 4.5, ratingCount: 2 },
          });
        }
        if (url.endsWith("/api/resources/res-123")) {
          return jsonResponse({ success: true, data: sampleResource });
        }
        return jsonResponse({ success: false, message: "Unexpected call" }, 404);
      });

    renderDetailPage("jwt-student");

    const fiveStarRadio = await screen.findByRole("radio", { name: /5 stars/i });
    await user.click(fiveStarRadio);

    const reviewInput = screen.getByLabelText(/short review/i);
    await user.type(reviewInput, "Super crisp and complete scan.");

    await user.click(screen.getByRole("button", { name: /save rating/i }));

    expect(
      await screen.findByText(/your resource rating has been saved/i)
    ).toBeInTheDocument();

    const putCall = fetchSpy.mock.calls.find(
      ([url, init]) =>
        String(url).endsWith("/api/resources/res-123/ratings") &&
        init?.method === "PUT"
    );
    expect(putCall).toBeDefined();
    expect(JSON.parse(String(putCall?.[1]?.body))).toEqual({
      score: 5,
      review: "Super crisp and complete scan.",
    });

    expect(
      await screen.findByRole("button", { name: /remove my rating/i })
    ).toBeInTheDocument();
  });

  it("opens the ReportDialog and submits a Report", async () => {
    const user = userEvent.setup({ delay: null });

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        const method = init?.method ?? "GET";

        if (url.endsWith("/api/users/me")) {
          return jsonResponse({ success: true, data: verifiedStudent });
        }
        if (url.endsWith("/api/resources/res-123/ratings")) {
          return jsonResponse({ success: true, data: sampleRatingsPayload });
        }
        if (url.endsWith("/api/resources/res-123/reports") && method === "POST") {
          return jsonResponse(
            {
              success: true,
              data: { id: "rep-1", status: "open" },
            },
            201
          );
        }
        if (url.endsWith("/api/resources/res-123")) {
          return jsonResponse({ success: true, data: sampleResource });
        }
        return jsonResponse({ success: false, message: "Unexpected call" }, 404);
      });

    renderDetailPage("jwt-student");

    const reportButton = await screen.findByRole("button", { name: /^report$/i });
    await user.click(reportButton);

    expect(
      await screen.findByRole("heading", { name: /report study resource/i })
    ).toBeInTheDocument();

    const reasonSelect = screen.getByLabelText(/reason/i);
    await user.selectOptions(reasonSelect, "Corrupted or unreadable file");

    const detailsInput = screen.getByLabelText(/details/i);
    await user.type(detailsInput, "Page 3 is cut off on the right margin.");

    await user.click(screen.getByRole("button", { name: /submit report/i }));

    expect(await screen.findByText(/report submitted/i)).toBeInTheDocument();

    const reportCall = fetchSpy.mock.calls.find(
      ([url, init]) =>
        String(url).endsWith("/api/resources/res-123/reports") &&
        init?.method === "POST"
    );
    expect(reportCall).toBeDefined();
    expect(JSON.parse(String(reportCall?.[1]?.body))).toEqual({
      reason: "Corrupted or unreadable file",
      details: "Page 3 is cut off on the right margin.",
    });
  });

  it("allows a scoped Moderator to verify an Unverified Study Resource inline", async () => {
    const user = userEvent.setup({ delay: null });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url.endsWith("/api/users/me")) {
        return jsonResponse({ success: true, data: scopedModerator });
      }
      if (url.endsWith("/api/resources/res-123/ratings")) {
        return jsonResponse({ success: true, data: sampleRatingsPayload });
      }
      if (url.endsWith("/api/resources/res-123/verify") && method === "POST") {
        return jsonResponse({
          success: true,
          data: {
            verificationStatus: "verified",
            verifiedAt: "2026-12-30T11:00:00.000Z",
            verifiedBy: { id: scopedModerator.id, name: scopedModerator.name },
          },
        });
      }
      if (url.endsWith("/api/resources/res-123")) {
        return jsonResponse({ success: true, data: sampleResource });
      }
      return jsonResponse({ success: false, message: "Unexpected call" }, 404);
    });

    renderDetailPage("jwt-mod");

    const verifyButton = await screen.findByRole("button", { name: /^verify$/i });
    await user.click(verifyButton);

    await waitFor(() => {
      expect(screen.getByText("Verified")).toBeInTheDocument();
    });
    expect(screen.getByText(/marked as verified/i)).toBeInTheDocument();
  });

  it("coerces string avgRating from Prisma Decimal without throwing", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/api/resources/res-123/ratings")) {
        return jsonResponse({
          success: true,
          data: {
            ...sampleRatingsPayload,
            avgRating: "4.50",
            ratingCount: 2,
          },
        });
      }
      if (url.endsWith("/api/resources/res-123")) {
        return jsonResponse({
          success: true,
          data: {
            ...sampleResource,
            avgRating: "4.50",
            ratingCount: 2,
          },
        });
      }
      return jsonResponse({ success: false, message: "Unexpected call" }, 404);
    });

    renderDetailPage();

    expect(
      await screen.findByRole("heading", { name: "Algorithms Midterm Exam" })
    ).toBeInTheDocument();
    expect(await screen.findByText("4.5")).toBeInTheDocument();
    expect(screen.getByText("2 ratings")).toBeInTheDocument();
  });
});
