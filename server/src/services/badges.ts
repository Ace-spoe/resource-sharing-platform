import type { PrismaClient } from "../../generated/prisma/client.ts";
import {
  BADGE_CATALOG,
  type BadgeId,
} from "../utils/communityValidation";

export const PUBLIC_AUTHOR_SELECT = {
  id: true,
  name: true,
  role: true,
  isAlumnus: true,
  graduationYear: true,
  displayTag: true,
  avatarConfig: true,
} as const;

export interface ComputedBadgeMetrics {
  role: string;
  nonTakenDownUploads: number;
  verifiedUploads: number;
  errataCount: number;
  acceptedSolutions: number;
  requestsFulfilled: number;
  totalUpvotes: number;
}

/**
 * Pure badge eligibility evaluator (easy to table-test without mocking DB internals).
 */
export function computeEarnedBadgeIds(
  metrics: ComputedBadgeMetrics
): BadgeId[] {
  const earned: BadgeId[] = [];
  if (metrics.nonTakenDownUploads >= 1) earned.push("first_archive");
  if (metrics.verifiedUploads >= 1) earned.push("verified_contributor");
  if (metrics.verifiedUploads >= 5) earned.push("archive_pillar");
  if (metrics.errataCount >= 1) earned.push("errata_spotter");
  if (metrics.acceptedSolutions >= 1) earned.push("solution_sharer");
  if (metrics.requestsFulfilled >= 1) earned.push("request_fulfiller");
  if (metrics.totalUpvotes >= 10) earned.push("trusted_helper");
  if (metrics.role === "moderator" || metrics.role === "admin") {
    earned.push("course_steward");
  }
  return earned;
}

/**
 * Idempotently seeds the 8 CampArc archival badges into the badges table.
 */
export async function seedBadges(prisma: PrismaClient): Promise<void> {
  for (const badge of BADGE_CATALOG) {
    await prisma.badge.upsert({
      where: { id: badge.id },
      create: {
        id: badge.id,
        name: badge.name,
        description: badge.description,
        criteria: badge.criteria,
        icon: badge.icon,
        sortOrder: badge.sortOrder,
      },
      update: {
        name: badge.name,
        description: badge.description,
        criteria: badge.criteria,
        icon: badge.icon,
        sortOrder: badge.sortOrder,
      },
    });
  }
}

export async function gatherBadgeMetrics(
  prisma: PrismaClient,
  userId: string
): Promise<ComputedBadgeMetrics | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true },
  });
  if (!user) return null;

  const [
    nonTakenDownUploads,
    verifiedUploads,
    errataComments,
    errataPosts,
    acceptedSolutions,
    requestsFulfilled,
    resourceCommentAgg,
    postAgg,
    postCommentAgg,
  ] = await Promise.all([
    prisma.resource.count({
      where: { uploaderId: userId, verificationStatus: { not: "taken_down" } },
    }),
    prisma.resource.count({
      where: { uploaderId: userId, verificationStatus: "verified" },
    }),
    prisma.resourceComment.count({
      where: {
        authorId: userId,
        tag: "errata",
        isRemoved: false,
        resource: { verificationStatus: { not: "taken_down" } },
      },
    }),
    prisma.coursePost.count({
      where: {
        authorId: userId,
        type: "errata",
        status: { not: "removed" },
      },
    }),
    prisma.resourceComment.count({
      where: {
        authorId: userId,
        isAcceptedSolution: true,
        isRemoved: false,
        resource: { verificationStatus: { not: "taken_down" } },
      },
    }),
    prisma.coursePost.count({
      where: {
        status: "fulfilled",
        fulfilledByResource: {
          uploaderId: userId,
          verificationStatus: { not: "taken_down" },
        },
      },
    }),
    prisma.resourceComment.aggregate({
      where: {
        authorId: userId,
        isRemoved: false,
        resource: { verificationStatus: { not: "taken_down" } },
      },
      _sum: { upvotesCount: true },
    }),
    prisma.coursePost.aggregate({
      where: { authorId: userId, status: { not: "removed" } },
      _sum: { upvotesCount: true },
    }),
    prisma.coursePostComment.aggregate({
      where: {
        authorId: userId,
        isRemoved: false,
        post: { status: { not: "removed" } },
      },
      _sum: { upvotesCount: true },
    }),
  ]);

  const totalUpvotes =
    (resourceCommentAgg._sum.upvotesCount ?? 0) +
    (postAgg._sum.upvotesCount ?? 0) +
    (postCommentAgg._sum.upvotesCount ?? 0);

  return {
    role: user.role,
    nonTakenDownUploads,
    verifiedUploads,
    errataCount: errataComments + errataPosts,
    acceptedSolutions,
    requestsFulfilled,
    totalUpvotes,
  };
}

/**
 * Evaluates all 8 badges for a user and idempotently inserts newly earned UserBadge rows.
 * Safe to invoke after uploads, verification, accepted solutions, fulfillments, and upvotes.
 */
export async function evaluateAndAwardBadges(
  prisma: PrismaClient,
  userId: string
): Promise<BadgeId[]> {
  if (
    typeof (prisma as { userBadge?: { findMany?: unknown } }).userBadge
      ?.findMany !== "function"
  ) {
    return [];
  }
  try {
    const metrics = await gatherBadgeMetrics(prisma, userId);
    if (!metrics) return [];

    const earned = computeEarnedBadgeIds(metrics);
    const earnedSet = new Set<string>(earned);

    const existing = await prisma.userBadge.findMany({
      where: { userId },
      select: { badgeId: true },
    });
    const existingSet = new Set(existing.map((row) => row.badgeId));
    const toAward = earned.filter((badgeId) => !existingSet.has(badgeId));
    const toRevoke = [...existingSet].filter(
      (badgeId) => !earnedSet.has(badgeId)
    );

    if (toAward.length > 0) {
      await prisma.userBadge.createMany({
        data: toAward.map((badgeId) => ({ userId, badgeId })),
        skipDuplicates: true,
      });
    }
    if (toRevoke.length > 0) {
      await prisma.userBadge.deleteMany({
        where: { userId, badgeId: { in: toRevoke } },
      });
    }

    return earned;
  } catch (error) {
    // Keep mutations resilient if a minimal unit-test prisma stub omits badge tables.
    console.error("evaluateAndAwardBadges failed for", userId, error);
    return [];
  }
}

export async function getUserEarnedBadgeIds(
  prisma: PrismaClient,
  userId: string
): Promise<Set<string>> {
  const rows = await prisma.userBadge.findMany({
    where: { userId },
    select: { badgeId: true },
  });
  return new Set(rows.map((row) => row.badgeId));
}

export interface TreeNodeBase {
  id: string;
  parentId: string | null;
  isRemoved: boolean;
  upvotesCount: number;
  createdAt: Date | string;
}

export interface TreeNodeWithReplies<T extends TreeNodeBase> {
  node: T;
  replies: Array<TreeNodeWithReplies<T>>;
}

/**
 * Builds a depth-capped comment tree (default max depth 4: roots are depth 0, deepest reply is depth 3).
 * Soft-removed nodes with zero live descendants are omitted; those with live descendants remain as placeholders.
 */
export function buildCommentTree<T extends TreeNodeBase>(
  items: T[],
  sort: "top" | "new" = "top",
  maxDepth = 4
): Array<T & { replies: Array<T & { replies: unknown[] }> }> {
  type Node = T & { replies: Node[] };

  const byId = new Map<string, Node>();
  for (const item of items) {
    byId.set(item.id, { ...item, replies: [] });
  }

  const roots: Node[] = [];
  for (const item of items) {
    const node = byId.get(item.id)!;
    if (item.parentId && byId.has(item.parentId)) {
      byId.get(item.parentId)!.replies.push(node);
    } else {
      roots.push(node);
    }
  }

  const compareNodes = (a: Node, b: Node): number => {
    if (sort === "top") {
      if (b.upvotesCount !== a.upvotesCount) {
        return b.upvotesCount - a.upvotesCount;
      }
    }
    const ta = new Date(a.createdAt).getTime();
    const tb = new Date(b.createdAt).getTime();
    return tb - ta;
  };

  function pruneAndSort(nodes: Node[], depth: number): Node[] {
    const kept: Node[] = [];
    for (const node of nodes) {
      node.replies =
        depth + 1 >= maxDepth ? [] : pruneAndSort(node.replies, depth + 1);
      if (node.isRemoved && node.replies.length === 0) {
        continue;
      }
      kept.push(node);
    }
    kept.sort(compareNodes);
    return kept;
  }

  return pruneAndSort(roots, 0);
}
