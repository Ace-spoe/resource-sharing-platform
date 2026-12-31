import { Router, type RequestHandler } from "express";
import { sanitizeTextForAi, type AiAdapter } from "../adapters/ai";
import { env } from "../config/env";
import type { PrismaClient } from "../db/prisma";
import { createAuthMiddleware } from "../middleware/auth.middleware";
import { createRequireVerified } from "../middleware/requireVerified";
import upload from "../middleware/upload";
import {
  EXAM_TYPES,
  RESOURCE_TYPES,
  SEMESTERS,
  type ExamType,
  type ResourceType,
  type Semester,
} from "../utils/validation";
import { checkAndConsumeAiQuota, refundAiQuota } from "./aiQuota";
import {
  defaultUnpdfExtractor,
  MAX_OCR_PDF_BYTES,
  type PdfTextExtractor,
} from "./textExtraction";

const MAX_SUGGEST_SAMPLE_CHARS = 3_000;
const MAX_SUGGEST_PAGES = 2;
const MAX_SUGGEST_TAGS = 5;
const MAX_TAG_LENGTH = 40;
const DEFAULT_RATE_LIMIT_MAX = 10;
const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;
const MAX_RATE_LIMIT_ENTRIES = 5_000;

export interface SmartUploadDeps {
  prisma: PrismaClient;
  ai: AiAdapter;
  dailyLimit?: number;
  pdfTextExtractor?: PdfTextExtractor;
}

export interface SmartUploadInput {
  userId: string;
  buffer: Buffer;
  mimeType: string;
  originalFilename: string;
}

export interface SuggestMetadataResult {
  suggested: boolean;
  fallbackReason?: string;
  title?: string;
  courseId?: string | null;
  courseCode?: string | null;
  academicYear?: string | null;
  semester?: Semester | null;
  resourceType?: ResourceType | null;
  examType?: ExamType | null;
  tags: string[];
  remainingQuota?: number;
}

export interface SmartUploadRouterDeps extends SmartUploadDeps {
  jwtSecret?: string;
  rateLimitMax?: number;
  rateLimitWindowMs?: number;
}

function normalizeOptionalEnum<T extends string>(
  value: unknown,
  allowed: readonly T[]
): T | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  return allowed.includes(normalized as T) ? (normalized as T) : null;
}

function sanitizeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const tags: string[] = [];

  for (const entry of raw) {
    if (typeof entry !== "string") continue;
    const tag = sanitizeTextForAi(entry)
      .toLowerCase()
      .slice(0, MAX_TAG_LENGTH)
      .trim();
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
    if (tags.length >= MAX_SUGGEST_TAGS) break;
  }

  return tags;
}

function isPdfInput(mimeType: string, filename: string): boolean {
  const mime = mimeType.trim().toLowerCase();
  if (mime === "application/pdf") return true;
  return filename.trim().toLowerCase().endsWith(".pdf");
}

async function extractShortSample(
  input: SmartUploadInput,
  ai: AiAdapter,
  pdfTextExtractor?: PdfTextExtractor
): Promise<string> {
  if (!isPdfInput(input.mimeType, input.originalFilename)) {
    return "";
  }

  const extractor = pdfTextExtractor ?? defaultUnpdfExtractor;
  let pages: string[] = [];

  try {
    pages = await extractor(input.buffer);
  } catch {
    pages = [];
  }

  const sample = pages
    .slice(0, MAX_SUGGEST_PAGES)
    .map((p) => p.trim())
    .filter(Boolean)
    .join("\n\n")
    .slice(0, MAX_SUGGEST_SAMPLE_CHARS);

  if (sample) {
    return sample;
  }

  if (ai.isAvailable() && input.buffer.byteLength <= MAX_OCR_PDF_BYTES) {
    try {
      const ocr = await ai.extractTextFromImage({
        buffer: input.buffer,
        mimeType: "application/pdf",
        pageNo: 1,
      });
      return ocr.text.trim().slice(0, MAX_SUGGEST_SAMPLE_CHARS);
    } catch {
      return "";
    }
  }

  return "";
}

/**
 * Generates catalog metadata suggestions for a file upload draft.
 * Always falls back gracefully (never throws on AI unavailability or quota limits).
 */
export async function suggestResourceMetadataService(
  deps: SmartUploadDeps,
  input: SmartUploadInput
): Promise<SuggestMetadataResult> {
  const { prisma, ai } = deps;

  if (!ai.isAvailable()) {
    return {
      suggested: false,
      fallbackReason: "ai_unavailable",
      tags: [],
    };
  }

  const limit = deps.dailyLimit ?? env.aiDailyLimitPerUser;
  const quotaNow = new Date();
  const quota = await checkAndConsumeAiQuota(prisma, {
    userId: input.userId,
    feature: "suggest",
    limit,
    now: quotaNow,
  });

  if (!quota.allowed) {
    return {
      suggested: false,
      fallbackReason: "quota_exceeded",
      tags: [],
      remainingQuota: 0,
    };
  }

  try {
    const sample = await extractShortSample(input, ai, deps.pdfTextExtractor);
    const courses = await prisma.course.findMany({
      select: { id: true, code: true, title: true },
      orderBy: { code: "asc" },
    });

    const courseById = new Map(courses.map((course) => [course.id, course]));

    const suggestion = await ai.suggestResourceMetadata({
      filename: sanitizeTextForAi(input.originalFilename),
      textSample: sanitizeTextForAi(sample).slice(0, MAX_SUGGEST_SAMPLE_CHARS),
      courses,
    });

    const matchedCourse =
      typeof suggestion.courseId === "string"
        ? (courseById.get(suggestion.courseId) ?? null)
        : null;

    const title =
      typeof suggestion.title === "string" && suggestion.title.trim()
        ? sanitizeTextForAi(suggestion.title).slice(0, 200)
        : undefined;

    const academicYear =
      typeof suggestion.academicYear === "string" &&
      suggestion.academicYear.trim()
        ? sanitizeTextForAi(suggestion.academicYear).slice(0, 20)
        : null;

    const semester = normalizeOptionalEnum(suggestion.semester, SEMESTERS);
    const resourceType = normalizeOptionalEnum(
      suggestion.resourceType,
      RESOURCE_TYPES
    );
    const examType = normalizeOptionalEnum(suggestion.examType, EXAM_TYPES);
    const tags = sanitizeTags(suggestion.tags);

    const hasUsefulSuggestion = Boolean(
      title ||
        matchedCourse ||
        academicYear ||
        semester ||
        resourceType ||
        examType ||
        tags.length > 0
    );

    if (!hasUsefulSuggestion) {
      await refundAiQuota(prisma, {
        userId: input.userId,
        feature: "suggest",
        now: quotaNow,
      }).catch(() => undefined);
      return {
        suggested: false,
        fallbackReason: "ai_error",
        tags: [],
        remainingQuota: Math.min(limit, quota.remaining + 1),
      };
    }

    return {
      suggested: true,
      ...(title ? { title } : {}),
      courseId: matchedCourse?.id ?? null,
      courseCode: matchedCourse?.code ?? null,
      academicYear,
      semester,
      resourceType,
      examType,
      tags,
      remainingQuota: quota.remaining,
    };
  } catch {
    await refundAiQuota(prisma, {
      userId: input.userId,
      feature: "suggest",
      now: quotaNow,
    }).catch(() => undefined);
    return {
      suggested: false,
      fallbackReason: "ai_error",
      tags: [],
      remainingQuota: Math.min(limit, quota.remaining + 1),
    };
  }
}

function createPerUserRateLimiter(
  maxRequests: number,
  windowMs: number
): RequestHandler {
  const buckets = new Map<string, number[]>();

  return (req, res, next) => {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ success: false, message: "Not authenticated" });
      return;
    }

    const now = Date.now();
    const cutoff = now - windowMs;

    if (buckets.size > MAX_RATE_LIMIT_ENTRIES) {
      for (const [key, timestamps] of buckets) {
        const active = timestamps.filter((ts) => ts > cutoff);
        if (active.length === 0) {
          buckets.delete(key);
        } else {
          buckets.set(key, active);
        }
      }
    }

    const existing = buckets.get(userId) ?? [];
    const active = existing.filter((ts) => ts > cutoff);

    if (active.length >= maxRequests) {
      res.status(429).json({
        success: false,
        message: "Too many suggestion requests. Please try again shortly.",
      });
      return;
    }

    active.push(now);
    buckets.set(userId, active);
    next();
  };
}

export function createSmartUploadRouter(deps: SmartUploadRouterDeps): Router {
  const authMiddleware = createAuthMiddleware(
    () => deps.jwtSecret ?? env.jwtSecret
  );
  const requireVerified = createRequireVerified(deps.prisma);
  const rateLimiter = createPerUserRateLimiter(
    deps.rateLimitMax ?? DEFAULT_RATE_LIMIT_MAX,
    deps.rateLimitWindowMs ?? DEFAULT_RATE_LIMIT_WINDOW_MS
  );

  const router = Router();

  router.post(
    "/suggest",
    authMiddleware,
    requireVerified,
    rateLimiter,
    upload.single("file"),
    async (req, res, next) => {
      try {
        if (!req.user) {
          res.status(401).json({ success: false, message: "Not authenticated" });
          return;
        }

        const file = req.file;
        if (!file) {
          res.status(400).json({
            success: false,
            message: "A file is required for metadata suggestions.",
          });
          return;
        }

        const noPiiConfirmed =
          req.body?.noPiiConfirmed === "true" ||
          req.body?.noPiiConfirmed === true;
        if (!noPiiConfirmed) {
          res.status(400).json({
            success: false,
            message:
              "Please confirm the file contains no personal data before using smart suggestions.",
          });
          return;
        }

        const data = await suggestResourceMetadataService(
          {
            prisma: deps.prisma,
            ai: deps.ai,
            dailyLimit: deps.dailyLimit,
            pdfTextExtractor: deps.pdfTextExtractor,
          },
          {
            userId: req.user.id,
            buffer: file.buffer,
            mimeType: file.mimetype,
            originalFilename: file.originalname,
          }
        );

        res.status(200).json({
          success: true,
          message: data.suggested
            ? "Metadata suggestions generated."
            : "Falling back to manual upload metadata.",
          data,
        });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}
