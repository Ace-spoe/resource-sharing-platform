import { Router } from "express";
import type { Prisma, ResourceType } from "../../generated/prisma/client.ts";
import { env } from "../config/env";
import type { PrismaClient } from "../db/prisma";
import { createAuthMiddleware } from "../middleware/auth.middleware";
import { requireRole } from "../middleware/requireRole";
import {
  formatCourse,
  formatResource,
  groupResourcesForArchive,
} from "../utils/archive";
import {
  isValidUuid,
  RESOURCE_TYPES,
  slugifyDepartment,
} from "../utils/validation";

export interface CourseRouterDeps {
  prisma: PrismaClient;
  jwtSecret?: string;
}

const COURSE_INCLUDE = {
  departments: {
    select: {
      department: {
        select: { id: true, name: true, slug: true },
      },
    },
  },
  _count: {
    select: {
      resources: {
        where: { verificationStatus: { not: "taken_down" as const } },
      },
    },
  },
} as const;

const ARCHIVE_RESOURCE_INCLUDE = {
  course: {
    select: {
      id: true,
      title: true,
      code: true,
      departments: {
        select: {
          department: {
            select: { id: true, name: true, slug: true },
          },
        },
      },
    },
  },
  uploader: {
    select: { id: true, name: true, isAlumnus: true, avatarConfig: true },
  },
  verifiedBy: { select: { id: true, name: true } },
  tags: { select: { tag: { select: { name: true } } } },
  _count: { select: { comments: { where: { isRemoved: false } } } },
} as const;

function getParamId(value: string | string[] | undefined): string {
  return typeof value === "string" ? value : "";
}

export function createCourseRouter(deps: CourseRouterDeps): Router {
  const { prisma } = deps;
  const authMiddleware = createAuthMiddleware(
    () => deps.jwtSecret ?? env.jwtSecret
  );
  const router = Router();

  router.get("/", async (req, res, next) => {
    try {
      const deptParam =
        typeof req.query.department === "string"
          ? req.query.department.trim()
          : "";

      const where: Prisma.CourseWhereInput = {};
      if (deptParam) {
        const orConditions: Prisma.CourseDepartmentWhereInput[] = [
          { department: { slug: deptParam.toLowerCase() } },
        ];
        if (isValidUuid(deptParam)) {
          orConditions.unshift({ departmentId: deptParam });
        }
        where.departments = {
          some: { OR: orConditions },
        };
      }

      const courses = await prisma.course.findMany({
        where,
        orderBy: { code: "asc" },
        include: COURSE_INCLUDE,
      });

      res.json({
        success: true,
        message: "Courses fetched successfully!",
        data: courses.map(formatCourse),
      });
    } catch (error) {
      next(error);
    }
  });

  router.get("/:id/archive", async (req, res, next) => {
    try {
      const id = getParamId(req.params.id);
      if (!isValidUuid(id)) {
        res.status(400).json({
          success: false,
          message: "Invalid course id",
        });
        return;
      }

      const course = await prisma.course.findUnique({
        where: { id },
        include: COURSE_INCLUDE,
      });

      if (!course) {
        res.status(404).json({
          success: false,
          message: "Course not found",
        });
        return;
      }

      const where: Prisma.ResourceWhereInput = {
        courseId: id,
        verificationStatus: { not: "taken_down" },
      };

      const teacherName =
        typeof req.query.teacherName === "string"
          ? req.query.teacherName.trim()
          : "";
      if (teacherName) {
        where.teacherName = { contains: teacherName, mode: "insensitive" };
      }

      const type =
        typeof req.query.type === "string" ? req.query.type.trim() : "";
      if (type) {
        if (!(RESOURCE_TYPES as readonly string[]).includes(type)) {
          res.status(400).json({
            success: false,
            message: `Invalid resource type. Expected one of: ${RESOURCE_TYPES.join(", ")}`,
          });
          return;
        }
        where.resourceType = type as ResourceType;
      }

      const search =
        typeof req.query.search === "string" ? req.query.search.trim() : "";
      if (search) {
        where.OR = [
          { title: { contains: search, mode: "insensitive" } },
          { description: { contains: search, mode: "insensitive" } },
          { teacherName: { contains: search, mode: "insensitive" } },
        ];
      }

      const resources = await prisma.resource.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        omit: { publicId: true },
        include: ARCHIVE_RESOURCE_INCLUDE,
      });

      const formattedResources = resources.map(formatResource);
      const grouped = groupResourcesForArchive(formattedResources);

      res.json({
        success: true,
        data: {
          course: formatCourse(course),
          years: grouped.years,
          missingExams: grouped.missingExams,
          totalResources: grouped.totalResources,
        },
      });
    } catch (error) {
      next(error);
    }
  });

  router.get("/:id", async (req, res, next) => {
    try {
      const id = getParamId(req.params.id);
      if (!isValidUuid(id)) {
        res.status(400).json({
          success: false,
          message: "Invalid course id",
        });
        return;
      }

      const course = await prisma.course.findUnique({
        where: { id },
        include: COURSE_INCLUDE,
      });

      if (!course) {
        res.status(404).json({
          success: false,
          message: "Course not found",
        });
        return;
      }

      res.json({
        success: true,
        message: "Course found",
        data: formatCourse(course),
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
        const { title, code, departmentIds, department } = (req.body ?? {}) as {
          title?: unknown;
          code?: unknown;
          departmentIds?: unknown;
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

        const hasDepartmentIds = departmentIds !== undefined;
        let resolvedDepartmentIds: string[] = [];
        let legacyDepartmentName: string | null =
          typeof department === "string" ? department.trim() : null;

        if (hasDepartmentIds) {
          if (
            !Array.isArray(departmentIds) ||
            departmentIds.length === 0 ||
            departmentIds.some(
              (item) => typeof item !== "string" || !isValidUuid(item)
            )
          ) {
            res.status(400).json({
              success: false,
              message:
                "departmentIds must be a non-empty array of valid department UUIDs",
            });
            return;
          }

          resolvedDepartmentIds = [
            ...new Set(departmentIds.map((id: string) => id.trim())),
          ];

          const existingDepartments = await prisma.department.findMany({
            where: { id: { in: resolvedDepartmentIds } },
            select: { id: true, name: true },
          });

          if (existingDepartments.length !== resolvedDepartmentIds.length) {
            res.status(400).json({
              success: false,
              message: "One or more departmentIds do not exist",
            });
            return;
          }

          if (!legacyDepartmentName && existingDepartments.length > 0) {
            legacyDepartmentName = existingDepartments[0].name;
          }
        } else if (legacyDepartmentName) {
          const slug = slugifyDepartment(legacyDepartmentName);
          if (!slug) {
            res.status(400).json({
              success: false,
              message: "department must contain alphanumeric characters",
            });
            return;
          }
        } else {
          res.status(400).json({
            success: false,
            message: "At least one department is required (departmentIds)",
          });
          return;
        }

        const course = await prisma.$transaction(async (tx) => {
          let linkDepartmentIds = resolvedDepartmentIds;

          if (!hasDepartmentIds && legacyDepartmentName) {
            const slug = slugifyDepartment(legacyDepartmentName);
            const dept = await tx.department.upsert({
              where: { slug },
              update: {},
              create: {
                name: legacyDepartmentName,
                slug,
              },
            });
            linkDepartmentIds = [dept.id];
          }

          return tx.course.create({
            data: {
              title: (title as string).trim(),
              code: (code as string).trim().toUpperCase(),
              department: legacyDepartmentName,
              departments: {
                create: linkDepartmentIds.map((departmentId) => ({
                  departmentId,
                })),
              },
            },
            include: COURSE_INCLUDE,
          });
        });

        res.status(201).json({
          success: true,
          message: "Course created successfully!",
          data: formatCourse(course),
        });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}
