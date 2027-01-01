import { Router } from "express";
import type { PrismaClient } from "../../generated/prisma/client.ts";
import { env } from "../config/env";
import { createAuthMiddleware } from "../middleware/auth.middleware";
import { requireRole } from "../middleware/requireRole";
import { createRequireVerified } from "../middleware/requireVerified";
import { evaluateAndAwardBadges } from "../services/badges";
import {
  buildScopedResourceWhere,
  canModerateResource,
  getModeratorScopes,
  type ModeratorScopes,
} from "../utils/moderationAuth";
import { isValidUuid } from "../utils/validation";

export interface ModerationRouterDeps {
  prisma: PrismaClient;
  jwtSecret?: string;
}

const HIDDEN = { publicId: true, contentHash: true } as const;

const QUEUE_TABS = [
  "unverified",
  "reports",
  "community_reports",
  "taken_down",
] as const;
type QueueTab = (typeof QUEUE_TABS)[number];

const resourceQueueInclude = {
  course: {
    select: {
      id: true,
      code: true,
      title: true,
      departments: {
        select: {
          department: { select: { id: true, name: true, slug: true } },
        },
      },
    },
  },
  uploader: { select: { id: true, name: true } },
  verifiedBy: { select: { id: true, name: true } },
  takenDownBy: { select: { id: true, name: true } },
  _count: { select: { reports: true } },
} as const;

const reportQueueInclude = {
  resource: {
    select: {
      id: true,
      title: true,
      verificationStatus: true,
      courseId: true,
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

function isQueueTab(value: unknown): value is QueueTab {
  return (
    typeof value === "string" &&
    (QUEUE_TABS as readonly string[]).includes(value)
  );
}

async function bumpCourseAiContentVersion(
  prisma: PrismaClient,
  courseId: string
): Promise<void> {
  if (
    typeof (prisma as { course?: { update?: unknown } }).course?.update !==
    "function"
  ) {
    return;
  }
  try {
    await prisma.course.update({
      where: { id: courseId },
      data: { aiContentVersion: { increment: 1 } },
    });
  } catch (error) {
    console.error("Failed to bump course aiContentVersion", courseId, error);
  }
}

export function createModerationResourceRouter(
  deps: ModerationRouterDeps
): Router {
  const { prisma } = deps;
  const authMiddleware = createAuthMiddleware(
    () => deps.jwtSecret ?? env.jwtSecret
  );
  const requireVerified = createRequireVerified(prisma);
  const router = Router();

  router.post(
    "/:id/verify",
    authMiddleware,
    requireRole("moderator", "admin"),
    async (req, res, next) => {
      try {
        if (!req.user) {
          res.status(401).json({ success: false, message: "Not authenticated" });
          return;
        }

        const id = getParamId(req.params);
        if (!isValidUuid(id)) {
          res.status(400).json({
            success: false,
            message: "Invalid resource id",
          });
          return;
        }

        const { allowed, resource } = await canModerateResource(
          prisma,
          req.user,
          id
        );

        if (!resource) {
          res.status(404).json({
            success: false,
            message: "Resource not found",
          });
          return;
        }

        if (!allowed) {
          res.status(403).json({
            success: false,
            message: "You do not have moderation scope for this resource",
          });
          return;
        }

        if (
          resource.verificationStatus === "taken_down" &&
          req.user.role !== "admin"
        ) {
          res.status(403).json({
            success: false,
            message: "Only admins can restore a taken-down resource",
          });
          return;
        }

        const updated = await prisma.resource.update({
          where: { id },
          data: {
            verificationStatus: "verified",
            verifiedById: req.user.id,
            verifiedAt: new Date(),
            takedownReason: null,
            takenDownById: null,
            takenDownAt: null,
          },
          omit: HIDDEN,
          include: {
            course: { select: { id: true, code: true, title: true } },
            verifiedBy: { select: { id: true, name: true } },
            takenDownBy: { select: { id: true, name: true } },
          },
        });

        if (updated.uploaderId) {
          await evaluateAndAwardBadges(prisma, updated.uploaderId);
        }
        await bumpCourseAiContentVersion(prisma, resource.courseId);

        res.json({
          success: true,
          data: updated,
        });
      } catch (error) {
        next(error);
      }
    }
  );

  router.post(
    "/:id/takedown",
    authMiddleware,
    requireRole("moderator", "admin"),
    async (req, res, next) => {
      try {
        if (!req.user) {
          res.status(401).json({ success: false, message: "Not authenticated" });
          return;
        }

        const id = getParamId(req.params);
        if (!isValidUuid(id)) {
          res.status(400).json({
            success: false,
            message: "Invalid resource id",
          });
          return;
        }

        const { reason } = (req.body ?? {}) as { reason?: unknown };
        if (typeof reason !== "string" || !reason.trim()) {
          res.status(400).json({
            success: false,
            message: "reason is required and must be a non-empty string",
          });
          return;
        }

        const trimmedReason = reason.trim();
        if (trimmedReason.length > 500) {
          res.status(400).json({
            success: false,
            message: "reason must be at most 500 characters",
          });
          return;
        }

        const { allowed, resource } = await canModerateResource(
          prisma,
          req.user,
          id
        );

        if (!resource) {
          res.status(404).json({
            success: false,
            message: "Resource not found",
          });
          return;
        }

        if (!allowed) {
          res.status(403).json({
            success: false,
            message: "You do not have moderation scope for this resource",
          });
          return;
        }

        if (resource.verificationStatus === "taken_down") {
          res.status(409).json({
            success: false,
            message: "Resource is already taken down",
          });
          return;
        }

        const updated = await prisma.resource.update({
          where: { id },
          data: {
            verificationStatus: "taken_down",
            takedownReason: trimmedReason,
            takenDownById: req.user.id,
            takenDownAt: new Date(),
          },
          omit: HIDDEN,
          include: {
            course: { select: { id: true, code: true, title: true } },
            verifiedBy: { select: { id: true, name: true } },
            takenDownBy: { select: { id: true, name: true } },
          },
        });

        if (updated.uploaderId) {
          await evaluateAndAwardBadges(prisma, updated.uploaderId);
        }
        await bumpCourseAiContentVersion(prisma, resource.courseId);

        res.json({
          success: true,
          data: updated,
        });
      } catch (error) {
        next(error);
      }
    }
  );

  router.post(
    "/:id/restore",
    authMiddleware,
    requireRole("admin"),
    async (req, res, next) => {
      try {
        const id = getParamId(req.params);
        if (!isValidUuid(id)) {
          res.status(400).json({
            success: false,
            message: "Invalid resource id",
          });
          return;
        }

        const resource = await prisma.resource.findUnique({
          where: { id },
          select: { id: true, courseId: true, verificationStatus: true },
        });

        if (!resource) {
          res.status(404).json({
            success: false,
            message: "Resource not found",
          });
          return;
        }

        if (resource.verificationStatus !== "taken_down") {
          res.status(409).json({
            success: false,
            message: "Resource is not taken down",
          });
          return;
        }

        const updated = await prisma.resource.update({
          where: { id },
          data: {
            verificationStatus: "unverified",
            takedownReason: null,
            takenDownById: null,
            takenDownAt: null,
          },
          omit: HIDDEN,
          include: {
            course: { select: { id: true, code: true, title: true } },
            verifiedBy: { select: { id: true, name: true } },
            takenDownBy: { select: { id: true, name: true } },
          },
        });

        if (updated.uploaderId) {
          await evaluateAndAwardBadges(prisma, updated.uploaderId);
        }
        await bumpCourseAiContentVersion(prisma, resource.courseId);

        res.json({
          success: true,
          data: updated,
        });
      } catch (error) {
        next(error);
      }
    }
  );

  router.post(
    "/:id/reports",
    authMiddleware,
    requireVerified,
    async (req, res, next) => {
      try {
        if (!req.user) {
          res.status(401).json({ success: false, message: "Not authenticated" });
          return;
        }

        const id = getParamId(req.params);
        if (!isValidUuid(id)) {
          res.status(400).json({
            success: false,
            message: "Invalid resource id",
          });
          return;
        }

        const { reason, details } = (req.body ?? {}) as {
          reason?: unknown;
          details?: unknown;
        };

        if (typeof reason !== "string" || !reason.trim()) {
          res.status(400).json({
            success: false,
            message: "reason is required and must be a non-empty string",
          });
          return;
        }

        const trimmedReason = reason.trim();
        if (trimmedReason.length > 120) {
          res.status(400).json({
            success: false,
            message: "reason must be at most 120 characters",
          });
          return;
        }

        if (details !== undefined && details !== null && typeof details !== "string") {
          res.status(400).json({
            success: false,
            message: "details must be a string",
          });
          return;
        }

        const cleanDetails =
          typeof details === "string" && details.trim() ? details.trim() : null;
        if (cleanDetails && cleanDetails.length > 1000) {
          res.status(400).json({
            success: false,
            message: "details must be at most 1000 characters",
          });
          return;
        }

        const resource = await prisma.resource.findUnique({
          where: { id },
          select: { id: true, courseId: true, verificationStatus: true },
        });

        if (!resource || resource.verificationStatus === "taken_down") {
          res.status(404).json({
            success: false,
            message: "Resource not found",
          });
          return;
        }

        const report = await prisma.report.create({
          data: {
            resourceId: id,
            reporterId: req.user.id,
            reason: trimmedReason,
            details: cleanDetails,
            status: "open",
          },
          include: {
            resource: {
              select: { id: true, title: true, verificationStatus: true },
            },
            reporter: { select: { id: true, name: true } },
          },
        });

        res.status(201).json({
          success: true,
          data: report,
        });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}

export function createModerationQueueRouter(
  deps: ModerationRouterDeps
): Router {
  const { prisma } = deps;
  const authMiddleware = createAuthMiddleware(
    () => deps.jwtSecret ?? env.jwtSecret
  );
  const router = Router();

  router.get(
    "/queue",
    authMiddleware,
    requireRole("moderator", "admin"),
    async (req, res, next) => {
      try {
        if (!req.user) {
          res.status(401).json({ success: false, message: "Not authenticated" });
          return;
        }

        const rawTab = req.query.tab ?? "unverified";
        if (!isQueueTab(rawTab)) {
          res.status(400).json({
            success: false,
            message:
              "tab must be one of: unverified, reports, community_reports, taken_down",
          });
          return;
        }

        const isAdmin = req.user.role === "admin";
        if (rawTab === "taken_down" && !isAdmin) {
          res.status(403).json({
            success: false,
            message: "Only admins can view taken-down resources",
          });
          return;
        }

        const scopes: ModeratorScopes = isAdmin
          ? { departmentIds: [], courseIds: [], scopes: [] }
          : await getModeratorScopes(prisma, req.user.id);

        if (rawTab === "unverified") {
          const items = await prisma.resource.findMany({
            where: isAdmin
              ? { verificationStatus: "unverified" }
              : {
                  verificationStatus: "unverified",
                  AND: [buildScopedResourceWhere(scopes)],
                },
            omit: HIDDEN,
            include: resourceQueueInclude,
            orderBy: { createdAt: "desc" },
          });

          res.json({
            success: true,
            data: { tab: rawTab, scopes, items },
          });
          return;
        }

        if (rawTab === "taken_down") {
          const items = await prisma.resource.findMany({
            where: { verificationStatus: "taken_down" },
            omit: HIDDEN,
            include: resourceQueueInclude,
            orderBy: { takenDownAt: "desc" },
          });

          res.json({
            success: true,
            data: { tab: rawTab, scopes, items },
          });
          return;
        }

        if (rawTab === "community_reports") {
          const courseMatch =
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

          const items = await prisma.report.findMany({
            where: isAdmin
              ? { status: "open", targetType: { not: "resource" } }
              : {
                  status: "open",
                  targetType: { not: "resource" },
                  OR: [
                    {
                      targetType: "resource_comment",
                      resource: buildScopedResourceWhere(scopes),
                    },
                    {
                      targetType: "course_post",
                      coursePost: courseMatch,
                    },
                    {
                      targetType: "course_post_comment",
                      coursePostComment: { post: courseMatch },
                    },
                  ],
                },
            include: reportQueueInclude,
            orderBy: { createdAt: "desc" },
          });

          res.json({
            success: true,
            data: { tab: rawTab, scopes, items },
          });
          return;
        }

        const items = await prisma.report.findMany({
          where: isAdmin
            ? { status: "open", targetType: "resource" }
            : {
                status: "open",
                targetType: "resource",
                resource: buildScopedResourceWhere(scopes),
              },
          include: reportQueueInclude,
          orderBy: { createdAt: "desc" },
        });

        res.json({
          success: true,
          data: { tab: rawTab, scopes, items },
        });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}
