import { Router } from "express";
import { env } from "../config/env";
import type { PrismaClient } from "../db/prisma";
import { createAuthMiddleware } from "../middleware/auth.middleware";
import { requireRole } from "../middleware/requireRole";
import { slugifyDepartment } from "../utils/validation";

export interface DepartmentRouterDeps {
  prisma: PrismaClient;
  jwtSecret?: string;
}

interface DepartmentWithCount {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  createdAt: Date | null;
  _count: { courses: number };
}

function formatDepartment(department: DepartmentWithCount) {
  return {
    id: department.id,
    name: department.name,
    slug: department.slug,
    description: department.description,
    courseCount: department._count.courses,
    createdAt: department.createdAt,
  };
}

export function createDepartmentRouter(deps: DepartmentRouterDeps): Router {
  const { prisma } = deps;
  const authMiddleware = createAuthMiddleware(
    () => deps.jwtSecret ?? env.jwtSecret
  );
  const router = Router();

  router.get("/", async (_req, res, next) => {
    try {
      const departments = await prisma.department.findMany({
        orderBy: { name: "asc" },
        include: {
          _count: { select: { courses: true } },
        },
      });

      res.json({
        success: true,
        message: "Departments fetched successfully!",
        data: departments.map(formatDepartment),
      });
    } catch (error) {
      next(error);
    }
  });

  router.post(
    "/",
    authMiddleware,
    requireRole("admin"),
    async (req, res, next) => {
      try {
        const { name, description } = (req.body ?? {}) as {
          name?: unknown;
          description?: unknown;
        };

        if (typeof name !== "string" || !name.trim()) {
          res.status(400).json({
            success: false,
            message: "name is required and must be a non-empty string",
          });
          return;
        }

        if (description != null && typeof description !== "string") {
          res.status(400).json({
            success: false,
            message: "description must be a string when provided",
          });
          return;
        }

        const trimmedName = name.trim();
        const slug = slugifyDepartment(trimmedName);
        if (!slug) {
          res.status(400).json({
            success: false,
            message: "name must contain alphanumeric characters",
          });
          return;
        }

        const created = await prisma.department.create({
          data: {
            name: trimmedName,
            slug,
            description:
              typeof description === "string" && description.trim()
                ? description.trim()
                : null,
          },
          include: {
            _count: { select: { courses: true } },
          },
        });

        res.status(201).json({
          success: true,
          message: "Department created successfully!",
          data: formatDepartment(created),
        });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}
