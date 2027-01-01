import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ArchAvatar } from "./ArchAvatar";
import { BadgeStamp } from "./BadgeStamp";

describe("ArchAvatar & BadgeStamp primitives", () => {
  it("renders inline SVG mascot with accessible label and selected layers", () => {
    const { container } = render(
      <ArchAvatar
        alt="Ada's avatar"
        size="xl"
        config={{
          backdrop: "sage_grid",
          cloakColor: "burgundy",
          eyes: "glasses",
          headwear: "mortarboard",
          prop: "open_book",
          pin: "archive_pillar",
        }}
      />
    );

    const img = screen.getByRole("img", { name: "Ada's avatar" });
    expect(img).toBeInTheDocument();
    expect(container.querySelector("svg")).toBeInTheDocument();
    expect(container.querySelector("polygon")).toBeInTheDocument();
  });

  it("renders earned and locked BadgeStamp states clearly", () => {
    const { rerender } = render(
      <BadgeStamp
        badge={{
          id: "verified_contributor",
          name: "Verified Archivist",
          description: "Had a Study Resource reviewed and marked Verified.",
          criteria: "Have 1 Verified Study Resource",
          icon: "shield-check",
          sortOrder: 2,
          earned: true,
          awardedAt: "2027-01-01T08:00:00Z",
        }}
      />
    );
    expect(screen.getByText("Verified Archivist")).toBeInTheDocument();
    expect(
      screen.getByText("Had a Study Resource reviewed and marked Verified.")
    ).toBeInTheDocument();

    rerender(
      <BadgeStamp
        badge={{
          id: "archive_pillar",
          name: "Keystone Contributor",
          description: "Built a lasting shelf of verified papers and notes.",
          criteria: "Have 5 or more Verified Study Resources",
          icon: "landmark",
          sortOrder: 3,
          earned: false,
          awardedAt: null,
        }}
      />
    );
    expect(
      screen.getByText("How to unlock: Have 5 or more Verified Study Resources")
    ).toBeInTheDocument();
  });
});
