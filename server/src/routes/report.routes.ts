import { Router } from "express";
import type { PrismaClient } from "../../generated/prisma/client.ts";
import { env } from "../config/env";
import { createAuthMiddleware } from "../middleware/auth.middleware";
import { requireRole } from "../middleware/requireRole";
import {
  buildScopedResourceWhere,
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
  const router = Router();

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

      const isAdmin = req.user.role === "admin";
      const where = isAdmin
        ? statusFilter
          ? { status: statusFilter }
          : {}
        : {
            ...(statusFilter ? { status: statusFilter } : {}),
            resource: buildScopedResourceWhere(
              await getModeratorScopes(prisma, req.user.id)
            ),
          };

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

      const { status, resolutionNote } = (req.body ?? {}) as {
        status?: unknown;
        resolutionNote?: unknown;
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
        select: { id: true, resourceId: true, status: true },
      });

      if (!existing) {
        res.status(404).json({
          success: false,
          message: "Report not found",
        });
        return;
      }

      const { allowed } = await canModerateResource(
        prisma,
        req.user,
        existing.resourceId
      );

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

      const updated = await prisma.report.update({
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
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
