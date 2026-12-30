import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import AlumniRequestPage from "./AlumniRequestPage";

describe("AlumniRequestPage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("loads departments, submits an Alumni Request, and shows confirmation", async () => {
    const user = userEvent.setup({ delay: null });
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: [
              { id: "dept-cs", name: "Computer Science" },
              { id: "dept-math", name: "Mathematics" },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: { id: "req-1", status: "pending" },
          }),
          { status: 201, headers: { "Content-Type": "application/json" } }
        )
      );

    render(
      <MemoryRouter initialEntries={["/alumni"]}>
        <AlumniRequestPage />
      </MemoryRouter>
    );

    expect(
      await screen.findByRole("option", { name: "Computer Science" })
    ).toBeInTheDocument();

    await user.type(screen.getByLabelText(/full name/i), "Hanna Tesfaye");
    await user.type(screen.getByLabelText(/personal email/i), "hanna@example.com");
    await user.type(screen.getByLabelText(/^password/i), "strongpass123");
    await user.type(screen.getByLabelText(/graduation year/i), "2023");
    await user.selectOptions(
      screen.getByLabelText(/department/i),
      "dept-cs"
    );
    await user.type(
      screen.getByLabelText(/verification note/i),
      "BSc Computer Science cohort 2023"
    );

    await user.click(
      screen.getByRole("button", { name: /submit alumni request/i })
    );

    expect(
      await screen.findByRole("heading", { name: /alumni request received/i })
    ).toBeInTheDocument();
    expect(screen.getByText(/awaiting review by an/i)).toBeInTheDocument();

    const postCall = fetchSpy.mock.calls[1];
    expect(postCall[0]).toMatch(/\/api\/alumni-requests$/);
    expect(JSON.parse(String(postCall[1]?.body))).toEqual({
      name: "Hanna Tesfaye",
      email: "hanna@example.com",
      password: "strongpass123",
      graduationYear: 2023,
      departmentId: "dept-cs",
      note: "BSc Computer Science cohort 2023",
    });
  });

  it("still allows submission if departments fail to load", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("Network error"));

    render(
      <MemoryRouter initialEntries={["/alumni"]}>
        <AlumniRequestPage />
      </MemoryRouter>
    );

    expect(
      await screen.findByText(/departments could not be loaded/i)
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /submit alumni request/i })
    ).toBeEnabled();
  });
});
