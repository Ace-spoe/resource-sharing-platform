import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../context/AuthContext";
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

const unverifiedUser = {
  ...verifiedUser,
  emailVerifiedAt: null,
};

const courses = [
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

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function renderUploadPage(initialEntry = "/upload", token?: string) {
  if (token) {
    localStorage.setItem("token", token);
  }
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/upload" element={<UploadResourcePage />} />
          <Route
            path="/resources/:id"
            element={<div>Resource Detail Destination</div>}
          />
          <Route path="/verify-email" element={<div>Verify Email View</div>} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>
  );
}

describe("UploadResourcePage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("gates unverified users with a link to /verify-email", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({ success: true, data: unverifiedUser })
    );

    renderUploadPage("/upload", "jwt-unverified");

    expect(
      await screen.findByRole("heading", {
        name: /verify your email before uploading/i,
      })
    ).toBeInTheDocument();

    const verifyLink = screen.getByRole("link", { name: /verify email/i });
    expect(verifyLink).toHaveAttribute("href", "/verify-email");
    expect(
      screen.getByRole("link", { name: /alumni request/i })
    ).toHaveAttribute("href", "/alumni");
  });

  it("handles 409 duplicate SHA-256 response with a clickable link to the existing resource", async () => {
    const user = userEvent.setup({ delay: null });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url.endsWith("/api/users/me")) {
        return jsonResponse({ success: true, data: verifiedUser });
      }
      if (url.endsWith("/api/courses")) {
        return jsonResponse({ success: true, data: courses });
      }
      if (url.endsWith("/api/resources") && method === "POST") {
        return jsonResponse(
          {
            success: false,
            message: "This file has already been uploaded.",
            data: {
              existingResource: {
                id: "existing-res-42",
                title: "CSC101 Midterm 2024 Original",
                courseId: "course-csc101",
                verificationStatus: "verified",
                course: {
                  id: "course-csc101",
                  code: "CSC101",
                  title: "Introduction to Algorithms",
                },
              },
            },
          },
          409
        );
      }
      return jsonResponse({ success: false, message: "Unexpected call" }, 404);
    });

    renderUploadPage(
      "/upload?courseId=course-csc101&academicYear=2024/25&semester=semester_1&examType=midterm",
      "jwt-verified"
    );

    const fileInput = (await screen.findByLabelText(/resource file/i)) as HTMLInputElement;
    const pdfFile = new File(["%PDF-1.4 mock"], "midterm.pdf", {
      type: "application/pdf",
    });
    await user.upload(fileInput, pdfFile);

    // Query params prefill course, academic year, semester, and exam type
    await waitFor(() => {
      expect(screen.getByLabelText(/^course/i)).toHaveValue("course-csc101");
    });
    expect(screen.getByLabelText(/academic year/i)).toHaveValue("2024/25");
    expect(screen.getByLabelText(/semester/i)).toHaveValue("semester_1");
    expect(screen.getByLabelText(/exam type/i)).toHaveValue("midterm");

    await user.type(
      screen.getByLabelText(/^title/i),
      "Midterm Duplicate Attempt"
    );

    await user.click(
      screen.getByLabelText(/i confirm this file contains no personal data/i)
    );

    await user.click(
      screen.getByRole("button", { name: /upload study resource/i })
    );

    expect(
      await screen.findByText(/this file is already in the archive/i)
    ).toBeInTheDocument();

    const duplicateLink = screen.getByRole("link", {
      name: /csc101 midterm 2024 original/i,
    });
    expect(duplicateLink).toHaveAttribute(
      "href",
      "/resources/existing-res-42"
    );
  });

  it("uploads FormData and navigates to /resources/:id on 201 success", async () => {
    const user = userEvent.setup({ delay: null });

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        const method = init?.method ?? "GET";

        if (url.endsWith("/api/users/me")) {
          return jsonResponse({ success: true, data: verifiedUser });
        }
        if (url.endsWith("/api/courses")) {
          return jsonResponse({ success: true, data: courses });
        }
        if (url.endsWith("/api/resources") && method === "POST") {
          return jsonResponse(
            {
              success: true,
              message: "Resource added successfully!",
              data: {
                id: "new-res-99",
                title: "Operating Systems Final Exam",
                courseId: "course-csc204",
                verificationStatus: "unverified",
              },
            },
            201
          );
        }
        return jsonResponse({ success: false, message: "Unexpected call" }, 404);
      });

    renderUploadPage("/upload", "jwt-verified");

    const fileInput = (await screen.findByLabelText(/resource file/i)) as HTMLInputElement;
    const pdfFile = new File(["%PDF-1.4 content"], "os-final.pdf", {
      type: "application/pdf",
    });
    await user.upload(fileInput, pdfFile);

    await waitFor(() => {
      expect(
        screen.getByRole("option", { name: /CSC204/i })
      ).toBeInTheDocument();
    });
    await user.selectOptions(screen.getByLabelText(/^course/i), "course-csc204");
    await user.type(
      screen.getByLabelText(/^title/i),
      "Operating Systems Final Exam"
    );
    await user.type(screen.getByLabelText(/academic year/i), "2024/25");
    await user.type(screen.getByLabelText(/tags/i), "threads, scheduling");

    await user.click(
      screen.getByLabelText(/i confirm this file contains no personal data/i)
    );

    await user.click(
      screen.getByRole("button", { name: /upload study resource/i })
    );

    expect(
      await screen.findByText("Resource Detail Destination")
    ).toBeInTheDocument();

    const uploadCall = fetchSpy.mock.calls.find(
      ([url, init]) =>
        String(url).endsWith("/api/resources") && init?.method === "POST"
    );
    expect(uploadCall).toBeDefined();
    const sentBody = uploadCall?.[1]?.body;
    expect(sentBody).toBeInstanceOf(FormData);
    const formData = sentBody as FormData;
    expect(formData.get("courseId")).toBe("course-csc204");
    expect(formData.get("title")).toBe("Operating Systems Final Exam");
    expect(formData.get("tags")).toBe("threads,scheduling");
    expect(formData.get("noPiiConfirmed")).toBe("true");
    expect(formData.get("file")).toBeInstanceOf(File);
  });

  it("blocks suggest until privacy checkbox is checked and sends noPiiConfirmed=true once checked", async () => {
    const user = userEvent.setup({ delay: null });

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        if (url.endsWith("/api/users/me")) {
          return jsonResponse({ success: true, data: verifiedUser });
        }
        if (url.endsWith("/api/courses")) {
          return jsonResponse({ success: true, data: courses });
        }
        if (url.endsWith("/api/resources/suggest") && init?.method === "POST") {
          return jsonResponse({
            success: true,
            data: {
              suggested: true,
              title: "Suggested Midterm",
              tags: [],
            },
          });
        }
        return jsonResponse({ success: false, message: "Unexpected call" }, 404);
      });

    renderUploadPage("/upload", "jwt-verified");

    const fileInput = (await screen.findByLabelText(
      /resource file/i
    )) as HTMLInputElement;
    await user.upload(
      fileInput,
      new File(["%PDF-1.4 mock"], "midterm.pdf", { type: "application/pdf" })
    );

    await user.click(
      screen.getByRole("button", { name: /suggest details from file/i })
    );

    expect(
      await screen.findByText(
        /confirm that this file contains no personal data before requesting suggestions/i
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

    const suggestCall = fetchSpy.mock.calls.find(([url]) =>
      String(url).endsWith("/api/resources/suggest")
    );
    expect(suggestCall).toBeDefined();
    expect(suggestCall?.[1]?.body).toBeInstanceOf(FormData);
    expect((suggestCall?.[1]?.body as FormData).get("noPiiConfirmed")).toBe(
      "true"
    );
  });

  it("shows a clean error banner without a broken link when 409 has no existingResource", async () => {
    const user = userEvent.setup({ delay: null });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url.endsWith("/api/users/me")) {
        return jsonResponse({ success: true, data: verifiedUser });
      }
      if (url.endsWith("/api/courses")) {
        return jsonResponse({ success: true, data: courses });
      }
      if (url.endsWith("/api/resources") && method === "POST") {
        return jsonResponse(
          {
            success: false,
            message: "This file matches a taken-down resource and cannot be re-uploaded.",
            data: null,
          },
          409
        );
      }
      return jsonResponse({ success: false, message: "Unexpected call" }, 404);
    });

    renderUploadPage("/upload", "jwt-verified");

    const fileInput = (await screen.findByLabelText(
      /resource file/i
    )) as HTMLInputElement;
    const pdfFile = new File(["%PDF-1.4 mock"], "blocked.pdf", {
      type: "application/pdf",
    });
    await user.upload(fileInput, pdfFile);

    await waitFor(() => {
      expect(
        screen.getByRole("option", { name: /CSC101/i })
      ).toBeInTheDocument();
    });
    await user.selectOptions(screen.getByLabelText(/^course/i), "course-csc101");
    await user.type(screen.getByLabelText(/^title/i), "Re-upload Attempt");
    await user.click(
      screen.getByLabelText(/i confirm this file contains no personal data/i)
    );
    await user.click(
      screen.getByRole("button", { name: /upload study resource/i })
    );

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      /this file matches a taken-down resource and cannot be re-uploaded\./i
    );
    expect(
      screen.queryByRole("link", { name: /view existing/i })
    ).not.toBeInTheDocument();
  });
});
