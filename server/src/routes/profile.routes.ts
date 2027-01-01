import { Router } from "express";
import type { PrismaClient } from "../../generated/prisma/client.ts";
import { env } from "../config/env";
import { createAuthMiddleware } from "../middleware/auth.middleware";
import {
  evaluateAndAwardBadges,
  gatherBadgeMetrics,
  getUserEarnedBadgeIds,
} from "../services/badges";
import {
  BADGE_CATALOG,
  findLockedAvatarSelections,
  firstZodError,
  normalizeAvatarConfig,
  updateProfileSchema,
} from "../utils/communityValidation";
import { isValidUuid } from "../utils/validation";

export interface ProfileRouterDeps {
  prisma: PrismaClient;
  jwtSecret?: string;
}

function getParamId(params: object, key = "id"): string {
  const value = (params as Record<string, string | string[] | undefined>)[key];
  return typeof value === "string" ? value : "";
}

export function createProfileRouter(deps: ProfileRouterDeps): Router {
  const { prisma } = deps;
  const authMiddleware = createAuthMiddleware(
    () => deps.jwtSecret ?? env.jwtSecret
  );
  const router = Router();

  // ---------- PATCH /api/users/me/profile (MUST stay before /:id/profile) ----------
  router.patch("/me/profile", authMiddleware, async (req, res, next) => {
    try {
      if (!req.user) {
        res.status(401).json({ success: false, message: "Not authenticated" });
        return;
      }

      const parsed = updateProfileSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res
          .status(400)
          .json({ success: false, message: firstZodError(parsed.error) });
        return;
      }

      const { bio, displayTag, avatarConfig } = parsed.data;
      if (avatarConfig) {
        // Ensure freshly earned badges (e.g. role=moderator/admin or verified uploads) are synced first.
        await evaluateAndAwardBadges(prisma, req.user.id);
        const earnedSet = await getUserEarnedBadgeIds(prisma, req.user.id);
        const locked = findLockedAvatarSelections(avatarConfig, earnedSet);
        if (locked.length > 0) {
          const first = locked[0];
          const badgeMeta = BADGE_CATALOG.find(
            (b) => b.id === first.requiredBadge
          );
          res.status(403).json({
            success: false,
            message: `Locked avatar item "${first.itemId}" in ${first.slot}. Earn the "${badgeMeta?.name ?? first.requiredBadge}" badge to unlock it.`,
            locked,
          });
          return;
        }
      }

      const updateData: {
        bio?: string | null;
        displayTag?: string | null;
        avatarConfig?: object;
      } = {};

      if (bio !== undefined) updateData.bio = bio ? bio : null;
      if (displayTag !== undefined) {
        updateData.displayTag = displayTag ? displayTag : null;
      }
      if (avatarConfig !== undefined) updateData.avatarConfig = avatarConfig;

      const updated = await prisma.user.update({
        where: { id: req.user.id },
        data: updateData,
        select: {
          id: true,
          name: true,
          role: true,
          isAlumnus: true,
          graduationYear: true,
          bio: true,
          displayTag: true,
          avatarConfig: true,
        },
      });

      res.json({
        success: true,
        data: {
          ...updated,
          avatarConfig: normalizeAvatarConfig(updated.avatarConfig),
        },
      });
    } catch (error) {
      next(error);
    }
  });

  // ---------- GET /api/users/:id/profile (strictly safe public fields — zero PII) ----------
  router.get("/:id/profile", async (req, res, next) => {
    try {
      const userId = getParamId(req.params);
      if (!isValidUuid(userId)) {
        res.status(400).json({ success: false, message: "Invalid user id" });
        return;
      }

      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          name: true,
          role: true,
          isAlumnus: true,
          graduationYear: true,
          bio: true,
          displayTag: true,
          avatarConfig: true,
          createdAt: true,
        },
      });

      if (!user) {
        res.status(404).json({ success: false, message: "User not found" });
        return;
      }

      await evaluateAndAwardBadges(prisma, userId);

      const [userBadges, metrics, resources, posts, comments] =
        await Promise.all([
          prisma.userBadge.findMany({
            where: { userId },
            select: { badgeId: true, awardedAt: true },
          }),
          gatherBadgeMetrics(prisma, userId),
          prisma.resource.findMany({
            where: {
              uploaderId: userId,
              verificationStatus: { not: "taken_down" },
            },
            orderBy: { createdAt: "desc" },
            take: 30,
            select: {
              id: true,
              title: true,
              resourceType: true,
              academicYear: true,
              semester: true,
              examType: true,
              verificationStatus: true,
              avgRating: true,
              ratingCount: true,
              createdAt: true,
              course: { select: { id: true, code: true, title: true } },
              _count: { select: { comments: { where: { isRemoved: false } } } },
            },
          }),
          prisma.coursePost.findMany({
            where: { authorId: userId, status: { not: "removed" } },
            orderBy: { createdAt: "desc" },
            take: 30,
            select: {
              id: true,
              courseId: true,
              type: true,
              title: true,
              status: true,
              upvotesCount: true,
              commentsCount: true,
              createdAt: true,
              course: { select: { id: true, code: true, title: true } },
            },
          }),
          prisma.resourceComment.findMany({
            where: {
              authorId: userId,
              isRemoved: false,
              resource: { verificationStatus: { not: "taken_down" } },
            },
            orderBy: { createdAt: "desc" },
            take: 30,
            select: {
              id: true,
              resourceId: true,
              pageNo: true,
              body: true,
              tag: true,
              upvotesCount: true,
              isAcceptedSolution: true,
              createdAt: true,
              resource: {
                select: {
                  id: true,
                  title: true,
                  course: { select: { id: true, code: true, title: true } },
                },
              },
            },
          }),
        ]);

      const earnedMap = new Map(
        userBadges.map((row) => [row.badgeId, row.awardedAt])
      );

      const badges = BADGE_CATALOG.map((badge) => ({
        ...badge,
        earned: earnedMap.has(badge.id),
        awardedAt: earnedMap.get(badge.id) ?? null,
      }));

      res.json({
        success: true,
        data: {
          user: {
            id: user.id,
            name: user.name,
            role: user.role,
            isAlumnus: user.isAlumnus,
            graduationYear: user.graduationYear,
            bio: user.bio,
            displayTag: user.displayTag,
            avatarConfig: normalizeAvatarConfig(user.avatarConfig),
            createdAt: user.createdAt,
          },
          stats: {
            verifiedUploads: metrics?.verifiedUploads ?? 0,
            totalUploads: metrics?.nonTakenDownUploads ?? 0,
            helpfulSolutions: metrics?.acceptedSolutions ?? 0,
            requestsFulfilled: metrics?.requestsFulfilled ?? 0,
            totalUpvotes: metrics?.totalUpvotes ?? 0,
          },
          badges,
          resources: resources.map((item) => ({
            id: item.id,
            title: item.title,
            resourceType: item.resourceType,
            academicYear: item.academicYear,
            semester: item.semester,
            examType: item.examType,
            verificationStatus: item.verificationStatus,
            avgRating: Number(item.avgRating ?? 0),
            ratingCount: item.ratingCount,
            commentCount: item._count.comments,
            course: item.course,
            createdAt: item.createdAt,
          })),
          posts,
          comments,
        },
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
