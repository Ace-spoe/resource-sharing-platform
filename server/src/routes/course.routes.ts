import { Router, type RequestHandler } from "express";
import type { PrismaClient } from "../db/prisma";
import { requireRole } from "../middleware/requireRole";

export interface CourseRouterDeps {
  getPrisma: () => PrismaClient;
  authMiddleware: RequestHandler;
}

export function createCourseRouter({
  getPrisma,
  authMiddleware,
}: CourseRouterDeps): Router {
  const router = Router();

  router.get("/", async (_req, res, next) => {
    try {
      const courses = await getPrisma().course.findMany();
      res.json({
        success: true,
        message: "Courses Fetched successfully!",
        data: courses,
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
        const { title, code, department } = (req.body ?? {}) as {
          title?: unknown;
          code?: unknown;
          department?: unknown;
        };

        for (const [name, value] of Object.entries({ title, code })) {
          if (typeof value !== "string" || !value.trim()) {
            res.status(400).json({
              success: false,
              message: `${name} is required and must be a non-empty string`,
            });
            return;
          }
        }

        if (
          department != null &&
          (typeof department !== "string" || !department.trim())
        ) {
          res.status(400).json({
            success: false,
            message: "department must be a non-empty string when provided",
          });
          return;
        }

        const course = await getPrisma().course.create({
          data: {
            title: (title as string).trim(),
            code: (code as string).trim().toUpperCase(),
            department:
              typeof department === "string" ? department.trim() : null,
          },
        });

        res.status(201).json({
          success: true,
          message: "Course created successfully!",
          data: course,
        });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}
