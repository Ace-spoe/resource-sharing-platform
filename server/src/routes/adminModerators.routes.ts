import { Router } from "express";
import type { PrismaClient } from "../../generated/prisma/client.ts";
import { env } from "../config/env";
import { createAuthMiddleware } from "../middleware/auth.middleware";
import { requireRole } from "../middleware/requireRole";
import { isValidUuid } from "../utils/validation";

export interface AdminModeratorsRouterDeps {
  prisma: PrismaClient;
  jwtSecret?: string;
}

const moderatorScopeInclude = {
  user: { select: { id: true, name: true, email: true, role: true } },
  department: { select: { id: true, name: true, slug: true } },
  course: { select: { id: true, code: true, title: true } },
} as const;

function getParamId(params: object, key = "id"): string {
  const value = (params as Record<string, string | string[] | undefined>)[key];
  return typeof value === "string" ? value : "";
}

export function createAdminModeratorsRouter(
  deps: AdminModeratorsRouterDeps
): Router {
  const { prisma } = deps;
  const authMiddleware = createAuthMiddleware(
    () => deps.jwtSecret ?? env.jwtSecret
  );
  const router = Router();

  router.use(authMiddleware, requireRole("admin"));

  router.get("/", async (_req, res, next) => {
    try {
      const scopes = await prisma.moderatorScope.findMany({
        include: moderatorScopeInclude,
        orderBy: { createdAt: "desc" },
      });

      res.json({
        success: true,
        data: scopes,
      });
    } catch (error) {
      next(error);
    }
  });

  router.post("/", async (req, res, next) => {
    try {
      const { userId, departmentId, courseId } = (req.body ?? {}) as {
        userId?: unknown;
        departmentId?: unknown;
        courseId?: unknown;
      };

      if (typeof userId !== "string" || !isValidUuid(userId)) {
        res.status(400).json({
          success: false,
          message: "userId is required and must be a valid UUID",
        });
        return;
      }

      const hasDepartment = departmentId !== undefined && departmentId !== null;
      const hasCourse = courseId !== undefined && courseId !== null;

      if (hasDepartment && typeof departmentId !== "string") {
        res.status(400).json({
          success: false,
          message: "departmentId must be a valid UUID",
        });
        return;
      }
      if (hasCourse && typeof courseId !== "string") {
        res.status(400).json({
          success: false,
          message: "courseId must be a valid UUID",
        });
        return;
      }

      const normalizedDepartmentId =
        typeof departmentId === "string" && departmentId.trim()
          ? departmentId.trim()
          : null;
      const normalizedCourseId =
        typeof courseId === "string" && courseId.trim() ? courseId.trim() : null;

      if (
        (normalizedDepartmentId === null && normalizedCourseId === null) ||
        (normalizedDepartmentId !== null && normalizedCourseId !== null)
      ) {
        res.status(400).json({
          success: false,
          message: "Exactly one of departmentId or courseId must be provided",
        });
        return;
      }

      if (normalizedDepartmentId && !isValidUuid(normalizedDepartmentId)) {
        res.status(400).json({
          success: false,
          message: "departmentId must be a valid UUID",
        });
        return;
      }

      if (normalizedCourseId && !isValidUuid(normalizedCourseId)) {
        res.status(400).json({
          success: false,
          message: "courseId must be a valid UUID",
        });
        return;
      }

      const normalizedUserId = userId.trim();

      const targetUser = await prisma.user.findUnique({
        where: { id: normalizedUserId },
        select: { id: true, role: true },
      });
      if (!targetUser) {
        res.status(404).json({
          success: false,
          message: "User not found",
        });
        return;
      }

      if (normalizedDepartmentId) {
        const department = await prisma.department.findUnique({
          where: { id: normalizedDepartmentId },
          select: { id: true },
        });
        if (!department) {
          res.status(404).json({
            success: false,
            message: "Department not found",
          });
          return;
        }
      }

      if (normalizedCourseId) {
        const course = await prisma.course.findUnique({
          where: { id: normalizedCourseId },
          select: { id: true },
        });
        if (!course) {
          res.status(404).json({
            success: false,
            message: "Course not found",
          });
          return;
        }
      }

      const result = await prisma.$transaction(async (tx) => {
        const duplicate = await tx.moderatorScope.findFirst({
          where: normalizedDepartmentId
            ? { userId: normalizedUserId, departmentId: normalizedDepartmentId }
            : { userId: normalizedUserId, courseId: normalizedCourseId },
          select: { id: true },
        });

        if (duplicate) {
          return null;
        }

        const createdScope = await tx.moderatorScope.create({
          data: {
            userId: normalizedUserId,
            departmentId: normalizedDepartmentId,
            courseId: normalizedCourseId,
          },
          include: moderatorScopeInclude,
        });

        if (targetUser.role === "student") {
          await tx.user.update({
            where: { id: normalizedUserId },
            data: { role: "moderator" },
          });
          return {
            ...createdScope,
            user: {
              ...createdScope.user,
              role: "moderator" as const,
            },
          };
        }

        return createdScope;
      });

      if (!result) {
        res.status(409).json({
          success: false,
          message: "Moderator scope already exists for this user",
        });
        return;
      }

      res.status(201).json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  });

  router.delete("/:id", async (req, res, next) => {
    try {
      const id = getParamId(req.params);
      if (!isValidUuid(id)) {
        res.status(400).json({
          success: false,
          message: "Invalid moderator scope id",
        });
        return;
      }

      const deleted = await prisma.$transaction(async (tx) => {
        const existing = await tx.moderatorScope.findUnique({
          where: { id },
          select: { id: true, userId: true },
        });

        if (!existing) {
          return false;
        }

        await tx.moderatorScope.delete({ where: { id } });

        const remainingScopes = await tx.moderatorScope.count({
          where: { userId: existing.userId },
        });

        if (remainingScopes === 0) {
          const user = await tx.user.findUnique({
            where: { id: existing.userId },
            select: { id: true, role: true },
          });

          if (user?.role === "moderator") {
            await tx.user.update({
              where: { id: existing.userId },
              data: { role: "student" },
            });
          }
        }

        return true;
      });

      if (!deleted) {
        res.status(404).json({
          success: false,
          message: "Moderator scope not found",
        });
        return;
      }

      res.status(204).end();
    } catch (error) {
      next(error);
    }
  });

  return router;
}
