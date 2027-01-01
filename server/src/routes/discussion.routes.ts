import { Router, type Request } from "express";
import jwt from "jsonwebtoken";
import type { PrismaClient } from "../../generated/prisma/client.ts";
import { env } from "../config/env";
import { createAuthMiddleware } from "../middleware/auth.middleware";
import { createRequireVerified } from "../middleware/requireVerified";
import {
  PUBLIC_AUTHOR_SELECT,
  buildCommentTree,
  evaluateAndAwardBadges,
} from "../services/badges";
import { checkCommunityRateLimit } from "../services/rateLimit";
import type { AuthUser } from "../types/express";
import {
  createResourceCommentSchema,
  firstZodError,
  normalizeAvatarConfig,
} from "../utils/communityValidation";
import { canModerateResource } from "../utils/moderationAuth";
import { ROLES, isValidUuid, type Role } from "../utils/validation";

export interface DiscussionRouterDeps {
  prisma: PrismaClient;
  jwtSecret?: string;
}

const MAX_COMMENT_DEPTH = 4;

function getParamId(params: object, key = "id"): string {
  const value = (params as Record<string, string | string[] | undefined>)[key];
  return typeof value === "string" ? value : "";
}

function tryGetOptionalUser(
  req: Request,
  getSecret: () => string
): AuthUser | null {
  if (req.user) return req.user;
  const header = req.headers.authorization ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return null;
  try {
    const secret = getSecret();
    if (!secret) return null;
    const decoded = jwt.verify(token, secret, { algorithms: ["HS256"] });
    if (
      typeof decoded === "object" &&
      decoded !== null &&
      "id" in decoded &&
      "role" in decoded &&
      typeof (decoded as { id: unknown }).id === "string" &&
      (ROLES as readonly string[]).includes(
        String((decoded as { role: unknown }).role)
      )
    ) {
      return {
        id: (decoded as { id: string }).id,
        role: (decoded as { role: Role }).role,
      };
    }
    return null;
  } catch {
    return null;
  }
}

async function computeCommentDepth(
  prisma: PrismaClient,
  parentId: string,
  expectedResourceId: string
): Promise<{ valid: boolean; depth: number; reason?: string }> {
  let currentId: string | null = parentId;
  let depth = 1;

  while (currentId) {
    const node: {
      id: string;
      resourceId: string;
      parentId: string | null;
      isRemoved: boolean;
    } | null = await prisma.resourceComment.findUnique({
      where: { id: currentId },
      select: { id: true, resourceId: true, parentId: true, isRemoved: true },
    });
    if (!node || node.resourceId !== expectedResourceId) {
      return { valid: false, depth, reason: "Parent comment not found" };
    }
    if (depth === 1 && node.isRemoved) {
      return {
        valid: false,
        depth,
        reason: "Cannot reply to a removed comment",
      };
    }
    if (!node.parentId) break;
    depth += 1;
    if (depth >= MAX_COMMENT_DEPTH) {
      return {
        valid: false,
        depth,
        reason: `Maximum reply depth of ${MAX_COMMENT_DEPTH} reached`,
      };
    }
    currentId = node.parentId;
  }

  return { valid: true, depth };
}

function formatPublicAuthor(author: {
  id: string;
  name: string;
  role: string;
  isAlumnus: boolean;
  graduationYear: number | null;
  displayTag: string | null;
  avatarConfig: unknown;
}) {
  return {
    id: author.id,
    name: author.name,
    role: author.role,
    isAlumnus: author.isAlumnus,
    graduationYear: author.graduationYear,
    displayTag: author.displayTag,
    avatarConfig: normalizeAvatarConfig(author.avatarConfig),
  };
}

export function createDiscussionRouter(deps: DiscussionRouterDeps): Router {
  const { prisma } = deps;
  const getSecret = () => deps.jwtSecret ?? env.jwtSecret;
  const authMiddleware = createAuthMiddleware(getSecret);
  const requireVerified = createRequireVerified(prisma);
  const router = Router();

  // ---------- GET /api/resources/:id/comments ----------
  router.get("/resources/:id/comments", async (req, res, next) => {
    try {
      const resourceId = getParamId(req.params);
      if (!isValidUuid(resourceId)) {
        res.status(400).json({ success: false, message: "Invalid resource id" });
        return;
      }

      const sortParam = req.query.sort === "new" ? "new" : "top";
      const resource = await prisma.resource.findUnique({
        where: { id: resourceId },
        select: { id: true, verificationStatus: true },
      });

      if (!resource || resource.verificationStatus === "taken_down") {
        res.status(404).json({ success: false, message: "Resource not found" });
        return;
      }

      const optionalUser = tryGetOptionalUser(req, getSecret);
      const rawComments = await prisma.resourceComment.findMany({
        where: { resourceId },
        include: {
          author: { select: PUBLIC_AUTHOR_SELECT },
          ...(optionalUser
            ? {
                votes: {
                  where: { userId: optionalUser.id },
                  select: { id: true },
                },
              }
            : {}),
        },
        orderBy: { createdAt: "asc" },
      });

      const normalized = rawComments.map((comment) => {
        const votes =
          "votes" in comment && Array.isArray(comment.votes)
            ? comment.votes
            : [];
        return {
          id: comment.id,
          resourceId: comment.resourceId,
          parentId: comment.parentId,
          pageNo: comment.isRemoved ? null : comment.pageNo,
          body: comment.isRemoved ? "[removed]" : comment.body,
          tag: comment.isRemoved ? "general" : comment.tag,
          upvotesCount: comment.isRemoved ? 0 : comment.upvotesCount,
          isAcceptedSolution: comment.isRemoved
            ? false
            : comment.isAcceptedSolution,
          isRemoved: comment.isRemoved,
          viewerHasVoted: votes.length > 0,
          author: comment.isRemoved ? null : formatPublicAuthor(comment.author),
          createdAt: comment.createdAt,
          updatedAt: comment.updatedAt,
        };
      });

      const tree = buildCommentTree(normalized, sortParam, MAX_COMMENT_DEPTH);
      const totalCount = normalized.filter((item) => !item.isRemoved).length;

      res.json({
        success: true,
        data: {
          resourceId,
          sort: sortParam,
          totalCount,
          comments: tree,
        },
      });
    } catch (error) {
      next(error);
    }
  });

  // ---------- POST /api/resources/:id/comments ----------
  router.post(
    "/resources/:id/comments",
    authMiddleware,
    requireVerified,
    async (req, res, next) => {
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

        const parsed = createResourceCommentSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
          res
            .status(400)
            .json({ success: false, message: firstZodError(parsed.error) });
          return;
        }

        const resource = await prisma.resource.findUnique({
          where: { id: resourceId },
          select: { id: true, verificationStatus: true, pageCount: true },
        });
        if (!resource || resource.verificationStatus === "taken_down") {
          res.status(404).json({ success: false, message: "Resource not found" });
          return;
        }

        const { body, parentId, pageNo, tag } = parsed.data;
        if (
          pageNo !== null &&
          pageNo !== undefined &&
          resource.pageCount &&
          pageNo > resource.pageCount
        ) {
          res.status(400).json({
            success: false,
            message: `pageNo must be between 1 and ${resource.pageCount}`,
          });
          return;
        }

        if (parentId) {
          const depthCheck = await computeCommentDepth(
            prisma,
            parentId,
            resourceId
          );
          if (!depthCheck.valid) {
            res.status(depthCheck.reason?.includes("not found") ? 404 : 400).json({
              success: false,
              message: depthCheck.reason ?? "Invalid parent comment",
            });
            return;
          }
        }

        const rate = await checkCommunityRateLimit(
          prisma,
          req.user.id,
          "community_comment",
          10
        );
        if (!rate.allowed) {
          res.status(429).json({
            success: false,
            message: "Too many comments. Please wait a minute and try again.",
          });
          return;
        }

        const created = await prisma.resourceComment.create({
          data: {
            resourceId,
            authorId: req.user.id,
            parentId: parentId ?? null,
            pageNo: pageNo ?? null,
            body,
            tag,
          },
          include: { author: { select: PUBLIC_AUTHOR_SELECT } },
        });

        if (tag === "errata") {
          await evaluateAndAwardBadges(prisma, req.user.id);
        }

        res.status(201).json({
          success: true,
          data: {
            id: created.id,
            resourceId: created.resourceId,
            parentId: created.parentId,
            pageNo: created.pageNo,
            body: created.body,
            tag: created.tag,
            upvotesCount: created.upvotesCount,
            isAcceptedSolution: created.isAcceptedSolution,
            isRemoved: created.isRemoved,
            viewerHasVoted: false,
            author: formatPublicAuthor(created.author),
            createdAt: created.createdAt,
            updatedAt: created.updatedAt,
            replies: [],
          },
        });
      } catch (error) {
        next(error);
      }
    }
  );

  // ---------- POST /api/comments/:id/vote ----------
  router.post(
    "/comments/:id/vote",
    authMiddleware,
    requireVerified,
    async (req, res, next) => {
      try {
        if (!req.user) {
          res.status(401).json({ success: false, message: "Not authenticated" });
          return;
        }

        const commentId = getParamId(req.params);
        if (!isValidUuid(commentId)) {
          res.status(400).json({ success: false, message: "Invalid comment id" });
          return;
        }

        const comment = await prisma.resourceComment.findUnique({
          where: { id: commentId },
          select: {
            id: true,
            authorId: true,
            isRemoved: true,
            resource: { select: { verificationStatus: true } },
          },
        });

        if (
          !comment ||
          comment.isRemoved ||
          comment.resource.verificationStatus === "taken_down"
        ) {
          res.status(404).json({ success: false, message: "Comment not found" });
          return;
        }

        const userId = req.user.id;
        const result = await prisma.$transaction(async (tx) => {
          const removed = await tx.resourceCommentVote.deleteMany({
            where: { commentId, userId },
          });

          if (removed.count > 0) {
            const updated = await tx.resourceComment.update({
              where: { id: commentId },
              data: { upvotesCount: { decrement: 1 } },
              select: { upvotesCount: true },
            });
            if (updated.upvotesCount < 0) {
              const clamped = await tx.resourceComment.update({
                where: { id: commentId },
                data: { upvotesCount: 0 },
                select: { upvotesCount: true },
              });
              return { voted: false, upvotesCount: clamped.upvotesCount };
            }
            return { voted: false, upvotesCount: updated.upvotesCount };
          }

          const inserted = await tx.resourceCommentVote.createMany({
            data: [{ commentId, userId }],
            skipDuplicates: true,
          });
          if (inserted.count === 0) {
            const current = await tx.resourceComment.findUnique({
              where: { id: commentId },
              select: { upvotesCount: true },
            });
            return { voted: true, upvotesCount: current?.upvotesCount ?? 0 };
          }
          const updated = await tx.resourceComment.update({
            where: { id: commentId },
            data: { upvotesCount: { increment: 1 } },
            select: { upvotesCount: true },
          });
          return { voted: true, upvotesCount: updated.upvotesCount };
        });

        if (result.voted) {
          await evaluateAndAwardBadges(prisma, comment.authorId);
        }

        res.json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    }
  );

  // ---------- PATCH /api/comments/:id/accept ----------
  router.patch(
    "/comments/:id/accept",
    authMiddleware,
    requireVerified,
    async (req, res, next) => {
      try {
        if (!req.user) {
          res.status(401).json({ success: false, message: "Not authenticated" });
          return;
        }

        const commentId = getParamId(req.params);
        if (!isValidUuid(commentId)) {
          res.status(400).json({ success: false, message: "Invalid comment id" });
          return;
        }

        const comment = await prisma.resourceComment.findUnique({
          where: { id: commentId },
          select: {
            id: true,
            authorId: true,
            resourceId: true,
            isRemoved: true,
            isAcceptedSolution: true,
            resource: {
              select: {
                uploaderId: true,
                verificationStatus: true,
              },
            },
          },
        });

        if (
          !comment ||
          comment.isRemoved ||
          comment.resource.verificationStatus === "taken_down"
        ) {
          res.status(404).json({ success: false, message: "Comment not found" });
          return;
        }

        const isUploader = comment.resource.uploaderId === req.user.id;
        const { allowed: isModerator } = await canModerateResource(
          prisma,
          req.user,
          comment.resourceId
        );

        if (!isUploader && !isModerator) {
          res.status(403).json({
            success: false,
            message:
              "Only the uploader, a scoped Moderator, or an Admin can mark a helpful solution",
          });
          return;
        }

        const nextAccepted = !comment.isAcceptedSolution;
        const updated = await prisma.resourceComment.update({
          where: { id: commentId },
          data: { isAcceptedSolution: nextAccepted },
          select: { id: true, isAcceptedSolution: true, tag: true },
        });

        if (nextAccepted) {
          await evaluateAndAwardBadges(prisma, comment.authorId);
        }

        res.json({ success: true, data: updated });
      } catch (error) {
        next(error);
      }
    }
  );

  // ---------- DELETE /api/comments/:id ----------
  router.delete("/comments/:id", authMiddleware, async (req, res, next) => {
    try {
      if (!req.user) {
        res.status(401).json({ success: false, message: "Not authenticated" });
        return;
      }

      const commentId = getParamId(req.params);
      if (!isValidUuid(commentId)) {
        res.status(400).json({ success: false, message: "Invalid comment id" });
        return;
      }

      const comment = await prisma.resourceComment.findUnique({
        where: { id: commentId },
        select: {
          id: true,
          authorId: true,
          resourceId: true,
          isRemoved: true,
          resource: { select: { verificationStatus: true } },
        },
      });

      if (
        !comment ||
        comment.isRemoved ||
        comment.resource.verificationStatus === "taken_down"
      ) {
        res.status(404).json({ success: false, message: "Comment not found" });
        return;
      }

      const isAuthor = comment.authorId === req.user.id;
      const { allowed: isModerator } = await canModerateResource(
        prisma,
        req.user,
        comment.resourceId
      );

      if (!isAuthor && !isModerator) {
        res.status(403).json({
          success: false,
          message: "You do not have permission to remove this comment",
        });
        return;
      }

      await prisma.resourceComment.update({
        where: { id: commentId },
        data: {
          isRemoved: true,
          removedById: req.user.id,
          removedAt: new Date(),
        },
      });

      res.json({ success: true, data: { id: commentId, isRemoved: true } });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
