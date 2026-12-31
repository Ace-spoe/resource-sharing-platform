import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "./App";

describe("App smoke test", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("renders CampArc header and courses returned by the API", async () => {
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
              resourceCount: 12,
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    render(<App />);

    expect(screen.getAllByText("CampArc").length).toBeGreaterThanOrEqual(1);
    expect(
      await screen.findByText("Introduction to Programming")
    ).toBeInTheDocument();
    expect(screen.getByText("CSC101")).toBeInTheDocument();
    expect(screen.getByText("Computer Science")).toBeInTheDocument();
  });
});
