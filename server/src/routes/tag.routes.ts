import { Router } from "express";
import type { Prisma, ResourceType } from "../../generated/prisma/client.ts";
import type { PrismaClient } from "../db/prisma";
import { isValidUuid, RESOURCE_TYPES } from "../utils/validation";

export function createTagRouter(getPrisma: () => PrismaClient): Router {
  const router = Router();

  router.get("/", async (req, res, next) => {
    try {
      const { course, type, tag } = req.query;
      const resourceFilter: Prisma.ResourceWhereInput = {
        verificationStatus: { not: "taken_down" },
      };

      if (typeof course === "string" && course.trim()) {
        const courseId = course.trim();
        if (!isValidUuid(courseId)) {
          res.status(400).json({
            success: false,
            message: "course must be a valid UUID",
          });
          return;
        }
        resourceFilter.courseId = courseId;
      }
      if (typeof type === "string" && type.trim()) {
        const typeValue = type.trim();
        if (!(RESOURCE_TYPES as readonly string[]).includes(typeValue)) {
          res.status(400).json({
            success: false,
            message: `Invalid resource type. Expected one of: ${RESOURCE_TYPES.join(", ")}`,
          });
          return;
        }
        resourceFilter.resourceType = typeValue as ResourceType;
      }
      if (typeof tag === "string" && tag.trim()) {
        resourceFilter.tags = {
          some: { tag: { name: tag.trim().toLowerCase() } },
        };
      }

      const where: Prisma.TagWhereInput = {
        resourceTags: { some: { resource: resourceFilter } },
      };

      const tags = await getPrisma().tag.findMany({
        where,
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      });

      res.json({
        success: true,
        message: tags.length
          ? "Tags retrieved successfully!"
          : "No tags found",
        data: tags,
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
