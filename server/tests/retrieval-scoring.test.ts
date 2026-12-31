import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { EVAL_CORPUS } from "../eval/corpus";
import { EVAL_QUESTIONS, OUT_OF_SCOPE_QUESTIONS } from "../eval/questions";
import {
  evaluateRetrieval,
  MIN_HITS_AT_3,
  REFUSAL_SCORE_THRESHOLD,
} from "../eval/run-retrieval-eval";
import {
  buildSafeHighlights,
  chunkPageText,
  computeLexicalScore,
  cosineSimilarity,
  fuseHybridScores,
  tokenize,
  type ScoringCandidate,
} from "../src/services/retrievalScoring";

describe("tokenize", () => {
  it("lowercases, strips punctuation, removes stopwords, and applies light stemming", () => {
    const queryTokens = tokenize("What are the sorting algorithms?!");
    const targetTokens = tokenize("Sort Algorithm.");
    assert.deepEqual(queryTokens, targetTokens);
    assert.deepEqual(queryTokens, ["sort", "algorithm"]);

    assert.deepEqual(tokenize("deadlocks and deadlocked"), [
      "deadlock",
      "deadlock",
    ]);
    assert.deepEqual(tokenize("paging pages"), tokenize("page page"));
  });

  it("returns empty array for empty or stopword-only input", () => {
    assert.deepEqual(tokenize(""), []);
    assert.deepEqual(tokenize("the and of is a"), []);
  });
});

describe("computeLexicalScore", () => {
  it("rewards exact phrase matches over scattered term occurrences", () => {
    const exact = computeLexicalScore(
      "binary search tree",
      "A binary search tree supports logarithmic lookup on balanced inputs."
    );
    const scattered = computeLexicalScore(
      "binary search tree",
      "Binary numbers differ from linear search algorithms and spanning tree structures."
    );
    assert.ok(exact > scattered, `expected ${exact} > ${scattered}`);
  });

  it("applies title boost over body-only matches", () => {
    const titleMatch = computeLexicalScore(
      "dijkstra shortest path",
      "Overview of graph algorithms.",
      "Dijkstra Shortest Path"
    );
    const bodyMatch = computeLexicalScore(
      "dijkstra shortest path",
      "Dijkstra shortest path",
      "Overview of graph algorithms."
    );
    assert.ok(titleMatch > bodyMatch, `expected ${titleMatch} > ${bodyMatch}`);
  });

  it("returns 0 when no query tokens match", () => {
    assert.equal(
      computeLexicalScore("sourdough baking recipe", "Mutex locks prevent races."),
      0
    );
  });
});

describe("cosineSimilarity", () => {
  it("computes similarity accurately and handles edge cases safely", () => {
    assert.equal(cosineSimilarity([], []), 0);
    assert.equal(cosineSimilarity([1, 2], [1, 2, 3]), 0);
    assert.equal(cosineSimilarity([0, 0, 0], [1, 2, 3]), 0);
    assert.equal(cosineSimilarity([Number.NaN, 1], [1, 1]), 0);

    assert.ok(Math.abs(cosineSimilarity([1, 2, 3], [2, 4, 6]) - 1) < 1e-9);
    assert.ok(Math.abs(cosineSimilarity([1, 0], [0, 1])) < 1e-9);
    assert.ok(Math.abs(cosineSimilarity([1, 0], [-1, 0]) - -1) < 1e-9);
  });
});

describe("fuseHybridScores", () => {
  it("strictly excludes taken_down candidates even when they have highest scores", () => {
    const candidates: ScoringCandidate[] = [
      {
        id: "bad-1",
        resourceId: "res-bad",
        courseId: "CSC204",
        title: "Banker's Algorithm Complete",
        pageNo: 1,
        text: "Banker's algorithm checks safe sequence for deadlock avoidance.",
        verificationStatus: "taken_down",
        vectorScore: 0.99,
        tsvScore: 0.99,
      },
      {
        id: "good-1",
        resourceId: "res-good",
        courseId: "CSC204",
        title: "Deadlocks Notes",
        pageNo: 2,
        text: "Banker's algorithm verifies a safe state before granting resources.",
        verificationStatus: "verified",
        vectorScore: 0.72,
        tsvScore: 0.45,
      },
    ];

    const results = fuseHybridScores(candidates, "Banker's algorithm safe sequence");
    assert.equal(results.length, 1);
    assert.equal(results[0].id, "good-1");
  });

  it("fuses vector, tsv, and lexical signals and respects topK and minScore", () => {
    const candidates: ScoringCandidate[] = [
      {
        id: "c1",
        resourceId: "r1",
        courseId: "CSC101",
        title: "Sorting Notes",
        pageNo: 1,
        text: "Merge sort uses O(n log n) worst case and O(n) extra space.",
        verificationStatus: "verified",
        vectorScore: 0.9,
        tsvScore: 0.6,
      },
      {
        id: "c2",
        resourceId: "r2",
        courseId: "CSC101",
        title: "Hashing Notes",
        pageNo: 1,
        text: "Hash tables resolve collisions using chaining or linear probing.",
        verificationStatus: "verified",
        vectorScore: 0.15,
        tsvScore: 0.0,
      },
      {
        id: "c3",
        resourceId: "r3",
        courseId: "CSC101",
        title: "Sorting Slides",
        pageNo: 2,
        text: "Quicksort partitions around a pivot element.",
        verificationStatus: "verified",
        vectorScore: 0.55,
        tsvScore: 0.25,
      },
    ];

    const topTwo = fuseHybridScores(candidates, "merge sort space", { topK: 2 });
    assert.equal(topTwo.length, 2);
    assert.equal(topTwo[0].id, "c1");
    assert.ok(topTwo[0].score >= topTwo[1].score);

    const filtered = fuseHybridScores(candidates, "merge sort space", {
      minScore: 0.6,
    });
    assert.ok(filtered.every((item) => item.score >= 0.6));
    assert.ok(filtered.some((item) => item.id === "c1"));
  });
});

describe("buildSafeHighlights", () => {
  it("returns plain-text segments without injecting HTML tags or executing scripts", () => {
    const xssText =
      'Intro note: <script>alert("xss")</script> explains how deadlocks require circular wait and mutex locks.';
    const result = buildSafeHighlights(xssText, "deadlock mutex", 120);

    assert.equal(
      result.highlights.map((seg) => seg.text).join(""),
      result.snippet
    );
    assert.ok(!result.snippet.includes("<mark"));
    assert.ok(result.snippet.includes("<script>"));
    assert.ok(
      result.highlights.every(
        (seg) =>
          typeof seg.text === "string" &&
          typeof seg.match === "boolean" &&
          !seg.text.includes("<mark")
      )
    );
    assert.ok(
      result.highlights.some(
        (seg) => seg.match && seg.text.toLowerCase().includes("deadlock")
      )
    );
  });

  it("picks a window around distant matches and handles empty inputs", () => {
    const longText = `${"Background filler sentence about general syllabus rules. ".repeat(10)}Banker's algorithm prevents deadlock using safe sequences. ${"Trailing notes. ".repeat(8)}`;
    const result = buildSafeHighlights(longText, "Banker's algorithm deadlock", 140);

    assert.ok(result.snippet.includes("Banker's algorithm"));
    assert.ok(result.snippet.startsWith("…"));
    assert.deepEqual(buildSafeHighlights("", "test"), {
      snippet: "",
      highlights: [],
    });
  });
});

describe("chunkPageText", () => {
  it("preserves short pages as a single chunk and returns [] for blank text", () => {
    assert.deepEqual(chunkPageText("   \n\n  "), []);
    const short = "Short lecture note on Big-O complexity.";
    assert.deepEqual(chunkPageText(short), [short]);
  });

  it("splits long pages with paragraph/sentence awareness and overlap", () => {
    const p1 =
      "Paragraph one covers Big-O asymptotic analysis and growth rates. ".repeat(10);
    const p2 =
      "Paragraph two covers the Master Theorem and divide-and-conquer recurrences. ".repeat(10);
    const p3 =
      "Paragraph three covers merge sort stability and auxiliary memory usage. ".repeat(10);

    const chunks = chunkPageText(`${p1}\n\n${p2}\n\n${p3}`, {
      maxChars: 500,
      overlapChars: 100,
    });

    assert.ok(chunks.length >= 3, `expected >= 3 chunks, got ${chunks.length}`);
    for (const chunk of chunks) {
      assert.ok(chunk.length <= 500, `chunk too long: ${chunk.length}`);
    }

    // Verify real overlap between consecutive chunks.
    const tailWords = chunks[0].split(/\s+/).slice(-6).join(" ");
    assert.ok(
      chunks[1].includes(tailWords),
      `expected chunk[1] to overlap with tail "${tailWords}"`
    );
  });

  it("terminates safely when overlapChars exceeds maxChars", () => {
    const text = "Sentence about virtual memory and paging. ".repeat(25);
    const chunks = chunkPageText(text, { maxChars: 200, overlapChars: 500 });
    assert.ok(chunks.length >= 2);
  });
});

describe("30-question retrieval evaluation harness", () => {
  it("contains exactly 30 questions, hits >= 24/30 at top-3, leaks 0 taken_down, and refuses out-of-scope queries", () => {
    assert.equal(EVAL_QUESTIONS.length, 30);
    assert.ok(OUT_OF_SCOPE_QUESTIONS.length >= 3);
    assert.ok(
      EVAL_CORPUS.some((c) => c.verificationStatus === "taken_down"),
      "corpus should include taken_down distractor pages"
    );

    const report = evaluateRetrieval();
    assert.ok(
      report.hitsAt3 >= MIN_HITS_AT_3,
      `expected Hit@3 >= ${MIN_HITS_AT_3}/${report.total}, got ${report.hitsAt3}/${report.total}`
    );
    assert.equal(report.takenDownLeaks, 0);
    assert.equal(
      report.outOfScopeFailures.length,
      0,
      `expected all out-of-scope questions below ${REFUSAL_SCORE_THRESHOLD}`
    );
  });
});
