import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildUniquePublicId } from "../src/adapters/storage";
import { parseTags } from "../src/utils/parseTags";
import {
  recalculate,
  type RatingAggregateClient,
} from "../src/utils/recalculate";

describe("parseTags", () => {
  it("returns empty array for non-string inputs", () => {
    assert.deepEqual(parseTags(undefined), []);
    assert.deepEqual(parseTags(null), []);
    assert.deepEqual(parseTags(42), []);
    assert.deepEqual(parseTags(["a", "b"]), []);
  });

  it("trims, lowercases, filters blanks, and deduplicates", () => {
    assert.deepEqual(
      parseTags("  Midterm , PAST EXAM, midterm, , Lecture Notes "),
      ["midterm", "past exam", "lecture notes"]
    );
  });
});

describe("buildUniquePublicId", () => {
  it("generates unique ids for the same filename and preserves extension", () => {
    const first = buildUniquePublicId("Midterm Notes (2026).PDF");
    const second = buildUniquePublicId("Midterm Notes (2026).PDF");

    assert.notEqual(first, second);
    assert.match(first, /^[0-9a-f-]{36}-midterm-notes-2026\.pdf$/);
    assert.match(second, /^[0-9a-f-]{36}-midterm-notes-2026\.pdf$/);
  });

  it("strips directory traversal and sanitizes unusual names", () => {
    const id = buildUniquePublicId("../../weird\\path/!!!.docx");
    assert.match(id, /^[0-9a-f-]{36}-file\.docx$/);
  });
});

describe("recalculate", () => {
  it("updates resource with average and count from ratings aggregate", async () => {
    const updates: Array<{
      where: { id: string };
      data: { avgRating: number; ratingCount: number };
    }> = [];

    const fakeTx: RatingAggregateClient = {
      rating: {
        aggregate: async ({ where }) => {
          assert.equal(where.resourceId, "res-1");
          return { _avg: { score: 4.25 }, _count: { score: 4 } };
        },
      },
      resource: {
        update: async (args) => {
          updates.push(args);
          return args;
        },
      },
    };

    await recalculate(fakeTx, "res-1");

    assert.deepEqual(updates, [
      {
        where: { id: "res-1" },
        data: { avgRating: 4.25, ratingCount: 4 },
      },
    ]);
  });

  it("stores avgRating 0 when there are no ratings", async () => {
    let savedData: { avgRating: number; ratingCount: number } | undefined;

    const fakeTx: RatingAggregateClient = {
      rating: {
        aggregate: async () => ({ _avg: { score: null }, _count: { score: 0 } }),
      },
      resource: {
        update: async ({ data }) => {
          savedData = data;
          return data;
        },
      },
    };

    await recalculate(fakeTx, "res-empty");

    assert.deepEqual(savedData, { avgRating: 0, ratingCount: 0 });
  });
});
