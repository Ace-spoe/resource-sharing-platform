import { Router, type RequestHandler } from "express";
import type { PrismaClient } from "../db/prisma";
import { createRequireVerified } from "../middleware/requireVerified";
import { recalculate } from "../utils/recalculate";
import { isValidUuid } from "../utils/validation";

const MAX_REVIEW_LENGTH = 500;

function getParamId(params: object, key = "id"): string {
  const value = (params as Record<string, string | string[] | undefined>)[key];
  return typeof value === "string" ? value : "";
}

export interface RatingRouterDeps {
  getPrisma: () => PrismaClient;
  authMiddleware: RequestHandler;
}

export function createRatingRouter({
  getPrisma,
  authMiddleware,
}: RatingRouterDeps): Router {
  const router = Router({ mergeParams: true });
  const requireVerified: RequestHandler = (req, res, next) =>
    createRequireVerified(getPrisma())(req, res, next);

  router.get("/", async (req, res, next) => {
    try {
      const id = getParamId(req.params);
      if (!isValidUuid(id)) {
        res.status(400).json({ success: false, message: "Invalid resource id" });
        return;
      }

      const resourceWithRatings = await getPrisma().resource.findUnique({
        where: { id },
        select: {
          id: true,
          title: true,
          resourceType: true,
          verificationStatus: true,
          avgRating: true,
          ratingCount: true,
          ratings: {
            select: {
              id: true,
              userId: true,
              user: { select: { id: true, name: true } },
              review: true,
              score: true,
              createdAt: true,
            },
            orderBy: { createdAt: "desc" },
          },
        },
      });

      if (
        !resourceWithRatings ||
        resourceWithRatings.verificationStatus === "taken_down"
      ) {
        res.status(404).json({ success: false, message: "Resource not found" });
        return;
      }

      const { verificationStatus: _status, avgRating, ...publicData } =
        resourceWithRatings;

      res.json({
        success: true,
        message: "Rating of the resource retrieved successfully!",
        data: {
          ...publicData,
          avgRating: Number(avgRating),
        },
      });
    } catch (error) {
      next(error);
    }
  });

  router.put("/", authMiddleware, requireVerified, async (req, res, next) => {
    try {
      if (!req.user) {
        res.status(401).json({ success: false, message: "Not authenticated" });
        return;
      }

      const resourceId = getParamId(req.params);
      if (!isValidUuid(resourceId)) {
        res.status(400).json({ success: false, message: "Invalid resource id" });
        return;
      }
      const { id: userId } = req.user;
      const { score, review } = (req.body ?? {}) as {
        score?: unknown;
        review?: unknown;
      };

      if (
        typeof score !== "number" ||
        !Number.isInteger(score) ||
        score < 1 ||
        score > 5
      ) {
        res.status(400).json({
          success: false,
          message: "Score must be a whole number between 1 and 5",
        });
        return;
      }
      if (review != null && typeof review !== "string") {
        res
          .status(400)
          .json({ success: false, message: "review must be a string" });
        return;
      }

      const cleanReview = review?.trim() || null;
      if (cleanReview && cleanReview.length > MAX_REVIEW_LENGTH) {
        res.status(400).json({
          success: false,
          message: `review must be at most ${MAX_REVIEW_LENGTH} characters`,
        });
        return;
      }

      const prisma = getPrisma();
      const resource = await prisma.resource.findUnique({
        where: { id: resourceId },
        select: { id: true, verificationStatus: true },
      });
      if (!resource || resource.verificationStatus === "taken_down") {
        res
          .status(404)
          .json({ success: false, message: "The resource does not exist" });
        return;
      }

      const result = await prisma.$transaction(async (tx) => {
        const saved = await tx.rating.upsert({
          where: { resourceId_userId: { resourceId, userId } },
          update: { score, review: cleanReview },
          create: { resourceId, userId, score, review: cleanReview },
        });
        await recalculate(tx, resourceId);
        const updatedResource = await tx.resource.findUnique({
          where: { id: resourceId },
          select: { avgRating: true, ratingCount: true },
        });
        return {
          ...saved,
          avgRating: Number(updatedResource?.avgRating ?? 0),
          ratingCount: updatedResource?.ratingCount ?? 0,
        };
      });

      res.json({
        success: true,
        message: "Rating saved",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  });

  router.delete("/", authMiddleware, requireVerified, async (req, res, next) => {
    try {
      if (!req.user) {
        res.status(401).json({ success: false, message: "Not authenticated" });
        return;
      }

      const resourceId = getParamId(req.params);
      if (!isValidUuid(resourceId)) {
        res.status(400).json({ success: false, message: "Invalid resource id" });
        return;
      }
      const { id: userId } = req.user;
      const prisma = getPrisma();

      const resource = await prisma.resource.findUnique({
        where: { id: resourceId },
        select: { id: true, verificationStatus: true },
      });
      if (!resource || resource.verificationStatus === "taken_down") {
        res
          .status(404)
          .json({ success: false, message: "The resource does not exist" });
        return;
      }

      await prisma.$transaction(async (tx) => {
        await tx.rating.delete({
          where: { resourceId_userId: { resourceId, userId } },
        });
        await recalculate(tx, resourceId);
      });

      res.status(204).end();
    } catch (error) {
      next(error);
    }
  });

  return router;
}
