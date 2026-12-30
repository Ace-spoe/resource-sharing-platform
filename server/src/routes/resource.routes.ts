import { Router, type RequestHandler } from "express";
import type { Prisma, ResourceType } from "../../generated/prisma/client.ts";
import type { StorageAdapter, UploadResult } from "../adapters/storage";
import type { PrismaClient } from "../db/prisma";
import upload from "../middleware/upload";
import { parseTags } from "../utils/parseTags";

const HIDDEN = { publicId: true } as const;

const WITH_TAGS = {
  tags: { select: { tag: { select: { name: true } } } },
} as const;

const RESOURCE_INCLUDE = {
  course: { select: { title: true, code: true } },
  uploader: { select: { id: true, name: true } },
  ...WITH_TAGS,
} as const;

interface ResourceWithTags {
  tags: Array<{ tag: { name: string } }>;
  [key: string]: unknown;
}

function formatResource<T extends ResourceWithTags>(resource: T) {
  return {
    ...resource,
    tags: resource.tags.map((rt) => rt.tag.name),
  };
}

function getParamId(value: string | string[] | undefined): string {
  return typeof value === "string" ? value : "";
}

export interface ResourceRouterDeps {
  getPrisma: () => PrismaClient;
  getStorage: () => StorageAdapter;
  authMiddleware: RequestHandler;
}

export function createResourceRouter({
  getPrisma,
  getStorage,
  authMiddleware,
}: ResourceRouterDeps): Router {
  const router = Router();

  async function destroyFile(publicId: string | null): Promise<void> {
    if (!publicId) return;
    try {
      await getStorage().deleteFile(publicId);
    } catch (error) {
      console.error("Storage cleanup failed for", publicId, error);
    }
  }

  // ---------- CREATE ----------
  router.post(
    "/",
    authMiddleware,
    upload.single("file"),
    async (req, res, next) => {
      let uploaded: UploadResult | null = null;
      try {
        if (!req.user) {
          res.status(401).json({ success: false, message: "Not authenticated" });
          return;
        }

        const body = (req.body ?? {}) as Record<string, unknown>;
        const { title, description, resourceType, courseId } = body;

        if (typeof title !== "string" || !title.trim()) {
          res.status(400).json({
            success: false,
            message: "title is required and must be a non-empty string",
          });
          return;
        }
        if (typeof resourceType !== "string" || !resourceType) {
          res
            .status(400)
            .json({ success: false, message: "resourceType is required" });
          return;
        }
        if (typeof courseId !== "string" || !courseId) {
          res
            .status(400)
            .json({ success: false, message: "courseId is required" });
          return;
        }
        if (description != null && typeof description !== "string") {
          res
            .status(400)
            .json({ success: false, message: "description must be a string" });
          return;
        }

        const tagNames = parseTags(body.tags);

        if (tagNames.length > 5) {
          res.status(400).json({
            success: false,
            message: "A resource can have at most 5 tags",
          });
          return;
        }
        if (tagNames.some((name) => name.length > 30)) {
          res.status(400).json({
            success: false,
            message: "Each tag must be 30 characters or fewer",
          });
          return;
        }

        if (!req.file || !req.file.buffer || !req.file.originalname) {
          res
            .status(400)
            .json({ success: false, message: "Please attach a valid file" });
          return;
        }

        uploaded = await getStorage().uploadFile(
          req.file.buffer,
          req.file.originalname,
          req.file.mimetype
        );

        const newResource = await getPrisma().resource.create({
          data: {
            title: title.trim(),
            description: description?.trim() || null,
            resourceType: resourceType as ResourceType,
            courseId,
            uploaderId: req.user.id,
            fileUrl: uploaded.secure_url,
            publicId: uploaded.public_id,
            tags: {
              create: tagNames.map((name) => ({
                tag: {
                  connectOrCreate: {
                    where: { name },
                    create: { name },
                  },
                },
              })),
            },
          },
          omit: HIDDEN,
          include: RESOURCE_INCLUDE,
        });

        res.status(201).json({
          success: true,
          message: "Resource added successfully!",
          data: formatResource(newResource),
        });
      } catch (error) {
        if (uploaded) await destroyFile(uploaded.public_id);
        next(error);
      }
    }
  );

  // ---------- LIST ----------
  router.get("/", async (req, res, next) => {
    try {
      const {
        course,
        type,
        tag,
        search,
        sort = "newest",
        page = "1",
        limit = "10",
      } = req.query;

      const pageStr = typeof page === "string" ? page : "1";
      const limitStr = typeof limit === "string" ? limit : "10";
      const sortKey = typeof sort === "string" ? sort : "newest";

      const pageNum = Math.max(1, parseInt(pageStr, 10) || 1);
      const limitNum = Math.min(50, Math.max(1, parseInt(limitStr, 10) || 10));
      const skip = (pageNum - 1) * limitNum;

      const where: Prisma.ResourceWhereInput = {};

      if (typeof course === "string" && course) where.courseId = course;
      if (typeof type === "string" && type) {
        where.resourceType = type as ResourceType;
      }
      if (typeof tag === "string" && tag.trim()) {
        where.tags = { some: { tag: { name: tag.trim().toLowerCase() } } };
      }
      if (typeof search === "string" && search.trim()) {
        const term = search.trim();
        where.OR = [
          { title: { contains: term, mode: "insensitive" } },
          { description: { contains: term, mode: "insensitive" } },
        ];
      }

      const sortMap: Record<string, Prisma.ResourceOrderByWithRelationInput[]> =
        {
          newest: [{ createdAt: "desc" }, { id: "asc" }],
          oldest: [{ createdAt: "asc" }, { id: "asc" }],
          top_rated: [
            { avgRating: "desc" },
            { ratingCount: "desc" },
            { createdAt: "desc" },
            { id: "asc" },
          ],
          popular: [
            { ratingCount: "desc" },
            { createdAt: "desc" },
            { id: "asc" },
          ],
        };

      const orderBy = Object.hasOwn(sortMap, sortKey)
        ? sortMap[sortKey]
        : sortMap.newest;

      const prisma = getPrisma();
      const [resources, total] = await Promise.all([
        prisma.resource.findMany({
          where,
          orderBy,
          skip,
          take: limitNum,
          include: RESOURCE_INCLUDE,
          omit: HIDDEN,
        }),
        prisma.resource.count({ where }),
      ]);

      res.json({
        success: true,
        message: resources.length
          ? "Resources retrieved successfully!"
          : "No resources found",
        data: resources.map(formatResource),
        pagination: {
          total,
          page: pageNum,
          limit: limitNum,
          totalPages: Math.ceil(total / limitNum),
          hasNextPage: pageNum * limitNum < total,
          hasPrevPage: pageNum > 1,
        },
      });
    } catch (error) {
      next(error);
    }
  });

  // ---------- GET ONE ----------
  router.get("/:id", async (req, res, next) => {
    try {
      const id = getParamId(req.params.id);

      const resource = await getPrisma().resource.findUnique({
        where: { id },
        include: RESOURCE_INCLUDE,
        omit: HIDDEN,
      });

      if (!resource) {
        res.status(404).json({ success: false, message: "Resource not found" });
        return;
      }

      res.json({
        success: true,
        message: "Resource found",
        data: formatResource(resource),
      });
    } catch (error) {
      next(error);
    }
  });

  // ---------- DELETE ----------
  router.delete("/:id", authMiddleware, async (req, res, next) => {
    try {
      if (!req.user) {
        res.status(401).json({ success: false, message: "Not authenticated" });
        return;
      }

      const id = getParamId(req.params.id);
      const { id: userId, role } = req.user;
      const prisma = getPrisma();

      const resource = await prisma.resource.findUnique({ where: { id } });

      if (!resource) {
        res.status(404).json({ success: false, message: "Resource not found" });
        return;
      }

      if (resource.uploaderId !== userId && role !== "admin") {
        res.status(403).json({
          success: false,
          message: "You are not allowed to delete this resource",
        });
        return;
      }

      await prisma.resource.delete({ where: { id } });
      await destroyFile(resource.publicId);

      res.status(204).send();
    } catch (error) {
      next(error);
    }
  });

  return router;
}
