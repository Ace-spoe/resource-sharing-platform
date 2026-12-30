import { Router } from "express";
import type { Prisma, ResourceType } from "../../generated/prisma/client.ts";
import type { PrismaClient } from "../db/prisma";

export function createTagRouter(getPrisma: () => PrismaClient): Router {
  const router = Router();

  router.get("/", async (req, res, next) => {
    try {
      const { course, type, tag } = req.query;
      const resourceFilter: Prisma.ResourceWhereInput = {};

      if (typeof course === "string" && course) {
        resourceFilter.courseId = course;
      }
      if (typeof type === "string" && type) {
        resourceFilter.resourceType = type as ResourceType;
      }
      if (typeof tag === "string" && tag.trim()) {
        resourceFilter.tags = {
          some: { tag: { name: tag.trim().toLowerCase() } },
        };
      }

      const where: Prisma.TagWhereInput = Object.keys(resourceFilter).length
        ? { resourceTags: { some: { resource: resourceFilter } } }
        : {};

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
