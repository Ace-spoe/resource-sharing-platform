import { Router, type Request } from "express";
import jwt from "jsonwebtoken";
import type {
  CoursePostStatus,
  CoursePostType,
  Prisma,
  PrismaClient,
} from "../../generated/prisma/client.ts";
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
  COURSE_POST_STATUSES,
  COURSE_POST_TYPES,
  createCoursePostCommentSchema,
  createCoursePostSchema,
  firstZodError,
  fulfillPostSchema,
  normalizeAvatarConfig,
} from "../utils/communityValidation";
import { canModerateCourse } from "../utils/moderationAuth";
import { ROLES, isValidUuid, type Role } from "../utils/validation";

export interface CoursePostRouterDeps {
  prisma: PrismaClient;
  jwtSecret?: string;
}

const MAX_COMMENT_DEPTH = 4;

const RESOURCE_REF_SELECT = {
  id: true,
  title: true,
  resourceType: true,
  academicYear: true,
  semester: true,
  examType: true,
  verificationStatus: true,
} as const;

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

function stripTakenDownResourceRef<
  T extends { verificationStatus: string } | null | undefined
>(ref: T): T | null {
  if (!ref || ref.verificationStatus === "taken_down") {
    return null;
  }
  return ref;
}

async function computePostCommentDepth(
  prisma: PrismaClient,
  parentId: string,
  expectedPostId: string
): Promise<{ valid: boolean; depth: number; reason?: string }> {
  let currentId: string | null = parentId;
  let depth = 1;

  while (currentId) {
    const node: {
      id: string;
      postId: string;
      parentId: string | null;
      isRemoved: boolean;
    } | null = await prisma.coursePostComment.findUnique({
      where: { id: currentId },
      select: { id: true, postId: true, parentId: true, isRemoved: true },
    });
    if (!node || node.postId !== expectedPostId) {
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

export function createCoursePostRouter(deps: CoursePostRouterDeps): Router {
  const { prisma } = deps;
  const getSecret = () => deps.jwtSecret ?? env.jwtSecret;
  const authMiddleware = createAuthMiddleware(getSecret);
  const requireVerified = createRequireVerified(prisma);
  const router = Router();

  // ---------- GET /api/courses/:id/contributors ----------
  router.get("/courses/:id/contributors", async (req, res, next) => {
    try {
      const courseId = getParamId(req.params);
      if (!isValidUuid(courseId)) {
        res.status(400).json({ success: false, message: "Invalid course id" });
        return;
      }

      const course = await prisma.course.findUnique({
        where: { id: courseId },
        select: { id: true },
      });
      if (!course) {
        res.status(404).json({ success: false, message: "Course not found" });
        return;
      }

      const resources = await prisma.resource.findMany({
        where: {
          courseId,
          verificationStatus: { not: "taken_down" },
          uploaderId: { not: null },
        },
        select: {
          uploaderId: true,
          verificationStatus: true,
          uploader: { select: PUBLIC_AUTHOR_SELECT },
        },
      });

      const byUser = new Map<
        string,
        {
          author: ReturnType<typeof formatPublicAuthor>;
          verifiedUploads: number;
          totalUploads: number;
        }
      >();

      for (const item of resources) {
        if (!item.uploaderId || !item.uploader) continue;
        const entry = byUser.get(item.uploaderId) ?? {
          author: formatPublicAuthor(item.uploader),
          verifiedUploads: 0,
          totalUploads: 0,
        };
        entry.totalUploads += 1;
        if (item.verificationStatus === "verified") {
          entry.verifiedUploads += 1;
        }
        byUser.set(item.uploaderId, entry);
      }

      const contributors = [...byUser.values()]
        .filter((entry) => entry.verifiedUploads > 0)
        .sort((a, b) => {
          if (b.verifiedUploads !== a.verifiedUploads) {
            return b.verifiedUploads - a.verifiedUploads;
          }
          return b.totalUploads - a.totalUploads;
        })
        .slice(0, 5)
        .map((entry) => ({
          user: entry.author,
          verifiedUploads: entry.verifiedUploads,
          totalUploads: entry.totalUploads,
        }));

      res.json({ success: true, data: contributors });
    } catch (error) {
      next(error);
    }
  });

  // ---------- GET /api/courses/:id/posts ----------
  router.get("/courses/:id/posts", async (req, res, next) => {
    try {
      const courseId = getParamId(req.params);
      if (!isValidUuid(courseId)) {
        res.status(400).json({ success: false, message: "Invalid course id" });
        return;
      }

      const course = await prisma.course.findUnique({
        where: { id: courseId },
        select: { id: true },
      });
      if (!course) {
        res.status(404).json({ success: false, message: "Course not found" });
        return;
      }

      const where: Prisma.CoursePostWhereInput = {
        courseId,
        status: { not: "removed" },
      };

      const rawType = typeof req.query.type === "string" ? req.query.type.trim() : "";
      if (rawType) {
        if (!(COURSE_POST_TYPES as readonly string[]).includes(rawType)) {
          res.status(400).json({
            success: false,
            message: `type must be one of: ${COURSE_POST_TYPES.join(", ")}`,
          });
          return;
        }
        where.type = rawType as CoursePostType;
      }

      const rawStatus =
        typeof req.query.status === "string" ? req.query.status.trim() : "";
      if (rawStatus) {
        if (
          rawStatus === "removed" ||
          !(COURSE_POST_STATUSES as readonly string[]).includes(rawStatus)
        ) {
          res.status(400).json({
            success: false,
            message: "status must be one of: open, answered, fulfilled",
          });
          return;
        }
        where.status = rawStatus as CoursePostStatus;
      }

      const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
      if (q) {
        where.OR = [
          { title: { contains: q, mode: "insensitive" } },
          { body: { contains: q, mode: "insensitive" } },
        ];
      }

      const sort =
        req.query.sort === "new"
          ? "new"
          : req.query.sort === "discussed"
          ? "discussed"
          : "top";

      const orderBy: Prisma.CoursePostOrderByWithRelationInput[] =
        sort === "new"
          ? [{ createdAt: "desc" }]
          : sort === "discussed"
          ? [{ commentsCount: "desc" }, { createdAt: "desc" }]
          : [{ upvotesCount: "desc" }, { createdAt: "desc" }];

      const optionalUser = tryGetOptionalUser(req, getSecret);
      const posts = await prisma.coursePost.findMany({
        where,
        orderBy,
        include: {
          author: { select: PUBLIC_AUTHOR_SELECT },
          course: { select: { id: true, code: true, title: true } },
          linkedResource: { select: RESOURCE_REF_SELECT },
          fulfilledByResource: { select: RESOURCE_REF_SELECT },
          ...(optionalUser
            ? {
                votes: {
                  where: { userId: optionalUser.id },
                  select: { id: true },
                },
              }
            : {}),
        },
      });

      const data = posts.map((post) => {
        const votes =
          "votes" in post && Array.isArray(post.votes) ? post.votes : [];
        return {
          id: post.id,
          courseId: post.courseId,
          course: post.course,
          type: post.type,
          title: post.title,
          body: post.body,
          linkedResourceId: post.linkedResource
            ? stripTakenDownResourceRef(post.linkedResource)?.id ?? null
            : null,
          linkedResource: stripTakenDownResourceRef(post.linkedResource),
          linkedPageNo: stripTakenDownResourceRef(post.linkedResource)
            ? post.linkedPageNo
            : null,
          requestedAcademicYear: post.requestedAcademicYear,
          requestedSemester: post.requestedSemester,
          requestedExamType: post.requestedExamType,
          fulfilledByResourceId: post.fulfilledByResource
            ? stripTakenDownResourceRef(post.fulfilledByResource)?.id ?? null
            : null,
          fulfilledByResource: stripTakenDownResourceRef(post.fulfilledByResource),
          status:
            post.status === "fulfilled" &&
            !stripTakenDownResourceRef(post.fulfilledByResource)
              ? "open"
              : post.status,
          upvotesCount: post.upvotesCount,
          commentsCount: post.commentsCount,
          viewerHasVoted: votes.length > 0,
          author: formatPublicAuthor(post.author),
          createdAt: post.createdAt,
          updatedAt: post.updatedAt,
        };
      });

      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  });

  // ---------- POST /api/courses/:id/posts ----------
  router.post(
    "/courses/:id/posts",
    authMiddleware,
    requireVerified,
    async (req, res, next) => {
      try {
        if (!req.user) {
          res.status(401).json({ success: false, message: "Not authenticated" });
          return;
        }

        const courseId = getParamId(req.params);
        if (!isValidUuid(courseId)) {
          res.status(400).json({ success: false, message: "Invalid course id" });
          return;
        }

        const parsed = createCoursePostSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
          res
            .status(400)
            .json({ success: false, message: firstZodError(parsed.error) });
          return;
        }

        const course = await prisma.course.findUnique({
          where: { id: courseId },
          select: { id: true },
        });
        if (!course) {
          res.status(404).json({ success: false, message: "Course not found" });
          return;
        }

        const data = parsed.data;
        if (data.linkedResourceId) {
          const linked = await prisma.resource.findUnique({
            where: { id: data.linkedResourceId },
            select: {
              id: true,
              courseId: true,
              verificationStatus: true,
              pageCount: true,
            },
          });
          if (
            !linked ||
            linked.courseId !== courseId ||
            linked.verificationStatus === "taken_down"
          ) {
            res.status(404).json({
              success: false,
              message: "Linked Study Resource not found in this course",
            });
            return;
          }
          if (
            data.linkedPageNo !== null &&
            data.linkedPageNo !== undefined &&
            linked.pageCount &&
            data.linkedPageNo > linked.pageCount
          ) {
            res.status(400).json({
              success: false,
              message: `linkedPageNo must be between 1 and ${linked.pageCount}`,
            });
            return;
          }
        }

        const rate = await checkCommunityRateLimit(
          prisma,
          req.user.id,
          "community_post",
          5
        );
        if (!rate.allowed) {
          res.status(429).json({
            success: false,
            message: "Too many posts created. Please wait a minute and try again.",
          });
          return;
        }

        const created = await prisma.coursePost.create({
          data: {
            courseId,
            authorId: req.user.id,
            type: data.type,
            title: data.title,
            body: data.body,
            linkedResourceId: data.linkedResourceId ?? null,
            linkedPageNo: data.linkedResourceId ? data.linkedPageNo ?? null : null,
            requestedAcademicYear:
              data.type === "resource_request"
                ? data.requestedAcademicYear ?? null
                : null,
            requestedSemester:
              data.type === "resource_request"
                ? data.requestedSemester ?? null
                : null,
            requestedExamType:
              data.type === "resource_request"
                ? data.requestedExamType ?? null
                : null,
            status: "open",
          },
          include: {
            author: { select: PUBLIC_AUTHOR_SELECT },
            course: { select: { id: true, code: true, title: true } },
            linkedResource: { select: RESOURCE_REF_SELECT },
            fulfilledByResource: { select: RESOURCE_REF_SELECT },
          },
        });

        if (data.type === "errata") {
          await evaluateAndAwardBadges(prisma, req.user.id);
        }

        res.status(201).json({
          success: true,
          data: {
            id: created.id,
            courseId: created.courseId,
            course: created.course,
            type: created.type,
            title: created.title,
            body: created.body,
            linkedResourceId: created.linkedResourceId,
            linkedResource: stripTakenDownResourceRef(created.linkedResource),
            linkedPageNo: created.linkedPageNo,
            requestedAcademicYear: created.requestedAcademicYear,
            requestedSemester: created.requestedSemester,
            requestedExamType: created.requestedExamType,
            fulfilledByResourceId: created.fulfilledByResourceId,
            fulfilledByResource: stripTakenDownResourceRef(
              created.fulfilledByResource
            ),
            status: created.status,
            upvotesCount: created.upvotesCount,
            commentsCount: created.commentsCount,
            viewerHasVoted: false,
            author: formatPublicAuthor(created.author),
            createdAt: created.createdAt,
            updatedAt: created.updatedAt,
          },
        });
      } catch (error) {
        next(error);
      }
    }
  );

  // ---------- GET /api/posts/:id ----------
  router.get("/posts/:id", async (req, res, next) => {
    try {
      const postId = getParamId(req.params);
      if (!isValidUuid(postId)) {
        res.status(400).json({ success: false, message: "Invalid post id" });
        return;
      }

      const sortParam = req.query.sort === "new" ? "new" : "top";
      const optionalUser = tryGetOptionalUser(req, getSecret);

      const post = await prisma.coursePost.findUnique({
        where: { id: postId },
        include: {
          author: { select: PUBLIC_AUTHOR_SELECT },
          course: { select: { id: true, code: true, title: true } },
          linkedResource: { select: RESOURCE_REF_SELECT },
          fulfilledByResource: { select: RESOURCE_REF_SELECT },
          ...(optionalUser
            ? {
                votes: {
                  where: { userId: optionalUser.id },
                  select: { id: true },
                },
              }
            : {}),
          comments: {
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
          },
        },
      });

      if (!post || post.status === "removed") {
        res.status(404).json({ success: false, message: "Post not found" });
        return;
      }

      const postVotes =
        "votes" in post && Array.isArray(post.votes) ? post.votes : [];
      const normalizedComments = post.comments.map((comment) => {
        const votes =
          "votes" in comment && Array.isArray(comment.votes)
            ? comment.votes
            : [];
        return {
          id: comment.id,
          postId: comment.postId,
          parentId: comment.parentId,
          body: comment.isRemoved ? "[removed]" : comment.body,
          upvotesCount: comment.isRemoved ? 0 : comment.upvotesCount,
          isRemoved: comment.isRemoved,
          viewerHasVoted: votes.length > 0,
          author: comment.isRemoved ? null : formatPublicAuthor(comment.author),
          createdAt: comment.createdAt,
          updatedAt: comment.updatedAt,
        };
      });

      const linkedRef = stripTakenDownResourceRef(post.linkedResource);
      const fulfilledRef = stripTakenDownResourceRef(post.fulfilledByResource);

      res.json({
        success: true,
        data: {
          id: post.id,
          courseId: post.courseId,
          course: post.course,
          type: post.type,
          title: post.title,
          body: post.body,
          linkedResourceId: linkedRef?.id ?? null,
          linkedResource: linkedRef,
          linkedPageNo: linkedRef ? post.linkedPageNo : null,
          requestedAcademicYear: post.requestedAcademicYear,
          requestedSemester: post.requestedSemester,
          requestedExamType: post.requestedExamType,
          fulfilledByResourceId: fulfilledRef?.id ?? null,
          fulfilledByResource: fulfilledRef,
          status:
            post.status === "fulfilled" && !fulfilledRef ? "open" : post.status,
          upvotesCount: post.upvotesCount,
          commentsCount: post.commentsCount,
          viewerHasVoted: postVotes.length > 0,
          author: formatPublicAuthor(post.author),
          createdAt: post.createdAt,
          updatedAt: post.updatedAt,
          comments: buildCommentTree(
            normalizedComments,
            sortParam,
            MAX_COMMENT_DEPTH
          ),
        },
      });
    } catch (error) {
      next(error);
    }
  });

  // ---------- POST /api/posts/:id/comments ----------
  router.post(
    "/posts/:id/comments",
    authMiddleware,
    requireVerified,
    async (req, res, next) => {
      try {
        if (!req.user) {
          res.status(401).json({ success: false, message: "Not authenticated" });
          return;
        }

        const postId = getParamId(req.params);
        if (!isValidUuid(postId)) {
          res.status(400).json({ success: false, message: "Invalid post id" });
          return;
        }

        const parsed = createCoursePostCommentSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
          res
            .status(400)
            .json({ success: false, message: firstZodError(parsed.error) });
          return;
        }

        const post = await prisma.coursePost.findUnique({
          where: { id: postId },
          select: { id: true, status: true },
        });
        if (!post || post.status === "removed") {
          res.status(404).json({ success: false, message: "Post not found" });
          return;
        }

        if (parsed.data.parentId) {
          const depthCheck = await computePostCommentDepth(
            prisma,
            parsed.data.parentId,
            postId
          );
          if (!depthCheck.valid) {
            res
              .status(depthCheck.reason?.includes("not found") ? 404 : 400)
              .json({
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
            message: "Too many replies. Please wait a minute and try again.",
          });
          return;
        }

        const created = await prisma.$transaction(async (tx) => {
          const reply = await tx.coursePostComment.create({
            data: {
              postId,
              authorId: req.user!.id,
              parentId: parsed.data.parentId ?? null,
              body: parsed.data.body,
            },
            include: { author: { select: PUBLIC_AUTHOR_SELECT } },
          });
          await tx.coursePost.update({
            where: { id: postId },
            data: { commentsCount: { increment: 1 } },
          });
          return reply;
        });

        res.status(201).json({
          success: true,
          data: {
            id: created.id,
            postId: created.postId,
            parentId: created.parentId,
            body: created.body,
            upvotesCount: created.upvotesCount,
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

  // ---------- POST /api/posts/:id/vote ----------
  router.post(
    "/posts/:id/vote",
    authMiddleware,
    requireVerified,
    async (req, res, next) => {
      try {
        if (!req.user) {
          res.status(401).json({ success: false, message: "Not authenticated" });
          return;
        }

        const postId = getParamId(req.params);
        if (!isValidUuid(postId)) {
          res.status(400).json({ success: false, message: "Invalid post id" });
          return;
        }

        const post = await prisma.coursePost.findUnique({
          where: { id: postId },
          select: { id: true, authorId: true, status: true },
        });
        if (!post || post.status === "removed") {
          res.status(404).json({ success: false, message: "Post not found" });
          return;
        }

        const userId = req.user.id;
        const result = await prisma.$transaction(async (tx) => {
          const removed = await tx.coursePostVote.deleteMany({
            where: { postId, userId },
          });

          if (removed.count > 0) {
            const updated = await tx.coursePost.update({
              where: { id: postId },
              data: { upvotesCount: { decrement: 1 } },
              select: { upvotesCount: true },
            });
            if (updated.upvotesCount < 0) {
              const clamped = await tx.coursePost.update({
                where: { id: postId },
                data: { upvotesCount: 0 },
                select: { upvotesCount: true },
              });
              return { voted: false, upvotesCount: clamped.upvotesCount };
            }
            return { voted: false, upvotesCount: updated.upvotesCount };
          }

          const inserted = await tx.coursePostVote.createMany({
            data: [{ postId, userId }],
            skipDuplicates: true,
          });
          if (inserted.count === 0) {
            const current = await tx.coursePost.findUnique({
              where: { id: postId },
              select: { upvotesCount: true },
            });
            return { voted: true, upvotesCount: current?.upvotesCount ?? 0 };
          }
          const updated = await tx.coursePost.update({
            where: { id: postId },
            data: { upvotesCount: { increment: 1 } },
            select: { upvotesCount: true },
          });
          return { voted: true, upvotesCount: updated.upvotesCount };
        });

        if (result.voted) {
          await evaluateAndAwardBadges(prisma, post.authorId);
        }

        res.json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    }
  );

  // ---------- POST /api/post-comments/:id/vote ----------
  router.post(
    "/post-comments/:id/vote",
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

        const comment = await prisma.coursePostComment.findUnique({
          where: { id: commentId },
          select: {
            id: true,
            authorId: true,
            isRemoved: true,
            post: { select: { status: true } },
          },
        });
        if (
          !comment ||
          comment.isRemoved ||
          comment.post.status === "removed"
        ) {
          res.status(404).json({ success: false, message: "Comment not found" });
          return;
        }

        const userId = req.user.id;
        const result = await prisma.$transaction(async (tx) => {
          const removed = await tx.coursePostCommentVote.deleteMany({
            where: { commentId, userId },
          });

          if (removed.count > 0) {
            const updated = await tx.coursePostComment.update({
              where: { id: commentId },
              data: { upvotesCount: { decrement: 1 } },
              select: { upvotesCount: true },
            });
            if (updated.upvotesCount < 0) {
              const clamped = await tx.coursePostComment.update({
                where: { id: commentId },
                data: { upvotesCount: 0 },
                select: { upvotesCount: true },
              });
              return { voted: false, upvotesCount: clamped.upvotesCount };
            }
            return { voted: false, upvotesCount: updated.upvotesCount };
          }

          const inserted = await tx.coursePostCommentVote.createMany({
            data: [{ commentId, userId }],
            skipDuplicates: true,
          });
          if (inserted.count === 0) {
            const current = await tx.coursePostComment.findUnique({
              where: { id: commentId },
              select: { upvotesCount: true },
            });
            return { voted: true, upvotesCount: current?.upvotesCount ?? 0 };
          }
          const updated = await tx.coursePostComment.update({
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

  // ---------- POST /api/posts/:id/fulfill ----------
  router.post(
    "/posts/:id/fulfill",
    authMiddleware,
    requireVerified,
    async (req, res, next) => {
      try {
        if (!req.user) {
          res.status(401).json({ success: false, message: "Not authenticated" });
          return;
        }

        const postId = getParamId(req.params);
        if (!isValidUuid(postId)) {
          res.status(400).json({ success: false, message: "Invalid post id" });
          return;
        }

        const parsed = fulfillPostSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
          res
            .status(400)
            .json({ success: false, message: firstZodError(parsed.error) });
          return;
        }

        const post = await prisma.coursePost.findUnique({
          where: { id: postId },
          select: {
            id: true,
            authorId: true,
            courseId: true,
            type: true,
            status: true,
            fulfilledByResource: { select: { verificationStatus: true } },
          },
        });
        if (!post || post.status === "removed") {
          res.status(404).json({ success: false, message: "Post not found" });
          return;
        }
        if (post.type !== "resource_request") {
          res.status(400).json({
            success: false,
            message: "Only resource_request posts can be fulfilled",
          });
          return;
        }
        if (
          post.status === "fulfilled" &&
          post.fulfilledByResource?.verificationStatus !== "taken_down"
        ) {
          res.status(409).json({
            success: false,
            message: "This resource request has already been fulfilled",
          });
          return;
        }

        const resource = await prisma.resource.findUnique({
          where: { id: parsed.data.resourceId },
          select: {
            id: true,
            courseId: true,
            uploaderId: true,
            verificationStatus: true,
          },
        });
        if (!resource || resource.verificationStatus === "taken_down") {
          res.status(404).json({
            success: false,
            message: "Fulfilling Study Resource not found",
          });
          return;
        }
        if (resource.courseId !== post.courseId) {
          res.status(400).json({
            success: false,
            message: "Fulfilling Study Resource must belong to the same Course",
          });
          return;
        }

        const isPostAuthor = post.authorId === req.user.id;
        const isResourceUploader = resource.uploaderId === req.user.id;
        const isMod = await canModerateCourse(prisma, req.user, post.courseId);
        if (!isPostAuthor && !isResourceUploader && !isMod) {
          res.status(403).json({
            success: false,
            message:
              "Only the requester, the Study Resource uploader, or a scoped Moderator can fulfill this request",
          });
          return;
        }

        const updated = await prisma.coursePost.update({
          where: { id: postId },
          data: {
            fulfilledByResourceId: resource.id,
            status: "fulfilled",
          },
          include: {
            fulfilledByResource: { select: RESOURCE_REF_SELECT },
          },
        });

        if (resource.uploaderId) {
          await evaluateAndAwardBadges(prisma, resource.uploaderId);
        }

        res.json({
          success: true,
          data: {
            id: updated.id,
            status: updated.status,
            fulfilledByResourceId: updated.fulfilledByResourceId,
            fulfilledByResource: stripTakenDownResourceRef(
              updated.fulfilledByResource
            ),
          },
        });
      } catch (error) {
        next(error);
      }
    }
  );

  // ---------- DELETE /api/posts/:id ----------
  router.delete("/posts/:id", authMiddleware, async (req, res, next) => {
    try {
      if (!req.user) {
        res.status(401).json({ success: false, message: "Not authenticated" });
        return;
      }

      const postId = getParamId(req.params);
      if (!isValidUuid(postId)) {
        res.status(400).json({ success: false, message: "Invalid post id" });
        return;
      }

      const post = await prisma.coursePost.findUnique({
        where: { id: postId },
        select: { id: true, authorId: true, courseId: true, status: true },
      });
      if (!post || post.status === "removed") {
        res.status(404).json({ success: false, message: "Post not found" });
        return;
      }

      const isAuthor = post.authorId === req.user.id;
      const isMod = await canModerateCourse(prisma, req.user, post.courseId);
      if (!isAuthor && !isMod) {
        res.status(403).json({
          success: false,
          message: "You do not have permission to remove this post",
        });
        return;
      }

      await prisma.coursePost.update({
        where: { id: postId },
        data: { status: "removed" },
      });

      res.json({ success: true, data: { id: postId, status: "removed" } });
    } catch (error) {
      next(error);
    }
  });

  // ---------- DELETE /api/post-comments/:id ----------
  router.delete(
    "/post-comments/:id",
    authMiddleware,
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

        const comment = await prisma.coursePostComment.findUnique({
          where: { id: commentId },
          select: {
            id: true,
            authorId: true,
            postId: true,
            isRemoved: true,
            post: { select: { courseId: true, status: true } },
          },
        });
        if (!comment || comment.isRemoved || comment.post.status === "removed") {
          res.status(404).json({ success: false, message: "Comment not found" });
          return;
        }

        const isAuthor = comment.authorId === req.user.id;
        const isMod = await canModerateCourse(
          prisma,
          req.user,
          comment.post.courseId
        );
        if (!isAuthor && !isMod) {
          res.status(403).json({
            success: false,
            message: "You do not have permission to remove this comment",
          });
          return;
        }

        await prisma.$transaction(async (tx) => {
          const marked = await tx.coursePostComment.updateMany({
            where: { id: commentId, isRemoved: false },
            data: {
              isRemoved: true,
              removedById: req.user!.id,
              removedAt: new Date(),
            },
          });
          if (marked.count === 0) return;
          const post = await tx.coursePost.update({
            where: { id: comment.postId },
            data: { commentsCount: { decrement: 1 } },
            select: { commentsCount: true },
          });
          if (post.commentsCount < 0) {
            await tx.coursePost.update({
              where: { id: comment.postId },
              data: { commentsCount: 0 },
            });
          }
        });

        res.json({ success: true, data: { id: commentId, isRemoved: true } });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}
