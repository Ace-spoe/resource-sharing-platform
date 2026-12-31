import "dotenv/config";
import pg from "pg";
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

function printReport(report: RetrievalEvalReport, modeLabel: string): boolean {
  console.log(`CampArc v2 Retrieval Evaluation (30 Questions — ${modeLabel})`);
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

  return (
    report.hitsAt3 >= MIN_HITS_AT_3 &&
    report.takenDownLeaks === 0 &&
    report.outOfScopeFailures.length === 0
  );
}

/**
 * Evaluates all 30 questions against real PostgreSQL tsvector / ts_rank_cd SQL
 * inside a rolled-back transaction so zero fixture rows ever persist.
 */
export async function evaluateRetrievalPostgres(
  connectionString: string
): Promise<RetrievalEvalReport> {
  const client = new pg.Client({ connectionString });
  await client.connect();

  try {
    await client.query("BEGIN");

    const courseUuidByCode = new Map<string, string>();
    const resourceUuidByKey = new Map<string, string>();
    const resourceKeyByUuid = new Map<string, string>();

    const deptRes = await client.query<{ id: string }>(
      `INSERT INTO departments (name, slug)
       VALUES ($1, $2)
       RETURNING id`,
      ["Eval CS Temp", `eval-cs-temp-${Date.now()}`]
    );
    const deptId = deptRes.rows[0].id;

    for (const code of ["CSC101", "CSC204"] as const) {
      const evalCode = `EVAL_${code}_${Date.now()}`;
      const cRes = await client.query<{ id: string }>(
        `INSERT INTO courses (title, code, department)
         VALUES ($1, $2, $3)
         RETURNING id`,
        [`Eval ${code}`, evalCode, "Eval CS Temp"]
      );
      const courseId = cRes.rows[0].id;
      courseUuidByCode.set(code, courseId);
      await client.query(
        `INSERT INTO course_departments (course_id, department_id) VALUES ($1, $2)`,
        [courseId, deptId]
      );
    }

    const uniqueResources = new Map<
      string,
      { courseId: string; title: string; verificationStatus: string }
    >();
    for (const page of EVAL_CORPUS) {
      if (!uniqueResources.has(page.resourceId)) {
        uniqueResources.set(page.resourceId, {
          courseId: page.courseId,
          title: page.title,
          verificationStatus: page.verificationStatus,
        });
      }
    }

    for (const [resKey, meta] of uniqueResources.entries()) {
      const courseUuid = courseUuidByCode.get(meta.courseId);
      if (!courseUuid) continue;
      const rRes = await client.query<{ id: string }>(
        `INSERT INTO resources (
           title, course_id, file_url, resource_type, verification_status, ingestion_status
         ) VALUES ($1, $2, $3, 'notes', $4::"VerificationStatus", 'completed')
         RETURNING id`,
        [
          meta.title,
          courseUuid,
          `https://example.com/${resKey}.pdf`,
          meta.verificationStatus,
        ]
      );
      resourceUuidByKey.set(resKey, rRes.rows[0].id);
      resourceKeyByUuid.set(rRes.rows[0].id, resKey);
    }

    for (const page of EVAL_CORPUS) {
      const resourceUuid = resourceUuidByKey.get(page.resourceId);
      const courseUuid = courseUuidByCode.get(page.courseId);
      if (!resourceUuid || !courseUuid) continue;
      await client.query(
        `INSERT INTO chunks (resource_id, course_id, page_no, chunk_index, text)
         VALUES ($1, $2, $3, 0, $4)`,
        [resourceUuid, courseUuid, page.pageNo, page.text]
      );
    }

    interface SqlChunkRow {
      id: string;
      resource_id: string;
      course_id: string;
      title: string;
      page_no: number;
      text: string;
      verification_status: string;
      tsv_score: number;
    }

    async function runDbQuery(
      courseCode: string,
      question: string,
      options?: { minScore?: number }
    ) {
      const courseUuid = courseUuidByCode.get(courseCode);
      if (!courseUuid) return [];

      // First rank via real Postgres tsvector/GIN column (OR-joined terms so natural questions match).
      const result = await client.query<SqlChunkRow>(
        `SELECT c.id,
                c.resource_id,
                c.course_id,
                r.title,
                c.page_no,
                c.text,
                r.verification_status::text AS verification_status,
                ts_rank_cd(c.search_vector, q.tsq) AS tsv_score
         FROM chunks c
         INNER JOIN resources r ON r.id = c.resource_id
         CROSS JOIN (
           SELECT to_tsquery(
             'english',
             array_to_string(
               ARRAY(
                 SELECT lexeme
                 FROM unnest(tsvector_to_array(to_tsvector('english', $2))) AS lexeme
               ),
               ' | '
             )
           ) AS tsq
         ) q
         WHERE c.course_id = $1
           AND r.verification_status <> 'taken_down'
           AND q.tsq IS NOT NULL
           AND c.search_vector @@ q.tsq
         ORDER BY tsv_score DESC, c.page_no ASC
         LIMIT 30`,
        [courseUuid, question]
      );

      const candidates = result.rows.map((row) => ({
        id: row.id,
        resourceId: resourceKeyByUuid.get(row.resource_id) ?? row.resource_id,
        courseId: courseCode,
        title: row.title,
        pageNo: row.page_no,
        text: row.text,
        verificationStatus: row.verification_status,
        tsvScore: Number(row.tsv_score) || 0,
      }));

      return fuseHybridScores(candidates, question, {
        topK: 5,
        minScore: options?.minScore,
      });
    }

    const rows: QuestionEvalRow[] = [];
    let hitsAt1 = 0;
    let hitsAt3 = 0;
    let hitsAt5 = 0;
    let reciprocalRankSum = 0;
    let takenDownLeaks = 0;

    for (const item of EVAL_QUESTIONS) {
      const ranked = await runDbQuery(item.courseId, item.question);
      const leaked = ranked.some((r) => r.verificationStatus === "taken_down");
      if (leaked) takenDownLeaks += 1;

      const foundIndex = ranked.findIndex(
        (r) =>
          r.resourceId === item.expectedResourceId &&
          r.pageNo === item.expectedPageNo
      );
      const rank = foundIndex >= 0 ? foundIndex + 1 : null;
      if (rank === 1) hitsAt1 += 1;
      if (rank !== null && rank <= 3) hitsAt3 += 1;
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

    for (const courseCode of ["CSC101", "CSC204"] as const) {
      for (const question of OUT_OF_SCOPE_QUESTIONS) {
        const results = await runDbQuery(courseCode, question, {
          minScore: REFUSAL_SCORE_THRESHOLD,
        });
        if (results.length > 0) {
          outOfScopeFailures.push({
            question,
            courseId: courseCode,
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
  } finally {
    await client.query("ROLLBACK").catch(() => undefined);
    await client.end();
  }
}

async function main(): Promise<void> {
  const useDb = process.argv.includes("--db");
  if (useDb) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      console.error("DATABASE_URL is required for --db retrieval evaluation.");
      process.exitCode = 1;
      return;
    }
    const report = await evaluateRetrievalPostgres(connectionString);
    const passed = printReport(report, "PostgreSQL tsvector + GIN (rolled back)");
    if (!passed) process.exitCode = 1;
    return;
  }

  const report = evaluateRetrieval();
  const passed = printReport(report, "In-memory hybrid scorer");
  if (!passed) process.exitCode = 1;
}

if (require.main === module) {
  void main();
}
