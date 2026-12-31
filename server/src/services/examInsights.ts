import { createHash } from "node:crypto";
import type {
  Prisma,
  PrismaClient,
  VerificationStatus,
} from "../../generated/prisma/client.ts";
import { sanitizeTextForAi, type AiAdapter } from "../adapters/ai";
import { readAiCache, writeAiCache } from "./aiQuota";
import { normalizeQuestionKey, slugifyTopic } from "../utils/validation";

const MAX_EXCERPT_CHARS = 220;

export interface InsightSourceRef {
  questionId: string;
  resourceId: string;
  title: string;
  pageNo: number;
  academicYear?: string | null;
  questionNumber?: string | null;
  excerpt: string;
  approved: boolean;
  verificationStatus: VerificationStatus;
}

export interface CourseTopicInsight {
  topicId: string;
  name: string;
  slug: string;
  approved: boolean;
  questionCount: number;
  byYear: Record<string, number>;
  sources: InsightSourceRef[];
}

export interface CourseInsightsData {
  courseId: string;
  courseCode: string;
  courseTitle: string;
  years: string[];
  totalQuestions: number;
  topics: CourseTopicInsight[];
  cached?: boolean;
}

export interface ExtractTopicsDeps {
  prisma: PrismaClient;
  ai: AiAdapter;
}

export interface ExtractTopicsResult {
  status: "completed" | "skipped";
  extractedCount: number;
}

function hashNormalizedText(normalized: string): string {
  return createHash("sha256").update(normalized).digest("hex");
}

function makeExcerpt(text: string, maxChars = MAX_EXCERPT_CHARS): string {
  const compact = text.replace(/\s+/g, " ").trim();
  if (compact.length <= maxChars) return compact;
  const sliced = compact.slice(0, maxChars);
  const lastSpace = sliced.lastIndexOf(" ");
  const cutoff = lastSpace > maxChars / 2 ? lastSpace : maxChars;
  return `${sliced.slice(0, cutoff)}…`;
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}

/**
 * Extracts exam questions and topics from a past_exam resource idempotently.
 * Retries never duplicate topics or questions, and Course.aiContentVersion is
 * bumped only when at least one new question is created.
 */
export async function extractTopicsForResource(
  deps: ExtractTopicsDeps,
  resourceId: string
): Promise<ExtractTopicsResult> {
  const { prisma, ai } = deps;

  if (!ai.isAvailable()) {
    return { status: "skipped", extractedCount: 0 };
  }

  const resource = await prisma.resource.findUnique({
    where: { id: resourceId },
    select: {
      id: true,
      courseId: true,
      resourceType: true,
      academicYear: true,
      verificationStatus: true,
      course: { select: { code: true, title: true } },
    },
  });

  if (
    !resource ||
    resource.verificationStatus === "taken_down" ||
    resource.resourceType !== "past_exam"
  ) {
    return { status: "skipped", extractedCount: 0 };
  }

  const pages = await prisma.resourcePage.findMany({
    where: { resourceId: resource.id },
    orderBy: { pageNo: "asc" },
    select: { pageNo: true, text: true },
  });

  const nonEmptyPages = pages.filter((page) => page.text.trim().length > 0);
  if (nonEmptyPages.length === 0) {
    return { status: "completed", extractedCount: 0 };
  }

  const existingTopicRows = await prisma.topic.findMany({
    where: { courseId: resource.courseId },
    select: { id: true, name: true, slug: true },
  });

  const topicBySlug = new Map<string, { id: string; name: string }>();
  const existingTopics: string[] = [];
  for (const row of existingTopicRows) {
    topicBySlug.set(row.slug, { id: row.id, name: row.name });
    existingTopics.push(row.name);
  }

  let extractedCount = 0;

  for (const page of nonEmptyPages) {
    const sanitizedText = sanitizeTextForAi(page.text);
    if (!sanitizedText) continue;

    const extracted = await ai.extractExamQuestions({
      text: sanitizedText,
      pageNo: page.pageNo,
      courseCode: resource.course.code,
      courseTitle: resource.course.title,
      existingTopics: [...existingTopics],
    });

    for (const item of extracted) {
      const cleanText = sanitizeTextForAi(item.text).trim();
      if (!cleanText) continue;

      const normalizedText = normalizeQuestionKey(cleanText);
      if (!normalizedText) continue;

      const contentHash = hashNormalizedText(normalizedText);
      const rawTopicName = sanitizeTextForAi(item.topicName ?? "").trim() || "General";
      const slug = slugifyTopic(rawTopicName) || "general";

      let topic = topicBySlug.get(slug);
      if (!topic) {
        const upserted = await prisma.topic.upsert({
          where: {
            courseId_slug: { courseId: resource.courseId, slug },
          },
          create: {
            courseId: resource.courseId,
            name: rawTopicName,
            slug,
            approved: false,
          },
          update: {},
          select: { id: true, name: true, slug: true },
        });
        topic = { id: upserted.id, name: upserted.name };
        topicBySlug.set(slug, topic);
        existingTopics.push(upserted.name);
      }

      const existingQuestion = await prisma.question.findUnique({
        where: {
          resourceId_pageNo_contentHash: {
            resourceId: resource.id,
            pageNo: page.pageNo,
            contentHash,
          },
        },
        select: { id: true },
      });

      if (existingQuestion) {
        continue;
      }

      const questionNumber =
        typeof item.questionNumber === "string" && item.questionNumber.trim()
          ? sanitizeTextForAi(item.questionNumber).slice(0, 40)
          : null;

      try {
        await prisma.question.create({
          data: {
            courseId: resource.courseId,
            resourceId: resource.id,
            topicId: topic.id,
            pageNo: page.pageNo,
            questionNumber,
            text: cleanText,
            contentHash,
            academicYear: resource.academicYear ?? null,
            approved: false,
          },
        });
        extractedCount += 1;
      } catch (error) {
        // Ignore concurrent duplicate inserts for idempotency.
        if (!isUniqueConstraintError(error)) {
          throw error;
        }
      }
    }
  }

  if (extractedCount > 0) {
    await prisma.course.update({
      where: { id: resource.courseId },
      data: { aiContentVersion: { increment: 1 } },
    });
  }

  return { status: "completed", extractedCount };
}

/**
 * Returns aggregated exam topic insights for a course using generate-once caching
 * keyed by Course.aiContentVersion. Strictly excludes taken_down resources.
 */
export async function getCourseInsights(
  prisma: PrismaClient,
  courseId: string
): Promise<CourseInsightsData | null> {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: {
      id: true,
      code: true,
      title: true,
      aiContentVersion: true,
    },
  });

  if (!course) {
    return null;
  }

  const cacheKey = `insights:${course.id}`;
  const contentVersion = String(course.aiContentVersion);

  const cached = await readAiCache<CourseInsightsData>(
    prisma,
    cacheKey,
    contentVersion
  );
  if (cached) {
    return { ...cached, cached: true };
  }

  const questions = await prisma.question.findMany({
    where: {
      courseId: course.id,
      resource: { verificationStatus: { not: "taken_down" } },
    },
    select: {
      id: true,
      resourceId: true,
      pageNo: true,
      questionNumber: true,
      text: true,
      academicYear: true,
      approved: true,
      topic: {
        select: {
          id: true,
          name: true,
          slug: true,
          approved: true,
        },
      },
      resource: {
        select: {
          id: true,
          title: true,
          academicYear: true,
          verificationStatus: true,
        },
      },
    },
    orderBy: [{ pageNo: "asc" }, { id: "asc" }],
  });

  const topicMap = new Map<string, CourseTopicInsight>();
  const yearsSet = new Set<string>();
  let totalQuestions = 0;

  for (const question of questions) {
    // Defense-in-depth exclusion of taken_down resources.
    if (
      !question.resource ||
      question.resource.verificationStatus === "taken_down"
    ) {
      continue;
    }
    if (!question.topic) {
      continue;
    }

    const year = question.resource.academicYear ?? question.academicYear ?? null;
    if (year && year.trim()) {
      yearsSet.add(year.trim());
    }

    let entry = topicMap.get(question.topic.id);
    if (!entry) {
      entry = {
        topicId: question.topic.id,
        name: question.topic.name,
        slug: question.topic.slug,
        approved: Boolean(question.topic.approved),
        questionCount: 0,
        byYear: {},
        sources: [],
      };
      topicMap.set(question.topic.id, entry);
    }

    entry.questionCount += 1;
    totalQuestions += 1;

    if (year && year.trim()) {
      const cleanYear = year.trim();
      entry.byYear[cleanYear] = (entry.byYear[cleanYear] ?? 0) + 1;
    }

    entry.sources.push({
      questionId: question.id,
      resourceId: question.resourceId,
      title: question.resource.title,
      pageNo: question.pageNo,
      academicYear: year && year.trim() ? year.trim() : null,
      questionNumber: question.questionNumber ?? null,
      excerpt: makeExcerpt(question.text),
      approved: Boolean(question.approved),
      verificationStatus: question.resource.verificationStatus,
    });
  }

  const topics = Array.from(topicMap.values()).sort((a, b) => {
    if (b.questionCount !== a.questionCount) {
      return b.questionCount - a.questionCount;
    }
    return a.name.localeCompare(b.name);
  });

  const years = Array.from(yearsSet).sort((a, b) => b.localeCompare(a));

  const payload: CourseInsightsData = {
    courseId: course.id,
    courseCode: course.code,
    courseTitle: course.title,
    years,
    totalQuestions,
    topics,
    cached: false,
  };

  await writeAiCache(prisma, {
    cacheKey,
    feature: "insights",
    courseId: course.id,
    contentVersion,
    response: payload as unknown as Prisma.InputJsonValue,
  });

  return payload;
}
