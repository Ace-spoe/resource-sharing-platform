import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import CourseArchivePage from "./CourseArchivePage";

const COURSE_ARCHIVE_FIXTURE = {
  success: true,
  data: {
    course: {
      id: "course-csc101",
      code: "CSC101",
      title: "Introduction to Programming",
      description: "Foundations of problem solving and structured programming.",
      departments: [
        { id: "dept-cs", name: "Computer Science", slug: "computer-science" },
        { id: "dept-se", name: "Software Engineering", slug: "software-engineering" },
      ],
      resourceCount: 3,
    },
    totalResources: 3,
    years: [
      {
        academicYear: "2024/25",
        totalResources: 2,
        semesters: [
          {
            semester: "semester_1",
            examGroups: [
              {
                examType: "midterm",
                resources: [
                  {
                    id: "res-mid-2024",
                    title: "CSC101 Midterm Exam",
                    resourceType: "past_exam",
                    courseId: "course-csc101",
                    academicYear: "2024/25",
                    semester: "semester_1",
                    examType: "midterm",
                    teacherName: "Dr. Abebe",
                    fileSize: 204800,
                    verificationStatus: "verified",
                    avgRating: "4.50",
                    ratingCount: 6,
                    createdAt: "2025-01-10T00:00:00.000Z",
                  },
                ],
              },
              {
                examType: "non_exam",
                resources: [
                  {
                    id: "res-notes-2024",
                    title: "Recursion Lecture Notes",
                    resourceType: "notes",
                    courseId: "course-csc101",
                    academicYear: "2024/25",
                    semester: "semester_1",
                    examType: null,
                    teacherName: "Dr. Abebe",
                    fileSize: 512000,
                    verificationStatus: "unverified",
                    avgRating: 0,
                    ratingCount: 0,
                    createdAt: "2025-01-05T00:00:00.000Z",
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        academicYear: "2023/24",
        totalResources: 1,
        semesters: [
          {
            semester: "semester_2",
            examGroups: [
              {
                examType: "final",
                resources: [
                  {
                    id: "res-final-2023",
                    title: "CSC101 Final Exam 2023/24",
                    resourceType: "past_exam",
                    courseId: "course-csc101",
                    academicYear: "2023/24",
                    semester: "semester_2",
                    examType: "final",
                    teacherName: "Ms. Selam",
                    fileSize: 1048576,
                    verificationStatus: "verified",
                    averageRating: 4.0,
                    ratingCount: 2,
                    createdAt: "2024-06-20T00:00:00.000Z",
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
    missingExams: [
      {
        academicYear: "2024/25",
        semester: "semester_1",
        examType: "final",
      },
      {
        academicYear: "2023/24",
        semester: "semester_2",
        examType: "midterm",
      },
    ],
  },
};

function renderArchivePage(courseId = "course-csc101") {
  return render(
    <MemoryRouter initialEntries={[`/courses/${courseId}`]}>
      <Routes>
        <Route path="/courses/:id" element={<CourseArchivePage />} />
      </Routes>
    </MemoryRouter>
  );
}

describe("CourseArchivePage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders grouped years/semesters, VerificationBadge, and missing exam upload slots", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify(COURSE_ARCHIVE_FIXTURE), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    renderArchivePage();

    expect(
      await screen.findByRole("heading", { name: "Introduction to Programming" })
    ).toBeInTheDocument();
    expect(screen.getAllByText("CSC101").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Computer Science")).toBeInTheDocument();
    expect(screen.getByText("Software Engineering")).toBeInTheDocument();

    // Grouped academic years and semesters
    expect(screen.getByRole("heading", { name: "2024/25" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "2023/24" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Semester 1" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Semester 2" })).toBeInTheDocument();

    // Resources and VerificationBadges
    expect(screen.getByText("CSC101 Midterm Exam")).toBeInTheDocument();
    expect(screen.getByText("Recursion Lecture Notes")).toBeInTheDocument();
    expect(screen.getByText("CSC101 Final Exam 2023/24")).toBeInTheDocument();
    expect(screen.getAllByText("Verified").length).toBe(2);
    expect(screen.getByText("Unverified")).toBeInTheDocument();

    // Resource rating summaries (and quiet state when unrated)
    expect(screen.getByText("4.5")).toBeInTheDocument();
    expect(screen.getByText("No ratings")).toBeInTheDocument();

    // Dashed missing exam slots with prefilled upload links
    const missingFinalSlot = screen.getByTestId(
      "missing-slot-2024/25-semester_1-final"
    );
    expect(missingFinalSlot).toHaveTextContent("Final — not archived yet");
    expect(missingFinalSlot.className).toContain("border-dashed");

    const finalUploadLink = within(missingFinalSlot).getByRole("link", {
      name: /upload/i,
    });
    expect(finalUploadLink).toHaveAttribute(
      "href",
      "/upload?courseId=course-csc101&academicYear=2024%2F25&semester=semester_1&examType=final&resourceType=past_exam"
    );

    const missingMidtermSlot = screen.getByTestId(
      "missing-slot-2023/24-semester_2-midterm"
    );
    expect(missingMidtermSlot).toHaveTextContent("Midterm — not archived yet");
    expect(
      within(missingMidtermSlot).getByRole("link", { name: /upload/i })
    ).toHaveAttribute(
      "href",
      "/upload?courseId=course-csc101&academicYear=2023%2F24&semester=semester_2&examType=midterm&resourceType=past_exam"
    );

    // Header upload link prefilled with courseId
    expect(
      screen.getByRole("link", { name: /upload to this course/i })
    ).toHaveAttribute("href", "/upload?courseId=course-csc101");
  });

  it("refetches archive when filtering by type and teacher name", async () => {
    const user = userEvent.setup({ delay: null });
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(JSON.stringify(COURSE_ARCHIVE_FIXTURE), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      );

    renderArchivePage();

    await screen.findByRole("heading", { name: "Introduction to Programming" });

    await user.selectOptions(
      screen.getByLabelText(/resource type/i),
      "past_exam"
    );
    await user.type(
      screen.getByLabelText(/filter by teacher name/i),
      "Dr. Abebe"
    );
    await user.click(screen.getByRole("button", { name: /^filter$/i }));

    const lastCallUrl = String(
      fetchSpy.mock.calls[fetchSpy.mock.calls.length - 1]?.[0] ?? ""
    );
    expect(lastCallUrl).toContain("/api/courses/course-csc101/archive?");
    expect(lastCallUrl).toContain("type=past_exam");
    expect(lastCallUrl).toContain("teacherName=Dr.+Abebe");
  });

  it("renders a 404 error banner with link back to courses", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({ success: false, message: "Course not found" }),
        { status: 404, headers: { "Content-Type": "application/json" } }
      )
    );

    renderArchivePage("missing-id");

    expect(await screen.findByText("Course not found")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /back to courses/i })
    ).toHaveAttribute("href", "/courses");
  });
});
