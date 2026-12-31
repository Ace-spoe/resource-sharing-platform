import { Router } from "express";
import { env } from "../config/env";
import { SAFE_USER_SELECT } from "../controller/auth.controller";
import type { PrismaClient } from "../db/prisma";
import { createAuthMiddleware } from "../middleware/auth.middleware";
import { requireRole } from "../middleware/requireRole";
import { isValidUuid } from "../utils/validation";

export interface AdminUsersRouterDeps {
  prisma: PrismaClient;
  jwtSecret?: string;
}

export function createAdminUsersRouter(deps: AdminUsersRouterDeps): Router {
  const router = Router();
  const { prisma } = deps;
  const authMiddleware = createAuthMiddleware(
    () => deps.jwtSecret ?? env.jwtSecret
  );

  router.use(authMiddleware, requireRole("admin"));

  router.get("/", async (req, res, next) => {
    try {
      const search =
        typeof req.query.search === "string" ? req.query.search.trim() : "";
      const verifiedParam =
        typeof req.query.verified === "string"
          ? req.query.verified.trim().toLowerCase()
          : "";

      if (
        verifiedParam !== "" &&
        verifiedParam !== "true" &&
        verifiedParam !== "false"
      ) {
        res.status(400).json({
          success: false,
          message: "verified filter must be 'true' or 'false'",
        });
        return;
      }

      const rawPage =
        typeof req.query.page === "string" ? Number(req.query.page) : 1;
      const rawLimit =
        typeof req.query.limit === "string" ? Number(req.query.limit) : 20;

      const page =
        Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
      const limit =
        Number.isInteger(rawLimit) && rawLimit >= 1
          ? Math.min(rawLimit, 100)
          : 20;

      const where: Record<string, unknown> = {};
      if (search) {
        where.OR = [
          { name: { contains: search, mode: "insensitive" } },
          { email: { contains: search, mode: "insensitive" } },
        ];
      }
      if (verifiedParam === "true") {
        where.emailVerifiedAt = { not: null };
      } else if (verifiedParam === "false") {
        where.emailVerifiedAt = null;
      }

      const [users, total] = await Promise.all([
        prisma.user.findMany({
          where,
          select: {
            ...SAFE_USER_SELECT,
            alumniRequests: {
              where: { status: "pending" },
              select: { id: true },
              take: 1,
            },
          },
          orderBy: { createdAt: "desc" },
          skip: (page - 1) * limit,
          take: limit,
        }),
        prisma.user.count({ where }),
      ]);

      const formattedUsers = users.map(({ alumniRequests, ...user }) => ({
        ...user,
        hasPendingAlumniRequest: alumniRequests.length > 0,
      }));

      res.json({
        success: true,
        data: formattedUsers,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
      });
    } catch (error) {
      next(error);
    }
  });

  router.post("/:id/verify", async (req, res, next) => {
    try {
      const id = String(req.params.id ?? "").trim();
      if (!isValidUuid(id)) {
        res.status(400).json({
          success: false,
          message: "Invalid user id format",
        });
        return;
      }

      const existing = await prisma.user.findUnique({
        where: { id },
        select: SAFE_USER_SELECT,
      });

      if (!existing) {
        res.status(404).json({
          success: false,
          message: "User not found",
        });
        return;
      }

      if (existing.emailVerifiedAt) {
        res.json({
          success: true,
          message: "User email is already verified",
          data: existing,
        });
        return;
      }

      const now = new Date();
      const updatedUser = await prisma.$transaction(async (tx) => {
        await tx.emailVerificationCode.updateMany({
          where: { userId: id, consumedAt: null },
          data: { consumedAt: now },
        });

        return tx.user.update({
          where: { id },
          data: { emailVerifiedAt: now },
          select: SAFE_USER_SELECT,
        });
      });

      res.json({
        success: true,
        message: "User email verified",
        data: updatedUser,
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
