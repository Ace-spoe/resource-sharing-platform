import type { NextFunction, Request, Response } from "express";
import type { PrismaClient } from "../../generated/prisma/client.ts";

/**
 * Middleware that ensures the authenticated user has a verified email
 * (or approved Alumni Request) before performing write actions.
 * Admins always pass through; moderators/students must have `emailVerifiedAt` set.
 */
export function createRequireVerified(prisma: PrismaClient) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          message: "Not authenticated",
        });
      }

      if (req.user.role === "admin") {
        return next();
      }

      const user = await prisma.user.findUnique({
        where: { id: req.user.id },
        select: { id: true, emailVerifiedAt: true, isAlumnus: true, role: true },
      });

      if (!user) {
        return res.status(401).json({
          success: false,
          message: "Account not found",
        });
      }

      if (!user.emailVerifiedAt) {
        return res.status(403).json({
          success: false,
          message: user.isAlumnus
            ? "Your Alumni Request is pending approval before you can upload, rate, or report."
            : "Please verify your university email before uploading, rating, or reporting.",
        });
      }

      return next();
    } catch (error) {
      return next(error);
    }
  };
}
