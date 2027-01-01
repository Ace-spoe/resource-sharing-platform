import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../context/AuthContext";
import { DEFAULT_AVATAR_CONFIG } from "../utils/archAvatar";
import { CommentThread } from "./CommentThread";

describe("CommentThread", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("renders nested replies, page deep-link button, and invokes onJumpToPage", async () => {
    const onJumpToPage = vi.fn();
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            resourceId: "res-1",
            sort: "top",
            totalCount: 2,
            comments: [
              {
                id: "c-root",
                resourceId: "res-1",
                parentId: null,
                pageNo: 2,
                body: "Missing minus sign on question 3.",
                tag: "errata",
                upvotesCount: 3,
                isAcceptedSolution: true,
                isRemoved: false,
                viewerHasVoted: false,
                author: {
                  id: "u-1",
                  name: "Hanna T.",
                  role: "student",
                  isAlumnus: false,
                  avatarConfig: DEFAULT_AVATAR_CONFIG,
                },
                createdAt: "2027-01-01T08:00:00Z",
                updatedAt: "2027-01-01T08:00:00Z",
                replies: [
                  {
                    id: "c-reply",
                    resourceId: "res-1",
                    parentId: "c-root",
                    pageNo: null,
                    body: "Confirmed with lecture notes.",
                    tag: "general",
                    upvotesCount: 1,
                    isAcceptedSolution: false,
                    isRemoved: false,
                    viewerHasVoted: false,
                    author: {
                      id: "u-2",
                      name: "Dawit M.",
                      role: "student",
                      isAlumnus: true,
                      avatarConfig: DEFAULT_AVATAR_CONFIG,
                    },
                    createdAt: "2027-01-01T08:05:00Z",
                    updatedAt: "2027-01-01T08:05:00Z",
                    replies: [],
                  },
                ],
              },
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const user = userEvent.setup();
    render(
      <AuthProvider>
        <MemoryRouter>
          <CommentThread
            resourceId="res-1"
            pageCount={5}
            onJumpToPage={onJumpToPage}
          />
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(
        screen.getByText("Missing minus sign on question 3.")
      ).toBeInTheDocument();
    });
    expect(screen.getByText("Confirmed with lecture notes.")).toBeInTheDocument();
    expect(screen.getByText("Helpful solution")).toBeInTheDocument();
    expect(screen.getByText("Errata")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "p. 2" }));
    expect(onJumpToPage).toHaveBeenCalledWith(2);
  });
});
