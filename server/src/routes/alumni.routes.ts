import bcrypt from "bcrypt";
import { Router } from "express";
import {
  buildAlumniDecisionEmail,
  type EmailAdapter,
} from "../adapters/email";
import { env } from "../config/env";
import {
  MIN_PASSWORD_LENGTH,
  SAFE_USER_SELECT,
} from "../controller/auth.controller";
import type { PrismaClient } from "../db/prisma";
import { createAuthMiddleware } from "../middleware/auth.middleware";
import { requireRole } from "../middleware/requireRole";
import {
  ALUMNI_REQUEST_STATUSES,
  type AlumniRequestStatus,
  isValidEmail,
  isValidUuid,
} from "../utils/validation";

export interface AlumniRouterDeps {
  prisma: PrismaClient;
  email?: EmailAdapter;
  jwtSecret?: string;
}

const ALUMNI_REQUEST_INCLUDE = {
  department: {
    select: {
      id: true,
      name: true,
      slug: true,
    },
  },
  reviewedBy: {
    select: {
      id: true,
      name: true,
      role: true,
    },
  },
} as const;

const MAX_NOTE_LENGTH = 1000;

function isAlumniRequestStatus(value: string): value is AlumniRequestStatus {
  return (ALUMNI_REQUEST_STATUSES as readonly string[]).includes(value);
}

async function notifyAlumniDecisionSafely(params: {
  emailAdapter?: EmailAdapter;
  to: string;
  name: string;
  status: "approved" | "rejected";
  reviewNote?: string | null;
}): Promise<void> {
  if (!params.emailAdapter) {
    return;
  }

  try {
    const content = buildAlumniDecisionEmail({
      name: params.name,
      status: params.status,
      reviewNote: params.reviewNote,
    });
    await params.emailAdapter.sendEmail({
      to: params.to,
      ...content,
    });
  } catch (error) {
    console.error(
      "Failed to send alumni decision email:",
      error instanceof Error ? error.message : "unknown error"
    );
  }
}

export function createAlumniRouter(deps: AlumniRouterDeps): Router {
  const router = Router();
  const { prisma, email } = deps;
  const authMiddleware = createAuthMiddleware(
    () => deps.jwtSecret ?? env.jwtSecret
  );

  // Public: submit an Alumni Request (creates an unverified alumnus User + pending request)
  router.post("/", async (req, res, next) => {
    try {
      const {
        name: rawName,
        email: rawEmail,
        password,
        graduationYear: rawGradYear,
        departmentId: rawDepartmentId,
        note: rawNote,
      } = (req.body ?? {}) as {
        name?: unknown;
        email?: unknown;
        password?: unknown;
        graduationYear?: unknown;
        departmentId?: unknown;
        note?: unknown;
      };

      if (
        typeof rawName !== "string" ||
        !rawName.trim() ||
        typeof rawEmail !== "string" ||
        !rawEmail.trim() ||
        typeof password !== "string" ||
        !password
      ) {
        res.status(400).json({
          success: false,
          message: "Name, email, password, and graduationYear are required",
        });
        return;
      }

      const name = rawName.trim();
      const normalizedEmail = rawEmail.trim().toLowerCase();

      if (!isValidEmail(normalizedEmail)) {
        res.status(400).json({
          success: false,
          message: "Please provide a valid email address",
        });
        return;
      }

      if (password.length < MIN_PASSWORD_LENGTH) {
        res.status(400).json({
          success: false,
          message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters long`,
        });
        return;
      }

      const graduationYear =
        typeof rawGradYear === "number"
          ? rawGradYear
          : typeof rawGradYear === "string" && rawGradYear.trim() !== ""
          ? Number(rawGradYear)
          : NaN;
      const maxYear = new Date().getFullYear() + 1;
      if (
        !Number.isInteger(graduationYear) ||
        graduationYear < 1950 ||
        graduationYear > maxYear
      ) {
        res.status(400).json({
          success: false,
          message: `graduationYear must be an integer between 1950 and ${maxYear}`,
        });
        return;
      }

      let departmentId: string | null = null;
      if (rawDepartmentId !== undefined && rawDepartmentId !== null && rawDepartmentId !== "") {
        if (typeof rawDepartmentId !== "string" || !isValidUuid(rawDepartmentId)) {
          res.status(400).json({
            success: false,
            message: "Invalid departmentId format",
          });
          return;
        }
        departmentId = rawDepartmentId.trim();
        const dept = await prisma.department.findUnique({
          where: { id: departmentId },
          select: { id: true },
        });
        if (!dept) {
          res.status(400).json({
            success: false,
            message: "Selected department does not exist",
          });
          return;
        }
      }

      let note: string | null = null;
      if (rawNote !== undefined && rawNote !== null) {
        if (typeof rawNote !== "string") {
          res.status(400).json({
            success: false,
            message: "note must be a string",
          });
          return;
        }
        const trimmed = rawNote.trim();
        if (trimmed.length > MAX_NOTE_LENGTH) {
          res.status(400).json({
            success: false,
            message: `note must be at most ${MAX_NOTE_LENGTH} characters`,
          });
          return;
        }
        note = trimmed || null;
      }

      const existingUser = await prisma.user.findUnique({
        where: { email: normalizedEmail },
        select: { id: true },
      });
      if (existingUser) {
        res.status(409).json({
          success: false,
          message: "An account with this email already exists",
        });
        return;
      }

      const salt = await bcrypt.genSalt(10);
      const hashedPassword = await bcrypt.hash(password, salt);

      const result = await prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            name,
            email: normalizedEmail,
            password: hashedPassword,
            role: "student",
            emailVerifiedAt: null,
            isAlumnus: true,
            graduationYear,
          },
          select: SAFE_USER_SELECT,
        });

        const request = await tx.alumniRequest.create({
          data: {
            userId: user.id,
            name,
            email: normalizedEmail,
            graduationYear,
            departmentId,
            note,
            status: "pending",
          },
          include: ALUMNI_REQUEST_INCLUDE,
        });

        return { request, user };
      });

      res.status(201).json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  });

  // Moderator/Admin: list Alumni Requests
  router.get(
    "/",
    authMiddleware,
    requireRole("moderator", "admin"),
    async (req, res, next) => {
      try {
        const rawStatus =
          typeof req.query.status === "string"
            ? req.query.status.trim().toLowerCase()
            : "";

        if (rawStatus !== "" && !isAlumniRequestStatus(rawStatus)) {
          res.status(400).json({
            success: false,
            message: `status must be one of: ${ALUMNI_REQUEST_STATUSES.join(", ")}`,
          });
          return;
        }

        const where = rawStatus ? { status: rawStatus as AlumniRequestStatus } : {};

        const requests = await prisma.alumniRequest.findMany({
          where,
          include: ALUMNI_REQUEST_INCLUDE,
          orderBy: { createdAt: "desc" },
        });

        res.json({
          success: true,
          data: requests,
        });
      } catch (error) {
        next(error);
      }
    }
  );

  // Moderator/Admin: approve an Alumni Request
  router.post(
    "/:id/approve",
    authMiddleware,
    requireRole("moderator", "admin"),
    async (req, res, next) => {
      try {
        const id = String(req.params.id ?? "").trim();
        if (!isValidUuid(id)) {
          res.status(400).json({
            success: false,
            message: "Invalid alumni request id format",
          });
          return;
        }

        const { note: rawNote, reviewNote: rawReviewNote } = (req.body ?? {}) as {
          note?: unknown;
          reviewNote?: unknown;
        };
        const chosenNote = rawReviewNote ?? rawNote;
        let reviewNote: string | null = null;
        if (chosenNote !== undefined && chosenNote !== null) {
          if (typeof chosenNote !== "string") {
            res.status(400).json({
              success: false,
              message: "note must be a string",
            });
            return;
          }
          const trimmed = chosenNote.trim();
          if (trimmed.length > MAX_NOTE_LENGTH) {
            res.status(400).json({
              success: false,
              message: `note must be at most ${MAX_NOTE_LENGTH} characters`,
            });
            return;
          }
          reviewNote = trimmed || null;
        }

        const existing = await prisma.alumniRequest.findUnique({
          where: { id },
        });
        if (!existing) {
          res.status(404).json({
            success: false,
            message: "Alumni request not found",
          });
          return;
        }
        if (existing.status !== "pending") {
          res.status(409).json({
            success: false,
            message: `Alumni request has already been ${existing.status}`,
          });
          return;
        }

        const now = new Date();
        const updated = await prisma.$transaction(async (tx) => {
          const claimed = await tx.alumniRequest.updateMany({
            where: { id, status: "pending" },
            data: {
              status: "approved",
              reviewedById: req.user!.id,
              reviewedAt: now,
              ...(reviewNote !== null ? { reviewNote } : {}),
            },
          });

          if (claimed.count === 0) {
            return null;
          }

          if (existing.userId) {
            await tx.user.update({
              where: { id: existing.userId },
              data: {
                emailVerifiedAt: now,
                isAlumnus: true,
              },
            });
          }

          return tx.alumniRequest.findUnique({
            where: { id },
            include: ALUMNI_REQUEST_INCLUDE,
          });
        });

        if (!updated) {
          res.status(409).json({
            success: false,
            message: "Alumni request has already been reviewed",
          });
          return;
        }

        await notifyAlumniDecisionSafely({
          emailAdapter: email,
          to: updated.email,
          name: updated.name,
          status: "approved",
          reviewNote: updated.reviewNote,
        });

        res.json({
          success: true,
          message: "Alumni request approved",
          data: updated,
        });
      } catch (error) {
        next(error);
      }
    }
  );

  // Moderator/Admin: reject an Alumni Request
  router.post(
    "/:id/reject",
    authMiddleware,
    requireRole("moderator", "admin"),
    async (req, res, next) => {
      try {
        const id = String(req.params.id ?? "").trim();
        if (!isValidUuid(id)) {
          res.status(400).json({
            success: false,
            message: "Invalid alumni request id format",
          });
          return;
        }

        const { note: rawNote, reviewNote: rawReviewNote } = (req.body ?? {}) as {
          note?: unknown;
          reviewNote?: unknown;
        };
        const chosenNote = rawReviewNote ?? rawNote;
        let reviewNote: string | null = null;
        if (chosenNote !== undefined && chosenNote !== null) {
          if (typeof chosenNote !== "string") {
            res.status(400).json({
              success: false,
              message: "note must be a string",
            });
            return;
          }
          const trimmed = chosenNote.trim();
          if (trimmed.length > MAX_NOTE_LENGTH) {
            res.status(400).json({
              success: false,
              message: `note must be at most ${MAX_NOTE_LENGTH} characters`,
            });
            return;
          }
          reviewNote = trimmed || null;
        }

        const existing = await prisma.alumniRequest.findUnique({
          where: { id },
        });
        if (!existing) {
          res.status(404).json({
            success: false,
            message: "Alumni request not found",
          });
          return;
        }
        if (existing.status !== "pending") {
          res.status(409).json({
            success: false,
            message: `Alumni request has already been ${existing.status}`,
          });
          return;
        }

        const now = new Date();
        const updated = await prisma.$transaction(async (tx) => {
          const claimed = await tx.alumniRequest.updateMany({
            where: { id, status: "pending" },
            data: {
              status: "rejected",
              reviewNote,
              reviewedById: req.user!.id,
              reviewedAt: now,
            },
          });

          if (claimed.count === 0) {
            return null;
          }

          return tx.alumniRequest.findUnique({
            where: { id },
            include: ALUMNI_REQUEST_INCLUDE,
          });
        });

        if (!updated) {
          res.status(409).json({
            success: false,
            message: "Alumni request has already been reviewed",
          });
          return;
        }

        await notifyAlumniDecisionSafely({
          emailAdapter: email,
          to: updated.email,
          name: updated.name,
          status: "rejected",
          reviewNote: updated.reviewNote,
        });

        res.json({
          success: true,
          message: "Alumni request rejected",
          data: updated,
        });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}
