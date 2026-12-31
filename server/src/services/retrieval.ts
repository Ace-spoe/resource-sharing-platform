import type { PrismaClient } from "../../generated/prisma/client.ts";
import type { AiAdapter } from "../adapters/ai";
import {
  cosineSimilarity,
  fuseHybridScores,
  type ScoredResult,
  type ScoringCandidate,
} from "./retrievalScoring";

export type RetrievalMode =
  | "hybrid_pgvector"
  | "hybrid_floats"
  | "tsvector_keyword";

export interface RetrieveCourseChunksDeps {
  prisma: PrismaClient;
  ai?: AiAdapter;
  detectPgvector?: () => Promise<boolean>;
}

export interface RetrieveCourseChunksInput {
  courseId: string;
  query: string;
  topK?: number;
  minScore?: number;
}

export interface RetrieveCourseChunksResult {
  mode: RetrievalMode;
  chunks: ScoredResult<ScoringCandidate>[];
}

interface RawChunkRow {
  id: string;
  resourceId: string;
  courseId: string;
  title: string;
  pageNo: number;
  text: string;
  verificationStatus: string;
  vectorScore: number | null;
  tsvScore: number | null;
}

interface RawTsvRow {
  id: string;
  tsvScore: number | null;
}

const vectorColumnCache = new WeakMap<object, boolean>();

function isValidVector(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((entry) => typeof entry === "number" && Number.isFinite(entry))
  );
}

function formatVectorLiteral(vector: number[]): string {
  return `[${vector.join(",")}]`;
}

async function detectPgvectorColumn(
  deps: RetrieveCourseChunksDeps
): Promise<boolean> {
  if (deps.detectPgvector) {
    try {
      return Boolean(await deps.detectPgvector());
    } catch {
      return false;
    }
  }

  const cached = vectorColumnCache.get(deps.prisma as object);
  if (cached !== undefined) {
    return cached;
  }

  if (typeof deps.prisma.$queryRaw !== "function") {
    vectorColumnCache.set(deps.prisma as object, false);
    return false;
  }

  try {
    const rows = await deps.prisma.$queryRaw<Array<{ ok: number }>>`
      SELECT 1 AS ok
      FROM information_schema.columns
      WHERE table_schema = current_schema()
        AND table_name = 'chunks'
        AND column_name = 'embedding'
      LIMIT 1
    `;
    const exists = Array.isArray(rows) && rows.length > 0;
    vectorColumnCache.set(deps.prisma as object, exists);
    return exists;
  } catch {
    vectorColumnCache.set(deps.prisma as object, false);
    return false;
  }
}

async function tryEmbedQuery(
  ai: AiAdapter | undefined,
  query: string
): Promise<number[] | null> {
  if (!ai?.isAvailable()) {
    return null;
  }
  try {
    const vectors = await ai.embedTexts([query]);
    const first = vectors[0];
    return isValidVector(first) ? first : null;
  } catch {
    return null;
  }
}

async function tryFetchTsvScores(
  prisma: PrismaClient,
  courseId: string,
  query: string
): Promise<Map<string, number>> {
  const scores = new Map<string, number>();
  if (typeof prisma.$queryRaw !== "function") {
    return scores;
  }

  try {
    const rows = await prisma.$queryRaw<RawTsvRow[]>`
      SELECT
        c.id,
        ts_rank_cd(c.search_vector, websearch_to_tsquery('english', ${query}))::float8 AS "tsvScore"
      FROM chunks c
      INNER JOIN resources r ON r.id = c.resource_id
      WHERE c.course_id = ${courseId}::uuid
        AND r.verification_status <> 'taken_down'
        AND c.search_vector IS NOT NULL
        AND c.search_vector @@ websearch_to_tsquery('english', ${query})
      ORDER BY "tsvScore" DESC
      LIMIT 60
    `;

    if (Array.isArray(rows)) {
      for (const row of rows) {
        if (
          typeof row.id === "string" &&
          typeof row.tsvScore === "number" &&
          Number.isFinite(row.tsvScore) &&
          row.tsvScore > 0
        ) {
          scores.set(row.id, row.tsvScore);
        }
      }
    }
  } catch {
    // Gracefully ignore when tsvector column or raw SQL isn't available.
  }
  return scores;
}

/**
 * Retrieves and ranks course chunks using hybrid pgvector, float cosine
 * similarity, or tsvector/lexical fallback. Always enforces courseId isolation
 * and strictly excludes taken_down resources.
 */
export async function retrieveCourseChunks(
  deps: RetrieveCourseChunksDeps,
  input: RetrieveCourseChunksInput
): Promise<RetrieveCourseChunksResult> {
  const { prisma, ai } = deps;
  const trimmedQuery = input.query.trim();
  const topK = input.topK ?? 6;
  const minScore = input.minScore ?? 0;

  if (!trimmedQuery) {
    return { mode: "tsvector_keyword", chunks: [] };
  }

  const queryVector = await tryEmbedQuery(ai, trimmedQuery);

  if (queryVector) {
    const hasPgvector = await detectPgvectorColumn(deps);
    if (hasPgvector) {
      try {
        const vectorLiteral = formatVectorLiteral(queryVector);
        const rows = await prisma.$queryRaw<RawChunkRow[]>`
          SELECT
            c.id,
            c.resource_id AS "resourceId",
            c.course_id AS "courseId",
            r.title,
            c.page_no AS "pageNo",
            c.text,
            r.verification_status AS "verificationStatus",
            (1 - (c.embedding <=> ${vectorLiteral}::vector))::float8 AS "vectorScore",
            CASE
              WHEN c.search_vector IS NOT NULL AND ${trimmedQuery} <> ''
                THEN ts_rank_cd(c.search_vector, websearch_to_tsquery('english', ${trimmedQuery}))::float8
              ELSE 0
            END AS "tsvScore"
          FROM chunks c
          INNER JOIN resources r ON r.id = c.resource_id
          WHERE c.course_id = ${input.courseId}::uuid
            AND r.verification_status <> 'taken_down'
            AND c.embedding IS NOT NULL
          ORDER BY c.embedding <=> ${vectorLiteral}::vector ASC
          LIMIT 40
        `;

        const candidates: ScoringCandidate[] = (Array.isArray(rows) ? rows : [])
          .filter(
            (row) =>
              row.courseId === input.courseId &&
              row.verificationStatus !== "taken_down"
          )
          .map((row) => ({
            id: row.id,
            resourceId: row.resourceId,
            courseId: row.courseId,
            title: row.title,
            pageNo: row.pageNo,
            text: row.text,
            verificationStatus: row.verificationStatus,
            vectorScore:
              typeof row.vectorScore === "number" && Number.isFinite(row.vectorScore)
                ? Math.max(0, row.vectorScore)
                : 0,
            tsvScore:
              typeof row.tsvScore === "number" && Number.isFinite(row.tsvScore)
                ? Math.max(0, row.tsvScore)
                : 0,
          }));

        return {
          mode: "hybrid_pgvector",
          chunks: fuseHybridScores(candidates, trimmedQuery, { topK, minScore }),
        };
      } catch {
        // Fall through to hybrid_floats / tsvector_keyword.
      }
    }
  }

  const [chunkRows, tsvScores] = await Promise.all([
    prisma.chunk.findMany({
      where: {
        courseId: input.courseId,
        resource: { verificationStatus: { not: "taken_down" } },
      },
      select: {
        id: true,
        resourceId: true,
        courseId: true,
        pageNo: true,
        text: true,
        embeddingFloats: true,
        resource: {
          select: {
            title: true,
            verificationStatus: true,
          },
        },
      },
    }),
    tryFetchTsvScores(prisma, input.courseId, trimmedQuery),
  ]);

  let usedFloatVectors = false;
  const candidates: ScoringCandidate[] = [];

  for (const row of chunkRows) {
    // Defense-in-depth isolation and takedown filtering.
    if (
      row.courseId !== input.courseId ||
      !row.resource ||
      row.resource.verificationStatus === "taken_down"
    ) {
      continue;
    }

    let vectorScore = 0;
    if (
      queryVector &&
      Array.isArray(row.embeddingFloats) &&
      row.embeddingFloats.length === queryVector.length
    ) {
      const sim = cosineSimilarity(queryVector, row.embeddingFloats);
      vectorScore = sim > 0 ? sim : 0;
      usedFloatVectors = true;
    }

    candidates.push({
      id: row.id,
      resourceId: row.resourceId,
      courseId: row.courseId,
      title: row.resource.title,
      pageNo: row.pageNo,
      text: row.text,
      verificationStatus: row.resource.verificationStatus,
      vectorScore,
      tsvScore: tsvScores.get(row.id) ?? 0,
    });
  }

  const mode: RetrievalMode = usedFloatVectors
    ? "hybrid_floats"
    : "tsvector_keyword";

  return {
    mode,
    chunks: fuseHybridScores(candidates, trimmedQuery, { topK, minScore }),
  };
}
