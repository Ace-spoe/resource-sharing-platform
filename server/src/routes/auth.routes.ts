import { Router, type RequestHandler } from "express";
import type { EmailAdapter } from "../adapters/email";
import {
  login,
  parseStudentEmailDomains,
  registerUser,
  resendVerificationCode,
  verifyEmailCode,
} from "../controller/auth.controller";
import type { PrismaClient } from "../db/prisma";
import { createAuthMiddleware } from "../middleware/auth.middleware";

export interface AuthRouterDeps {
  getPrisma: () => PrismaClient;
  getJwtSecret: () => string;
  authMiddleware?: RequestHandler;
  email?: EmailAdapter;
  studentEmailDomains?: string[];
}

export function createAuthRouter({
  getPrisma,
  getJwtSecret,
  authMiddleware,
  email,
  studentEmailDomains,
}: AuthRouterDeps): Router {
  const router = Router();
  const requireAuth = authMiddleware ?? createAuthMiddleware(getJwtSecret);

  router.post("/register", async (req, res, next) => {
    try {
      const { name, email: rawEmail, password, backupEmail } = (req.body ??
        {}) as {
        name?: unknown;
        email?: unknown;
        password?: unknown;
        backupEmail?: unknown;
      };

      if (
        typeof name !== "string" ||
        !name.trim() ||
        typeof rawEmail !== "string" ||
        !rawEmail.trim() ||
        typeof password !== "string" ||
        !password
      ) {
        res.status(400).json({
          success: false,
          message: "Name, email, and password are required",
        });
        return;
      }

      if (
        backupEmail !== undefined &&
        backupEmail !== null &&
        typeof backupEmail !== "string"
      ) {
        res.status(400).json({
          success: false,
          message: "Backup email must be a string",
        });
        return;
      }

      const resolvedDomains =
        studentEmailDomains ??
        parseStudentEmailDomains(process.env.STUDENT_EMAIL_DOMAINS);

      const emailAdapter =
        email ?? (req.app.locals.email as EmailAdapter | undefined);

      const result = await registerUser(
        {
          name,
          email: rawEmail,
          password,
          backupEmail: typeof backupEmail === "string" ? backupEmail : null,
        },
        {
          prisma: getPrisma(),
          secret: getJwtSecret(),
          emailAdapter,
          studentEmailDomains: resolvedDomains,
        }
      );

      res.status(201).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  });

  router.post("/login", async (req, res, next) => {
    try {
      const { email: rawEmail, password } = (req.body ?? {}) as {
        email?: unknown;
        password?: unknown;
      };

      if (
        typeof rawEmail !== "string" ||
        !rawEmail.trim() ||
        typeof password !== "string" ||
        !password
      ) {
        res.status(400).json({
          success: false,
          message: "Enter email and password",
        });
        return;
      }

      const { token, user } = await login(
        rawEmail,
        password,
        getPrisma(),
        getJwtSecret()
      );

      res.json({
        success: true,
        message: "Logged In Successfully!",
        data: { token, user },
      });
    } catch (error) {
      next(error);
    }
  });

  router.post("/verify-email", requireAuth, async (req, res, next) => {
    try {
      if (!req.user) {
        res.status(401).json({ success: false, message: "Not authenticated" });
        return;
      }

      const { code } = (req.body ?? {}) as { code?: unknown };
      if (typeof code !== "string" || !code.trim()) {
        res.status(400).json({
          success: false,
          message: "Verification code is required",
        });
        return;
      }

      const result = await verifyEmailCode({
        userId: req.user.id,
        code,
        prisma: getPrisma(),
        secret: getJwtSecret(),
      });

      if (!result.success) {
        res.status(result.status).json({
          success: false,
          message: result.message,
          ...(result.remainingAttempts !== undefined
            ? { remainingAttempts: result.remainingAttempts }
            : {}),
        });
        return;
      }

      res.status(result.status).json({
        success: true,
        message: result.message,
        data: { user: result.user },
      });
    } catch (error) {
      next(error);
    }
  });

  router.post("/resend-verification", requireAuth, async (req, res, next) => {
    try {
      if (!req.user) {
        res.status(401).json({ success: false, message: "Not authenticated" });
        return;
      }

      const emailAdapter =
        email ?? (req.app.locals.email as EmailAdapter | undefined);

      const result = await resendVerificationCode({
        userId: req.user.id,
        prisma: getPrisma(),
        secret: getJwtSecret(),
        emailAdapter,
      });

      if (!result.success) {
        res.status(result.status).json({
          success: false,
          message: result.message,
          ...(result.retryAfterSeconds !== undefined
            ? { retryAfterSeconds: result.retryAfterSeconds }
            : {}),
        });
        return;
      }

      res.status(result.status).json({
        success: true,
        message: result.message,
        data: {
          emailSent: result.emailSent,
          ...(result.user !== undefined ? { user: result.user } : {}),
        },
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
