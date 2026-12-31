import { createHash } from "node:crypto";
import { Router } from "express";
import type { Prisma, PrismaClient } from "../../generated/prisma/client.ts";
import type { AiAdapter } from "../adapters/ai";
import { env } from "../config/env";
import { createAuthMiddleware } from "../middleware/auth.middleware";
import { requireRole } from "../middleware/requireRole";
import { createRequireVerified } from "../middleware/requireVerified";
import { getCourseInsights } from "../services/examInsights";
import { enqueueJob } from "../services/jobQueue";
import {
  askCourse,
  CourseNotFoundError,
  QuotaExceededError,
} from "../services/ragAnswer";
import { chunkPageText } from "../services/retrievalScoring";
import {
  buildScopedResourceWhere,
  canModerateCourse,
  getModeratorScopes,
  type ModeratorScopes,
} from "../utils/moderationAuth";
import {
  isValidUuid,
  normalizeQuestionKey,
  slugifyTopic,
} from "../utils/validation";

const MIN_QUESTION_LENGTH = 3;
const MAX_QUESTION_LENGTH = 500;
const MAX_REVIEW_NOTE_LENGTH = 500;
const MAX_TOPIC_NAME_LENGTH = 120;
const MAX_QUESTION_TEXT_LENGTH = 4000;

export interface CourseIntelligenceRouterDeps {
  prisma: PrismaClient;
  ai: AiAdapter;
  jwtSecret?: string;
  dailyLimit?: number;
  detectPgvector?: () => Promise<boolean>;
}

export interface ModerationIntelligenceRouterDeps {
  prisma: PrismaClient;
  jwtSecret?: string;
}

function getParamId(params: object, key = "id"): string {
  const value = (params as Record<string, string | string[] | undefined>)[key];
  return typeof value === "string" ? value : "";
}

function buildScopedCourseWhere(
  scopes: Pick<ModeratorScopes, "departmentIds" | "courseIds">
): Prisma.CourseWhereInput {
  const conditions: Prisma.CourseWhereInput[] = [];

  if (scopes.courseIds.length > 0) {
    conditions.push({ id: { in: scopes.courseIds } });
  }

  if (scopes.departmentIds.length > 0) {
    conditions.push({
      departments: {
        some: {
          departmentId: { in: scopes.departmentIds },
        },
      },
    });
  }

  if (conditions.length === 0) {
    return { id: { in: [] } };
  }

  return conditions.length === 1 ? conditions[0] : { OR: conditions };
}

function hashQuestionText(text: string): string {
  return createHash("sha256").update(normalizeQuestionKey(text)).digest("hex");
}

export function createCourseIntelligenceRouter(
  deps: CourseIntelligenceRouterDeps
): Router {
  const { prisma, ai, dailyLimit, detectPgvector } = deps;
  const authMiddleware = createAuthMiddleware(
    () => deps.jwtSecret ?? env.jwtSecret
  );
  const requireVerified = createRequireVerified(prisma);
  const router = Router();

  router.get("/:id/insights", async (req, res, next) => {
    try {
      const courseId = getParamId(req.params);
      if (!isValidUuid(courseId)) {
        res.status(400).json({
          success: false,
          message: "Invalid course id",
        });
        return;
      }

      const data = await getCourseInsights(prisma, courseId);
      if (!data) {
        res.status(404).json({
          success: false,
          message: "Course not found",
        });
        return;
      }

      res.json({
        success: true,
        data,
      });
    } catch (error) {
      next(error);
    }
  });

  router.post(
    "/:id/ask",
    authMiddleware,
    requireVerified,
    async (req, res, next) => {
      try {
        if (!req.user) {
          res.status(401).json({ success: false, message: "Not authenticated" });
          return;
        }

        const courseId = getParamId(req.params);
        if (!isValidUuid(courseId)) {
          res.status(400).json({
            success: false,
            message: "Invalid course id",
          });
          return;
        }

        const { question } = (req.body ?? {}) as { question?: unknown };
        if (typeof question !== "string") {
          res.status(400).json({
            success: false,
            message: "question must be a string",
          });
          return;
        }

        const trimmedQuestion = question.trim();
        if (
          trimmedQuestion.length < MIN_QUESTION_LENGTH ||
          trimmedQuestion.length > MAX_QUESTION_LENGTH
        ) {
          res.status(400).json({
            success: false,
            message: `question must be between ${MIN_QUESTION_LENGTH} and ${MAX_QUESTION_LENGTH} characters`,
          });
          return;
        }

        const data = await askCourse(
          {
            prisma,
            ai,
            dailyLimit: dailyLimit ?? env.aiDailyLimitPerUser,
            detectPgvector,
          },
          {
            courseId,
            userId: req.user.id,
            question: trimmedQuestion,
          }
        );

        res.json({
          success: true,
          data,
        });
      } catch (error) {
        if (error instanceof CourseNotFoundError) {
          res.status(404).json({
            success: false,
            message: error.message,
          });
          return;
        }
        if (error instanceof QuotaExceededError) {
          res.status(429).json({
            success: false,
            message: error.message,
            data: {
              limit: error.limit,
              used: error.used,
              remaining: error.remaining,
            },
          });
          return;
        }
        next(error);
      }
    }
  );

  return router;
}

export function createModerationIntelligenceRouter(
  deps: ModerationIntelligenceRouterDeps
): Router {
  const { prisma } = deps;
  const authMiddleware = createAuthMiddleware(
    () => deps.jwtSecret ?? env.jwtSecret
  );
  const router = Router();

  router.get(
    "/ocr-pages",
    authMiddleware,
    requireRole("moderator", "admin"),
    async (req, res, next) => {
      try {
        if (!req.user) {
          res.status(401).json({ success: false, message: "Not authenticated" });
          return;
        }

        const includeAll = String(req.query.all ?? "").toLowerCase() === "true";
        const isAdmin = req.user.role === "admin";
        const scopes = isAdmin
          ? null
          : await getModeratorScopes(prisma, req.user.id);

        const resourceWhere: Prisma.ResourceWhereInput = isAdmin
          ? { verificationStatus: { not: "taken_down" } }
          : {
              verificationStatus: { not: "taken_down" },
              AND: [buildScopedResourceWhere(scopes!)],
            };

        const pages = await prisma.resourcePage.findMany({
          where: {
            ...(includeAll ? {} : { needsReview: true }),
            resource: resourceWhere,
          },
          select: {
            id: true,
            resourceId: true,
            pageNo: true,
            text: true,
            extractionMethod: true,
            ocrConfidence: true,
            needsReview: true,
            reviewNote: true,
            updatedAt: true,
            resource: {
              select: {
                id: true,
                title: true,
                courseId: true,
                verificationStatus: true,
                course: { select: { id: true, code: true, title: true } },
              },
            },
          },
          orderBy: [{ updatedAt: "desc" }, { pageNo: "asc" }],
          take: 100,
        });

        const data = pages.filter(
          (page) => page.resource.verificationStatus !== "taken_down"
        );

        res.json({
          success: true,
          data,
        });
      } catch (error) {
        next(error);
      }
    }
  );

  router.patch(
    "/ocr-pages/:id",
    authMiddleware,
    requireRole("moderator", "admin"),
    async (req, res, next) => {
      try {
        if (!req.user) {
          res.status(401).json({ success: false, message: "Not authenticated" });
          return;
        }

        const pageId = getParamId(req.params);
        if (!isValidUuid(pageId)) {
          res.status(400).json({
            success: false,
            message: "Invalid OCR page id",
          });
          return;
        }

        const body = (req.body ?? {}) as {
          text?: unknown;
          needsReview?: unknown;
          reviewNote?: unknown;
        };

        if (body.text !== undefined && typeof body.text !== "string") {
          res.status(400).json({
            success: false,
            message: "text must be a string",
          });
          return;
        }
        const correctedText =
          typeof body.text === "string" ? body.text.trim() : undefined;
        if (correctedText !== undefined && !correctedText) {
          res.status(400).json({
            success: false,
            message: "text cannot be empty",
          });
          return;
        }

        if (
          body.needsReview !== undefined &&
          typeof body.needsReview !== "boolean"
        ) {
          res.status(400).json({
            success: false,
            message: "needsReview must be a boolean",
          });
          return;
        }

        if (
          body.reviewNote !== undefined &&
          body.reviewNote !== null &&
          typeof body.reviewNote !== "string"
        ) {
          res.status(400).json({
            success: false,
            message: "reviewNote must be a string or null",
          });
          return;
        }

        const reviewNote =
          body.reviewNote === undefined
            ? undefined
            : body.reviewNote === null
              ? null
              : body.reviewNote.trim() || null;

        if (reviewNote && reviewNote.length > MAX_REVIEW_NOTE_LENGTH) {
          res.status(400).json({
            success: false,
            message: `reviewNote must be at most ${MAX_REVIEW_NOTE_LENGTH} characters`,
          });
          return;
        }

        const existing = await prisma.resourcePage.findUnique({
          where: { id: pageId },
          select: {
            id: true,
            resourceId: true,
            pageNo: true,
            text: true,
            resource: {
              select: {
                id: true,
                courseId: true,
                verificationStatus: true,
              },
            },
          },
        });

        if (!existing || existing.resource.verificationStatus === "taken_down") {
          res.status(404).json({
            success: false,
            message: "OCR page not found",
          });
          return;
        }

        const allowed = await canModerateCourse(
          prisma,
          req.user,
          existing.resource.courseId
        );
        if (!allowed) {
          res.status(403).json({
            success: false,
            message: "You do not have moderation scope for this resource",
          });
          return;
        }

        const applyUpdate = async (tx: PrismaClient) => {
          const page = await tx.resourcePage.update({
            where: { id: pageId },
            data: {
              ...(correctedText !== undefined ? { text: correctedText } : {}),
              needsReview: body.needsReview ?? false,
              ...(reviewNote !== undefined ? { reviewNote } : {}),
              reviewedById: req.user!.id,
              reviewedAt: new Date(),
            },
            select: {
              id: true,
              resourceId: true,
              pageNo: true,
              text: true,
              extractionMethod: true,
              ocrConfidence: true,
              needsReview: true,
              reviewNote: true,
              updatedAt: true,
              resource: {
                select: {
                  id: true,
                  title: true,
                  courseId: true,
                  verificationStatus: true,
                  course: { select: { id: true, code: true, title: true } },
                },
              },
            },
          });

          if (correctedText !== undefined) {
            await tx.chunk.deleteMany({
              where: {
                resourceId: existing.resourceId,
                pageNo: existing.pageNo,
              },
            });

            const newChunks = chunkPageText(correctedText);
            if (newChunks.length > 0) {
              await tx.chunk.createMany({
                data: newChunks.map((text, chunkIndex) => ({
                  resourceId: existing.resourceId,
                  courseId: existing.resource.courseId,
                  pageNo: existing.pageNo,
                  chunkIndex,
                  text,
                  embeddingFloats: [],
                })),
              });
            }
          }

          await tx.course.update({
            where: { id: existing.resource.courseId },
            data: { aiContentVersion: { increment: 1 } },
          });

          return page;
        };

        const updated =
          typeof prisma.$transaction === "function"
            ? await prisma.$transaction((tx) =>
                applyUpdate(tx as unknown as PrismaClient)
              )
            : await applyUpdate(prisma);

        if (correctedText !== undefined) {
          const canEnqueue =
            typeof (prisma as { job?: { create?: unknown } }).job?.create ===
            "function";
          if (canEnqueue) {
            try {
              await enqueueJob(prisma, {
                type: "embed_resource",
                resourceId: existing.resourceId,
                courseId: existing.resource.courseId,
                idempotencyKey: `embed_resource:${existing.resourceId}:${Date.now()}`,
              });
            } catch (enqueueError) {
              console.error(
                "Failed to enqueue embed_resource job for resource",
                existing.resourceId,
                enqueueError
              );
            }
          }
        }

        res.json({
          success: true,
          data: updated,
        });
      } catch (error) {
        next(error);
      }
    }
  );

  router.get(
    "/topics",
    authMiddleware,
    requireRole("moderator", "admin"),
    async (req, res, next) => {
      try {
        if (!req.user) {
          res.status(401).json({ success: false, message: "Not authenticated" });
          return;
        }

        const rawCourseId = req.query.courseId;
        let courseIdFilter: string | undefined;
        if (rawCourseId !== undefined) {
          if (typeof rawCourseId !== "string" || !isValidUuid(rawCourseId)) {
            res.status(400).json({
              success: false,
              message: "Invalid courseId filter",
            });
            return;
          }
          courseIdFilter = rawCourseId;
        }

        const isAdmin = req.user.role === "admin";
        const scopes = isAdmin
          ? null
          : await getModeratorScopes(prisma, req.user.id);

        const topics = await prisma.topic.findMany({
          where: {
            ...(courseIdFilter ? { courseId: courseIdFilter } : {}),
            ...(isAdmin ? {} : { course: buildScopedCourseWhere(scopes!) }),
          },
          select: {
            id: true,
            courseId: true,
            name: true,
            slug: true,
            approved: true,
            course: { select: { id: true, code: true, title: true } },
            questions: {
              where: { resource: { verificationStatus: { not: "taken_down" } } },
              select: {
                id: true,
                resourceId: true,
                pageNo: true,
                questionNumber: true,
                text: true,
                academicYear: true,
                approved: true,
                resource: {
                  select: { id: true, title: true, verificationStatus: true },
                },
              },
              orderBy: [{ pageNo: "asc" }, { id: "asc" }],
            },
          },
          orderBy: [{ course: { code: "asc" } }, { name: "asc" }],
          take: 100,
        });

        const data = topics.map((topic) => {
          const visibleQuestions = topic.questions
            .filter(
              (question) =>
                !question.resource ||
                question.resource.verificationStatus !== "taken_down"
            )
            .map((question) => ({
              id: question.id,
              resourceId: question.resourceId,
              pageNo: question.pageNo,
              questionNumber: question.questionNumber,
              text: question.text,
              academicYear: question.academicYear,
              approved: question.approved,
              resource: question.resource
                ? { id: question.resource.id, title: question.resource.title }
                : undefined,
            }));

          return {
            id: topic.id,
            courseId: topic.courseId,
            name: topic.name,
            slug: topic.slug,
            approved: topic.approved,
            course: topic.course,
            questionCount: visibleQuestions.length,
            questions: visibleQuestions,
          };
        });

        res.json({
          success: true,
          data,
        });
      } catch (error) {
        next(error);
      }
    }
  );

  router.patch(
    "/topics/:id",
    authMiddleware,
    requireRole("moderator", "admin"),
    async (req, res, next) => {
      try {
        if (!req.user) {
          res.status(401).json({ success: false, message: "Not authenticated" });
          return;
        }

        const topicId = getParamId(req.params);
        if (!isValidUuid(topicId)) {
          res.status(400).json({
            success: false,
            message: "Invalid topic id",
          });
          return;
        }

        const existing = await prisma.topic.findUnique({
          where: { id: topicId },
          select: { id: true, courseId: true, name: true, slug: true, approved: true },
        });

        if (!existing) {
          res.status(404).json({
            success: false,
            message: "Topic not found",
          });
          return;
        }

        const allowed = await canModerateCourse(
          prisma,
          req.user,
          existing.courseId
        );
        if (!allowed) {
          res.status(403).json({
            success: false,
            message: "You do not have moderation scope for this topic",
          });
          return;
        }

        const body = (req.body ?? {}) as {
          name?: unknown;
          slug?: unknown;
          approved?: unknown;
        };

        const updateData: {
          name?: string;
          slug?: string;
          approved?: boolean;
        } = {};

        if (body.name !== undefined) {
          if (typeof body.name !== "string" || !body.name.trim()) {
            res.status(400).json({
              success: false,
              message: "name must be a non-empty string",
            });
            return;
          }
          const cleanName = body.name.trim();
          if (cleanName.length > MAX_TOPIC_NAME_LENGTH) {
            res.status(400).json({
              success: false,
              message: `name must be at most ${MAX_TOPIC_NAME_LENGTH} characters`,
            });
            return;
          }
          updateData.name = cleanName;
        }

        if (body.slug !== undefined) {
          if (typeof body.slug !== "string") {
            res.status(400).json({
              success: false,
              message: "slug must be a string",
            });
            return;
          }
          const derivedSlug = slugifyTopic(body.slug);
          if (!derivedSlug) {
            res.status(400).json({
              success: false,
              message: "slug must contain alphanumeric characters",
            });
            return;
          }
          updateData.slug = derivedSlug;
        } else if (updateData.name !== undefined) {
          const derivedSlug = slugifyTopic(updateData.name);
          if (!derivedSlug) {
            res.status(400).json({
              success: false,
              message: "name must contain alphanumeric characters",
            });
            return;
          }
          updateData.slug = derivedSlug;
        }

        if (body.approved !== undefined) {
          if (typeof body.approved !== "boolean") {
            res.status(400).json({
              success: false,
              message: "approved must be a boolean",
            });
            return;
          }
          updateData.approved = body.approved;
        }

        if (Object.keys(updateData).length === 0) {
          res.status(400).json({
            success: false,
            message: "Provide at least one field to update: name, slug, approved",
          });
          return;
        }

        let updated;
        try {
          updated = await prisma.topic.update({
            where: { id: topicId },
            data: updateData,
          });
        } catch (updateError) {
          if (
            typeof updateError === "object" &&
            updateError !== null &&
            "code" in updateError &&
            (updateError as { code?: unknown }).code === "P2002"
          ) {
            res.status(409).json({
              success: false,
              message:
                "A topic with this name or slug already exists in this course",
            });
            return;
          }
          throw updateError;
        }

        await prisma.course.update({
          where: { id: existing.courseId },
          data: { aiContentVersion: { increment: 1 } },
        });

        res.json({
          success: true,
          data: updated,
        });
      } catch (error) {
        next(error);
      }
    }
  );

  router.patch(
    "/questions/:id",
    authMiddleware,
    requireRole("moderator", "admin"),
    async (req, res, next) => {
      try {
        if (!req.user) {
          res.status(401).json({ success: false, message: "Not authenticated" });
          return;
        }

        const questionId = getParamId(req.params);
        if (!isValidUuid(questionId)) {
          res.status(400).json({
            success: false,
            message: "Invalid question id",
          });
          return;
        }

        const existing = await prisma.question.findUnique({
          where: { id: questionId },
          select: {
            id: true,
            courseId: true,
            topicId: true,
            text: true,
            approved: true,
            resource: {
              select: {
                verificationStatus: true,
              },
            },
          },
        });

        if (
          !existing ||
          existing.resource?.verificationStatus === "taken_down"
        ) {
          res.status(404).json({
            success: false,
            message: "Question not found",
          });
          return;
        }

        const allowed = await canModerateCourse(
          prisma,
          req.user,
          existing.courseId
        );
        if (!allowed) {
          res.status(403).json({
            success: false,
            message: "You do not have moderation scope for this question",
          });
          return;
        }

        const body = (req.body ?? {}) as {
          topicId?: unknown;
          text?: unknown;
          approved?: unknown;
        };

        const updateData: {
          topicId?: string | null;
          text?: string;
          contentHash?: string;
          approved?: boolean;
          reviewedById: string;
          reviewedAt: Date;
        } = {
          reviewedById: req.user.id,
          reviewedAt: new Date(),
        };

        let hasMutationField = false;

        if (body.topicId !== undefined) {
          if (body.topicId === null) {
            updateData.topicId = null;
            hasMutationField = true;
          } else if (typeof body.topicId === "string" && isValidUuid(body.topicId)) {
            const targetTopic = await prisma.topic.findUnique({
              where: { id: body.topicId },
              select: { id: true, courseId: true },
            });
            if (!targetTopic || targetTopic.courseId !== existing.courseId) {
              res.status(400).json({
                success: false,
                message: "Target topic must exist within the same course",
              });
              return;
            }
            updateData.topicId = targetTopic.id;
            hasMutationField = true;
          } else {
            res.status(400).json({
              success: false,
              message: "topicId must be a valid UUID or null",
            });
            return;
          }
        }

        if (body.text !== undefined) {
          if (typeof body.text !== "string" || !body.text.trim()) {
            res.status(400).json({
              success: false,
              message: "text must be a non-empty string",
            });
            return;
          }
          const cleanText = body.text.trim();
          if (cleanText.length > MAX_QUESTION_TEXT_LENGTH) {
            res.status(400).json({
              success: false,
              message: `text must be at most ${MAX_QUESTION_TEXT_LENGTH} characters`,
            });
            return;
          }
          updateData.text = cleanText;
          updateData.contentHash = hashQuestionText(cleanText);
          hasMutationField = true;
        }

        if (body.approved !== undefined) {
          if (typeof body.approved !== "boolean") {
            res.status(400).json({
              success: false,
              message: "approved must be a boolean",
            });
            return;
          }
          updateData.approved = body.approved;
          hasMutationField = true;
        }

        if (!hasMutationField) {
          res.status(400).json({
            success: false,
            message: "Provide at least one field to update: topicId, text, approved",
          });
          return;
        }

        const updated = await prisma.question.update({
          where: { id: questionId },
          data: updateData,
        });

        await prisma.course.update({
          where: { id: existing.courseId },
          data: { aiContentVersion: { increment: 1 } },
        });

        res.json({
          success: true,
          data: updated,
        });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}
