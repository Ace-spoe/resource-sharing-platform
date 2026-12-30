import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "./App";

describe("App smoke test", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("renders header and courses returned by the API", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: [
            {
              id: "course-1",
              title: "Introduction to Programming",
              code: "CSC101",
              department: "Computer Science",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    render(<App />);

    expect(screen.getByText("Study Resources")).toBeInTheDocument();
    expect(
      await screen.findByText(/Introduction to Programming : CSC101/)
    ).toBeInTheDocument();
  });
});
