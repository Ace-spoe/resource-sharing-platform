import { Router } from "express";
import type { PrismaClient } from "../../generated/prisma/client.ts";
import { env } from "../config/env";
import { createAuthMiddleware } from "../middleware/auth.middleware";
import { requireRole } from "../middleware/requireRole";
import { createRequireVerified } from "../middleware/requireVerified";
import { checkCommunityRateLimit } from "../services/rateLimit";
import {
  createCommunityReportSchema,
  firstZodError,
} from "../utils/communityValidation";
import {
  buildScopedResourceWhere,
  canModerateCourse,
  canModerateResource,
  getModeratorScopes,
} from "../utils/moderationAuth";
import {
  isValidUuid,
  REPORT_STATUSES,
  type ReportStatus,
} from "../utils/validation";

export interface ReportRouterDeps {
  prisma: PrismaClient;
  jwtSecret?: string;
}

const reportInclude = {
  resource: {
    select: {
      id: true,
      title: true,
      verificationStatus: true,
      course: { select: { id: true, code: true, title: true } },
    },
  },
  resourceComment: {
    select: {
      id: true,
      body: true,
      isRemoved: true,
      resourceId: true,
      resource: {
        select: {
          id: true,
          title: true,
          courseId: true,
          course: { select: { id: true, code: true, title: true } },
        },
      },
      author: { select: { id: true, name: true } },
    },
  },
  coursePost: {
    select: {
      id: true,
      title: true,
      body: true,
      type: true,
      status: true,
      courseId: true,
      course: { select: { id: true, code: true, title: true } },
      author: { select: { id: true, name: true } },
    },
  },
  coursePostComment: {
    select: {
      id: true,
      body: true,
      isRemoved: true,
      postId: true,
      post: {
        select: {
          id: true,
          title: true,
          courseId: true,
          course: { select: { id: true, code: true, title: true } },
        },
      },
      author: { select: { id: true, name: true } },
    },
  },
  reporter: { select: { id: true, name: true } },
  resolvedBy: { select: { id: true, name: true } },
} as const;

function getParamId(params: object, key = "id"): string {
  const value = (params as Record<string, string | string[] | undefined>)[key];
  return typeof value === "string" ? value : "";
}

function isReportStatus(value: unknown): value is ReportStatus {
  return (
    typeof value === "string" &&
    (REPORT_STATUSES as readonly string[]).includes(value)
  );
}

export function createReportRouter(deps: ReportRouterDeps): Router {
  const { prisma } = deps;
  const authMiddleware = createAuthMiddleware(
    () => deps.jwtSecret ?? env.jwtSecret
  );
  const requireVerified = createRequireVerified(prisma);
  const router = Router();

  // Verified Students/Alumni can report Discussion Comments and Course Posts.
  router.post(
    "/community",
    authMiddleware,
    requireVerified,
    async (req, res, next) => {
      try {
        if (!req.user) {
          res.status(401).json({ success: false, message: "Not authenticated" });
          return;
        }

        const parsed = createCommunityReportSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
          res
            .status(400)
            .json({ success: false, message: firstZodError(parsed.error) });
          return;
        }

        const { targetType, targetId, reason, details } = parsed.data;
        let resourceId: string | null = null;
        let resourceCommentId: string | null = null;
        let coursePostId: string | null = null;
        let coursePostCommentId: string | null = null;

        if (targetType === "resource_comment") {
          const comment = await prisma.resourceComment.findUnique({
            where: { id: targetId },
            select: {
              id: true,
              resourceId: true,
              isRemoved: true,
              resource: { select: { verificationStatus: true } },
            },
          });
          if (
            !comment ||
            comment.isRemoved ||
            comment.resource.verificationStatus === "taken_down"
          ) {
            res.status(404).json({ success: false, message: "Comment not found" });
            return;
          }
          resourceCommentId = comment.id;
          resourceId = comment.resourceId;
        } else if (targetType === "course_post") {
          const post = await prisma.coursePost.findUnique({
            where: { id: targetId },
            select: { id: true, status: true },
          });
          if (!post || post.status === "removed") {
            res.status(404).json({ success: false, message: "Post not found" });
            return;
          }
          coursePostId = post.id;
        } else {
          const postComment = await prisma.coursePostComment.findUnique({
            where: { id: targetId },
            select: {
              id: true,
              postId: true,
              isRemoved: true,
              post: { select: { status: true } },
            },
          });
          if (
            !postComment ||
            postComment.isRemoved ||
            postComment.post.status === "removed"
          ) {
            res.status(404).json({ success: false, message: "Comment not found" });
            return;
          }
          coursePostCommentId = postComment.id;
          coursePostId = postComment.postId;
        }

        const rate = await checkCommunityRateLimit(
          prisma,
          req.user.id,
          "community_report",
          10
        );
        if (!rate.allowed) {
          res.status(429).json({
            success: false,
            message: "Too many reports submitted. Please wait a minute.",
          });
          return;
        }

        const created = await prisma.report.create({
          data: {
            targetType,
            resourceId,
            resourceCommentId,
            coursePostId,
            coursePostCommentId,
            reporterId: req.user.id,
            reason,
            details: details ? details : null,
            status: "open",
          },
          include: reportInclude,
        });

        res.status(201).json({ success: true, data: created });
      } catch (error) {
        next(error);
      }
    }
  );

  router.use(authMiddleware, requireRole("moderator", "admin"));

  router.get("/", async (req, res, next) => {
    try {
      if (!req.user) {
        res.status(401).json({ success: false, message: "Not authenticated" });
        return;
      }

      const rawStatus = req.query.status;
      let statusFilter: ReportStatus | undefined;

      if (rawStatus !== undefined) {
        if (!isReportStatus(rawStatus)) {
          res.status(400).json({
            success: false,
            message: "status must be one of: open, resolved, dismissed",
          });
          return;
        }
        statusFilter = rawStatus;
      }

      const VALID_TARGET_FILTERS = new Set([
        "resource",
        "community",
        "all",
        "resource_comment",
        "course_post",
        "course_post_comment",
      ]);
      const rawTargetType =
        typeof req.query.targetType === "string"
          ? req.query.targetType.trim()
          : "resource";
      if (!VALID_TARGET_FILTERS.has(rawTargetType)) {
        res.status(400).json({
          success: false,
          message:
            "targetType must be one of: resource, community, all, resource_comment, course_post, course_post_comment",
        });
        return;
      }
      const targetFilter =
        rawTargetType === "all"
          ? {}
          : rawTargetType === "community"
          ? { targetType: { not: "resource" } }
          : { targetType: rawTargetType };

      const isAdmin = req.user.role === "admin";
      let where: Record<string, unknown>;
      if (isAdmin) {
        where = {
          ...(statusFilter ? { status: statusFilter } : {}),
          ...targetFilter,
        };
      } else {
        const scopes = await getModeratorScopes(prisma, req.user.id);
        const scopedResource = buildScopedResourceWhere(scopes);
        const scopedCourse =
          scopes.courseIds.length > 0 || scopes.departmentIds.length > 0
            ? {
                OR: [
                  ...(scopes.courseIds.length > 0
                    ? [{ courseId: { in: scopes.courseIds } }]
                    : []),
                  ...(scopes.departmentIds.length > 0
                    ? [
                        {
                          course: {
                            departments: {
                              some: {
                                departmentId: { in: scopes.departmentIds },
                              },
                            },
                          },
                        },
                      ]
                    : []),
                ],
              }
            : { id: { in: [] as string[] } };

        if (rawTargetType === "resource") {
          where = {
            ...(statusFilter ? { status: statusFilter } : {}),
            targetType: "resource",
            resource: scopedResource,
          };
        } else {
          where = {
            ...(statusFilter ? { status: statusFilter } : {}),
            ...targetFilter,
            OR: [
              { targetType: "resource", resource: scopedResource },
              { targetType: "resource_comment", resource: scopedResource },
              { targetType: "course_post", coursePost: scopedCourse },
              {
                targetType: "course_post_comment",
                coursePostComment: { post: scopedCourse },
              },
            ],
          };
        }
      }

      const reports = await prisma.report.findMany({
        where,
        include: reportInclude,
        orderBy: { createdAt: "desc" },
      });

      res.json({
        success: true,
        data: reports,
      });
    } catch (error) {
      next(error);
    }
  });

  router.patch("/:id", async (req, res, next) => {
    try {
      if (!req.user) {
        res.status(401).json({ success: false, message: "Not authenticated" });
        return;
      }

      const id = getParamId(req.params);
      if (!isValidUuid(id)) {
        res.status(400).json({
          success: false,
          message: "Invalid report id",
        });
        return;
      }

      const { status, resolutionNote, removeTarget } = (req.body ?? {}) as {
        status?: unknown;
        resolutionNote?: unknown;
        removeTarget?: unknown;
      };

      if (status !== "resolved" && status !== "dismissed") {
        res.status(400).json({
          success: false,
          message: "status must be either resolved or dismissed",
        });
        return;
      }

      if (
        resolutionNote !== undefined &&
        resolutionNote !== null &&
        typeof resolutionNote !== "string"
      ) {
        res.status(400).json({
          success: false,
          message: "resolutionNote must be a string",
        });
        return;
      }

      const cleanNote =
        typeof resolutionNote === "string" && resolutionNote.trim()
          ? resolutionNote.trim()
          : null;
      if (cleanNote && cleanNote.length > 1000) {
        res.status(400).json({
          success: false,
          message: "resolutionNote must be at most 1000 characters",
        });
        return;
      }

      const existing = await prisma.report.findUnique({
        where: { id },
        select: {
          id: true,
          targetType: true,
          resourceId: true,
          resourceCommentId: true,
          coursePostId: true,
          coursePostCommentId: true,
          status: true,
          coursePost: { select: { courseId: true } },
          coursePostComment: {
            select: { postId: true, post: { select: { courseId: true } } },
          },
        },
      });

      if (!existing) {
        res.status(404).json({
          success: false,
          message: "Report not found",
        });
        return;
      }

      let allowed = false;
      const targetType = existing.targetType ?? "resource";
      if (targetType === "resource" && existing.resourceId) {
        ({ allowed } = await canModerateResource(
          prisma,
          req.user,
          existing.resourceId
        ));
      } else if (
        targetType === "resource_comment" &&
        existing.resourceId
      ) {
        ({ allowed } = await canModerateResource(
          prisma,
          req.user,
          existing.resourceId
        ));
      } else if (targetType === "course_post" && existing.coursePost) {
        allowed = await canModerateCourse(
          prisma,
          req.user,
          existing.coursePost.courseId
        );
      } else if (
        targetType === "course_post_comment" &&
        existing.coursePostComment
      ) {
        allowed = await canModerateCourse(
          prisma,
          req.user,
          existing.coursePostComment.post.courseId
        );
      }

      if (!allowed) {
        res.status(403).json({
          success: false,
          message: "You do not have moderation scope for this report",
        });
        return;
      }

      if (existing.status === "resolved" || existing.status === "dismissed") {
        res.status(409).json({
          success: false,
          message: `Report has already been ${existing.status}`,
        });
        return;
      }

      const txResult =
        typeof (prisma as { $transaction?: unknown }).$transaction ===
        "function"
          ? await prisma.$transaction(async (tx) => {
              if (status === "resolved" && removeTarget === true) {
                if (
                  targetType === "resource_comment" &&
                  existing.resourceCommentId
                ) {
                  await tx.resourceComment.updateMany({
                    where: { id: existing.resourceCommentId, isRemoved: false },
                    data: {
                      isRemoved: true,
                      removedReason: cleanNote ?? "Removed by moderator",
                      removedById: req.user!.id,
                      removedAt: new Date(),
                    },
                  });
                } else if (
                  targetType === "course_post" &&
                  existing.coursePostId
                ) {
                  await tx.coursePost.updateMany({
                    where: {
                      id: existing.coursePostId,
                      status: { not: "removed" },
                    },
                    data: { status: "removed" },
                  });
                } else if (
                  targetType === "course_post_comment" &&
                  existing.coursePostCommentId &&
                  existing.coursePostComment
                ) {
                  const marked = await tx.coursePostComment.updateMany({
                    where: {
                      id: existing.coursePostCommentId,
                      isRemoved: false,
                    },
                    data: {
                      isRemoved: true,
                      removedReason: cleanNote ?? "Removed by moderator",
                      removedById: req.user!.id,
                      removedAt: new Date(),
                    },
                  });
                  if (marked.count > 0) {
                    const post = await tx.coursePost.update({
                      where: { id: existing.coursePostComment.postId },
                      data: { commentsCount: { decrement: 1 } },
                      select: { commentsCount: true },
                    });
                    if (post.commentsCount < 0) {
                      await tx.coursePost.update({
                        where: { id: existing.coursePostComment.postId },
                        data: { commentsCount: 0 },
                      });
                    }
                  }
                }
              }

              return tx.report.update({
                where: { id },
                data: {
                  status,
                  resolutionNote: cleanNote,
                  resolvedById: req.user!.id,
                  resolvedAt: new Date(),
                },
                include: reportInclude,
              });
            })
          : await prisma.report.update({
              where: { id },
              data: {
                status,
                resolutionNote: cleanNote,
                resolvedById: req.user.id,
                resolvedAt: new Date(),
              },
              include: reportInclude,
            });

      res.json({
        success: true,
        data: txResult,
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
