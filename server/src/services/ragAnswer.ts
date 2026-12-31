import { createHash } from "node:crypto";
import type {
  Prisma,
  PrismaClient,
  VerificationStatus,
} from "../../generated/prisma/client.ts";
import { sanitizeTextForAi, type AiAdapter } from "../adapters/ai";
import {
  checkAndConsumeAiQuota,
  getRemainingAiQuota,
  readAiCache,
  refundAiQuota,
  writeAiCache,
} from "./aiQuota";
import { retrieveCourseChunks, type RetrievalMode } from "./retrieval";
import { buildSafeHighlights } from "./retrievalScoring";
import { normalizeQuestionKey } from "../utils/validation";

export const REFUSAL_MESSAGE = "These course files do not cover this question.";
export const DEFAULT_ASK_MIN_SCORE = 0.25;
export const DEFAULT_ASK_TOP_K = 6;
export const DEFAULT_DAILY_AI_LIMIT = 20;

export interface AskCitation {
  index: number;
  resourceId: string;
  title: string;
  pageNo: number;
  excerpt: string;
  verificationStatus?: VerificationStatus;
}

export interface AskCourseResponse {
  answer: string;
  refused: boolean;
  citations: AskCitation[];
  cached: boolean;
  aiAvailable: boolean;
  retrievalMode: RetrievalMode;
  remainingQuota?: number;
}

export class CourseNotFoundError extends Error {
  readonly status = 404;

  constructor(message = "Course not found") {
    super(message);
    this.name = "CourseNotFoundError";
  }
}

export class QuotaExceededError extends Error {
  readonly status = 429;
  readonly limit: number;
  readonly used: number;
  readonly remaining = 0;

  constructor(limit: number, used: number) {
    super(
      `Daily AI question limit reached (${used}/${limit}). Please try again tomorrow.`
    );
    this.name = "QuotaExceededError";
    this.limit = limit;
    this.used = used;
  }
}

export interface AskCourseDeps {
  prisma: PrismaClient;
  ai: AiAdapter;
  dailyLimit?: number;
  minScore?: number;
  topK?: number;
  detectPgvector?: () => Promise<boolean>;
}

export interface AskCourseInput {
  courseId: string;
  userId?: string;
  question: string;
}

function hashQuestionKey(normalizedQuestion: string): string {
  return createHash("sha256").update(normalizedQuestion).digest("hex");
}

function makeSnippet(text: string, query: string): string {
  const { snippet } = buildSafeHighlights(text, query, 220);
  if (snippet) return snippet;
  const compact = text.replace(/\s+/g, " ").trim();
  return compact.length <= 220 ? compact : `${compact.slice(0, 220)}…`;
}

/**
 * Answers a student's question grounded strictly in a single course's indexed
 * non-taken-down chunks. Cache hits never consume daily AI quota.
 */
export async function askCourse(
  deps: AskCourseDeps,
  input: AskCourseInput
): Promise<AskCourseResponse> {
  const {
    prisma,
    ai,
    dailyLimit = DEFAULT_DAILY_AI_LIMIT,
    minScore = DEFAULT_ASK_MIN_SCORE,
    topK = DEFAULT_ASK_TOP_K,
    detectPgvector,
  } = deps;

  const course = await prisma.course.findUnique({
    where: { id: input.courseId },
    select: {
      id: true,
      code: true,
      title: true,
      aiContentVersion: true,
    },
  });

  if (!course) {
    throw new CourseNotFoundError();
  }

  const normalizedQuestion = normalizeQuestionKey(input.question);
  const cacheKey = `ask:${course.id}:${hashQuestionKey(normalizedQuestion)}`;
  const contentVersion = String(course.aiContentVersion);

  const cached = await readAiCache<AskCourseResponse>(
    prisma,
    cacheKey,
    contentVersion
  );
  if (cached) {
    const remainingQuota = input.userId
      ? await getRemainingAiQuota(prisma, {
          userId: input.userId,
          feature: "ask",
          limit: dailyLimit,
        })
      : undefined;

    return {
      ...cached,
      cached: true,
      ...(remainingQuota !== undefined ? { remainingQuota } : {}),
    };
  }

  const retrieval = await retrieveCourseChunks(
    { prisma, ai, detectPgvector },
    {
      courseId: course.id,
      query: input.question,
      topK,
      minScore,
    }
  );

  // Defense-in-depth filtering against cross-course or taken_down chunks.
  const eligibleChunks = retrieval.chunks.filter(
    (chunk) =>
      chunk.courseId === course.id &&
      chunk.verificationStatus !== "taken_down"
  );

  if (eligibleChunks.length === 0) {
    return {
      answer: REFUSAL_MESSAGE,
      refused: true,
      citations: [],
      cached: false,
      aiAvailable: ai.isAvailable(),
      retrievalMode: retrieval.mode,
    };
  }

  const indexedChunks = eligibleChunks.map((chunk, idx) => ({
    index: idx + 1,
    resourceId: chunk.resourceId,
    title: chunk.title,
    pageNo: chunk.pageNo,
    text: sanitizeTextForAi(chunk.text),
    rawText: chunk.text,
    verificationStatus: chunk.verificationStatus as VerificationStatus,
  }));

  if (!ai.isAvailable()) {
    const topCitations: AskCitation[] = indexedChunks.slice(0, 3).map((chunk) => ({
      index: chunk.index,
      resourceId: chunk.resourceId,
      title: chunk.title,
      pageNo: chunk.pageNo,
      excerpt: makeSnippet(chunk.rawText, input.question),
      verificationStatus: chunk.verificationStatus,
    }));

    const lines = topCitations.map(
      (citation) =>
        `[${citation.index}] ${citation.title} (p. ${citation.pageNo}): ${citation.excerpt}`
    );

    return {
      answer: `AI generation is currently unavailable. Relevant course excerpts:\n${lines.join("\n")}`,
      refused: false,
      citations: topCitations,
      cached: false,
      aiAvailable: false,
      retrievalMode: retrieval.mode,
    };
  }

  let remainingQuota: number | undefined;
  if (input.userId) {
    const quota = await checkAndConsumeAiQuota(prisma, {
      userId: input.userId,
      feature: "ask",
      limit: dailyLimit,
    });

    if (!quota.allowed) {
      throw new QuotaExceededError(quota.limit, quota.used);
    }
    remainingQuota = quota.remaining;
  }

  let aiResult;
  try {
    aiResult = await ai.answerWithCitations({
      question: sanitizeTextForAi(input.question),
      courseCode: course.code,
      courseTitle: course.title,
      chunks: indexedChunks.map(({ index, resourceId, title, pageNo, text }) => ({
        index,
        resourceId,
        title,
        pageNo,
        text,
      })),
    });
  } catch (error) {
    if (input.userId) {
      await refundAiQuota(prisma, {
        userId: input.userId,
        feature: "ask",
      }).catch(() => undefined);
    }
    throw error;
  }

  const chunkByIndex = new Map(indexedChunks.map((chunk) => [chunk.index, chunk]));
  const validIndices = Array.from(
    new Set(
      aiResult.citedIndices.filter(
        (idx) => Number.isInteger(idx) && chunkByIndex.has(idx)
      )
    )
  );

  const trimmedAnswer = aiResult.answer.trim();
  if (aiResult.refused || validIndices.length === 0 || !trimmedAnswer) {
    if (input.userId) {
      try {
        await refundAiQuota(prisma, {
          userId: input.userId,
          feature: "ask",
        });
        if (remainingQuota !== undefined) {
          remainingQuota = Math.min(dailyLimit, remainingQuota + 1);
        }
      } catch {
        // Best-effort refund; do not mask refusal response.
      }
    }
    return {
      answer: REFUSAL_MESSAGE,
      refused: true,
      citations: [],
      cached: false,
      aiAvailable: true,
      retrievalMode: retrieval.mode,
      ...(remainingQuota !== undefined ? { remainingQuota } : {}),
    };
  }

  const citations: AskCitation[] = validIndices.map((idx) => {
    const chunk = chunkByIndex.get(idx)!;
    return {
      index: chunk.index,
      resourceId: chunk.resourceId,
      title: chunk.title,
      pageNo: chunk.pageNo,
      excerpt: makeSnippet(chunk.rawText, input.question),
      verificationStatus: chunk.verificationStatus,
    };
  });

  const cachePayload: AskCourseResponse = {
    answer: trimmedAnswer,
    refused: false,
    citations,
    cached: false,
    aiAvailable: true,
    retrievalMode: retrieval.mode,
  };

  await writeAiCache(prisma, {
    cacheKey,
    feature: "ask",
    courseId: course.id,
    contentVersion,
    response: cachePayload as unknown as Prisma.InputJsonValue,
  });

  return {
    ...cachePayload,
    ...(remainingQuota !== undefined ? { remainingQuota } : {}),
  };
}
