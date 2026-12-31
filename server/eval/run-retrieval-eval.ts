import { EVAL_CORPUS } from "./corpus";
import { EVAL_QUESTIONS, OUT_OF_SCOPE_QUESTIONS } from "./questions";
import { fuseHybridScores } from "../src/services/retrievalScoring";

export const MIN_HITS_AT_3 = 24;
export const REFUSAL_SCORE_THRESHOLD = 0.25;

export interface QuestionEvalRow {
  id: string;
  courseId: string;
  status: "HIT" | "MISS";
  rank: number | null;
  topScore: number;
  expected: string;
  top1: string;
  leakedTakenDown: boolean;
}

export interface RetrievalEvalReport {
  total: number;
  hitsAt1: number;
  hitsAt3: number;
  hitsAt5: number;
  mrr: number;
  takenDownLeaks: number;
  outOfScopeFailures: Array<{ question: string; courseId: string; topScore: number }>;
  rows: QuestionEvalRow[];
}

export function evaluateRetrieval(): RetrievalEvalReport {
  const rows: QuestionEvalRow[] = [];
  let hitsAt1 = 0;
  let hitsAt3 = 0;
  let hitsAt5 = 0;
  let reciprocalRankSum = 0;
  let takenDownLeaks = 0;

  for (const item of EVAL_QUESTIONS) {
    // Pass ALL course-matching candidates (including taken_down distractors)
    // so the eval proves fuseHybridScores strictly excludes taken_down pages.
    const courseCandidates = EVAL_CORPUS.filter(
      (candidate) => candidate.courseId === item.courseId
    );
    const ranked = fuseHybridScores(courseCandidates, item.question, { topK: 5 });

    const leaked = ranked.some(
      (result) => result.verificationStatus === "taken_down"
    );
    if (leaked) {
      takenDownLeaks += 1;
    }

    const foundIndex = ranked.findIndex(
      (result) =>
        result.resourceId === item.expectedResourceId &&
        result.pageNo === item.expectedPageNo
    );

    const rank = foundIndex >= 0 ? foundIndex + 1 : null;
    if (rank === 1) {
      hitsAt1 += 1;
    }
    if (rank !== null && rank <= 3) {
      hitsAt3 += 1;
    }
    if (rank !== null && rank <= 5) {
      hitsAt5 += 1;
      reciprocalRankSum += 1 / rank;
    }

    const top = ranked[0];
    rows.push({
      id: item.id,
      courseId: item.courseId,
      status: rank !== null && rank <= 3 ? "HIT" : "MISS",
      rank,
      topScore: top ? top.score : 0,
      expected: `${item.expectedResourceId}#p${item.expectedPageNo}`,
      top1: top ? `${top.resourceId}#p${top.pageNo}` : "(none)",
      leakedTakenDown: leaked,
    });
  }

  const outOfScopeFailures: Array<{
    question: string;
    courseId: string;
    topScore: number;
  }> = [];

  for (const courseId of ["CSC101", "CSC204"] as const) {
    const courseCandidates = EVAL_CORPUS.filter(
      (candidate) =>
        candidate.courseId === courseId &&
        candidate.verificationStatus !== "taken_down"
    );
    for (const question of OUT_OF_SCOPE_QUESTIONS) {
      const results = fuseHybridScores(courseCandidates, question, {
        topK: 3,
        minScore: REFUSAL_SCORE_THRESHOLD,
      });
      if (results.length > 0) {
        outOfScopeFailures.push({
          question,
          courseId,
          topScore: results[0].score,
        });
      }
    }
  }

  return {
    total: EVAL_QUESTIONS.length,
    hitsAt1,
    hitsAt3,
    hitsAt5,
    mrr: Number((reciprocalRankSum / EVAL_QUESTIONS.length).toFixed(4)),
    takenDownLeaks,
    outOfScopeFailures,
    rows,
  };
}

function pad(value: string, width: number): string {
  return value.length >= width ? value : value.padEnd(width, " ");
}

function main(): void {
  const report = evaluateRetrieval();

  console.log("CampArc v2 Retrieval Evaluation (30 Questions)");
  console.log("=".repeat(96));
  console.log(
    `${pad("ID", 5)} ${pad("Course", 8)} ${pad("Stat", 6)} ${pad("Rank", 6)} ${pad("Score", 8)} ${pad("Expected", 28)} Top-1`
  );
  console.log("-".repeat(96));

  for (const row of report.rows) {
    const rankStr = row.rank === null ? ">5" : String(row.rank);
    console.log(
      `${pad(row.id, 5)} ${pad(row.courseId, 8)} ${pad(row.status, 6)} ${pad(rankStr, 6)} ${pad(row.topScore.toFixed(4), 8)} ${pad(row.expected, 28)} ${row.top1}`
    );
  }

  console.log("-".repeat(96));
  console.log(
    `Hit@1: ${report.hitsAt1}/${report.total} (${((report.hitsAt1 / report.total) * 100).toFixed(1)}%)`
  );
  console.log(
    `Hit@3: ${report.hitsAt3}/${report.total} (${((report.hitsAt3 / report.total) * 100).toFixed(1)}%) [threshold >= ${MIN_HITS_AT_3}/${report.total}]`
  );
  console.log(
    `Hit@5: ${report.hitsAt5}/${report.total} (${((report.hitsAt5 / report.total) * 100).toFixed(1)}%)`
  );
  console.log(`MRR@5: ${report.mrr.toFixed(4)}`);
  console.log(`Taken-down leaks: ${report.takenDownLeaks} (expected 0)`);
  console.log(
    `Out-of-scope refusal (threshold ${REFUSAL_SCORE_THRESHOLD}): ${
      report.outOfScopeFailures.length === 0 ? "PASS" : "FAIL"
    } (${report.outOfScopeFailures.length} false positives)`
  );

  if (report.outOfScopeFailures.length > 0) {
    for (const failure of report.outOfScopeFailures) {
      console.log(
        `  - [${failure.courseId}] score=${failure.topScore.toFixed(4)} "${failure.question}"`
      );
    }
  }

  const passed =
    report.hitsAt3 >= MIN_HITS_AT_3 &&
    report.takenDownLeaks === 0 &&
    report.outOfScopeFailures.length === 0;

  if (!passed) {
    process.exitCode = 1;
  }
}

if (require.main === module) {
  main();
}
