import { Router, type Request } from "express";
import jwt from "jsonwebtoken";
import type {
  ExamType,
  Prisma,
  ResourceType,
  Semester,
} from "../../generated/prisma/client.ts";
import type { StorageAdapter, UploadResult } from "../adapters/storage";
import { env } from "../config/env";
import type { PrismaClient } from "../db/prisma";
import { createAuthMiddleware } from "../middleware/auth.middleware";
import { createRequireVerified } from "../middleware/requireVerified";
import upload from "../middleware/upload";
import { evaluateAndAwardBadges } from "../services/badges";
import { enqueueJob } from "../services/jobQueue";
import type { AuthUser } from "../types/express";
import { formatResource } from "../utils/archive";
import { parseTags } from "../utils/parseTags";
import {
  computeContentHash,
  EXAM_TYPES,
  isValidUuid,
  normalizeAcademicYear,
  RESOURCE_TYPES,
  ROLES,
  type Role,
  SEMESTERS,
} from "../utils/validation";

const HIDDEN = { publicId: true } as const;
const MAX_TEACHER_NAME_LENGTH = 120;
const MAX_TAGS = 5;
const MAX_TAG_LENGTH = 30;

const RESOURCE_INCLUDE = {
  course: {
    select: {
      id: true,
      title: true,
      code: true,
      departments: {
        select: {
          department: {
            select: { id: true, name: true, slug: true },
          },
        },
      },
    },
  },
  uploader: {
    select: { id: true, name: true, isAlumnus: true, avatarConfig: true },
  },
  verifiedBy: { select: { id: true, name: true } },
  tags: { select: { tag: { select: { name: true } } } },
  _count: { select: { comments: { where: { isRemoved: false } } } },
} as const;

export interface ResourceRouterDeps {
  prisma: PrismaClient;
  storage: StorageAdapter;
  jwtSecret?: string;
}

function getParamId(value: string | string[] | undefined): string {
  return typeof value === "string" ? value : "";
}

function isRole(value: unknown): value is Role {
  return (
    typeof value === "string" && (ROLES as readonly string[]).includes(value)
  );
}

function tryGetOptionalUser(
  req: Request,
  getSecret: () => string
): AuthUser | null {
  if (req.user) return req.user;

  const authHeader = req.headers.authorization ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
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
      isRole((decoded as { role: unknown }).role)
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

function parseInputTags(input: unknown): string[] {
  if (Array.isArray(input)) {
    const cleaned = input
      .filter((item): item is string => typeof item === "string")
      .map((tag) => tag.trim().toLowerCase())
      .filter((tag) => tag.length > 0);
    return [...new Set(cleaned)];
  }
  return parseTags(input);
}

function buildSafeDownloadUrl(fileUrl: string): string | null {
  if (
    !fileUrl.startsWith("https://") &&
    !fileUrl.startsWith("http://")
  ) {
    return null;
  }

  // Never rewrite Cloudinary /raw/upload/ paths; only add fl_attachment on /image/upload/.
  if (
    fileUrl.includes("res.cloudinary.com/") &&
    fileUrl.includes("/image/upload/") &&
    !fileUrl.includes("/image/upload/fl_attachment")
  ) {
    return fileUrl.replace("/image/upload/", "/image/upload/fl_attachment/");
  }

  return fileUrl;
}

const MIME_EXTENSIONS: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "application/pdf": ".pdf",
  "application/msword": ".doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
  "application/vnd.ms-powerpoint": ".ppt",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": ".pptx",
};

function deriveDownloadFilename(
  title: string,
  originalFilename: string | null,
  mimeType: string | null
): string {
  if (originalFilename && originalFilename.trim()) {
    return originalFilename;
  }
  const ext = mimeType ? MIME_EXTENSIONS[mimeType] ?? "" : "";
  return `${title}${ext}`;
}

function buildDuplicateResourceResponse(existingResource: {
  id: string;
  title: string;
  courseId: string;
  verificationStatus: string;
  course: { id: string; code: string; title: string };
}) {
  if (existingResource.verificationStatus === "taken_down") {
    return {
      success: false,
      message:
        "This file matches a removed Study Resource and cannot be re-uploaded.",
    };
  }
  return {
    success: false,
    message: "This file has already been uploaded.",
    data: {
      existingResource: {
        id: existingResource.id,
        title: existingResource.title,
        courseId: existingResource.courseId,
        verificationStatus: existingResource.verificationStatus,
        course: existingResource.course,
      },
    },
  };
}

async function canModerateResource(
  prisma: PrismaClient,
  user: AuthUser,
  resource: {
    courseId: string;
    course: { departments: Array<{ departmentId?: string; department?: { id: string } }> };
  }
): Promise<boolean> {
  if (user.role === "admin") return true;
  if (user.role !== "moderator") return false;

  const deptIds = resource.course.departments
    .map((link) => link.departmentId ?? link.department?.id)
    .filter((id): id is string => typeof id === "string" && id.length > 0);

  const scope = await prisma.moderatorScope.findFirst({
    where: {
      userId: user.id,
      OR: [
        { courseId: resource.courseId },
        ...(deptIds.length > 0 ? [{ departmentId: { in: deptIds } }] : []),
      ],
    },
    select: { id: true },
  });

  return scope !== null;
}

export function createResourceRouter(deps: ResourceRouterDeps): Router {
  const { prisma, storage } = deps;
  const getSecret = () => deps.jwtSecret ?? env.jwtSecret;
  const authMiddleware = createAuthMiddleware(getSecret);
  const requireVerified = createRequireVerified(prisma);
  const router = Router();

  async function destroyFile(publicId: string | null): Promise<void> {
    if (!publicId) return;
    try {
      await storage.deleteFile(publicId);
    } catch (error) {
      console.error("Storage cleanup failed for", publicId, error);
    }
  }

  // ---------- CREATE ----------
  router.post(
    "/",
    authMiddleware,
    requireVerified,
    upload.single("file"),
    async (req, res, next) => {
      let uploaded: UploadResult | null = null;
      try {
        if (!req.user) {
          res.status(401).json({ success: false, message: "Not authenticated" });
          return;
        }

        const body = (req.body ?? {}) as Record<string, unknown>;
        const {
          title,
          description,
          resourceType,
          courseId,
          academicYear,
          semester,
          examType,
          teacherName,
        } = body;

        if (typeof title !== "string" || !title.trim()) {
          res.status(400).json({
            success: false,
            message: "title is required and must be a non-empty string",
          });
          return;
        }
        if (
          typeof resourceType !== "string" ||
          !(RESOURCE_TYPES as readonly string[]).includes(resourceType)
        ) {
          res.status(400).json({
            success: false,
            message: `resourceType must be one of: ${RESOURCE_TYPES.join(", ")}`,
          });
          return;
        }
        if (typeof courseId !== "string" || !isValidUuid(courseId)) {
          res.status(400).json({
            success: false,
            message: "courseId must be a valid UUID",
          });
          return;
        }
        if (description != null && typeof description !== "string") {
          res
            .status(400)
            .json({ success: false, message: "description must be a string" });
          return;
        }

        let normalizedYear: string | null = null;
        if (academicYear != null && academicYear !== "") {
          if (typeof academicYear !== "string") {
            res.status(400).json({
              success: false,
              message: "academicYear must be a string",
            });
            return;
          }
          normalizedYear = normalizeAcademicYear(academicYear);
          if (!normalizedYear) {
            res.status(400).json({
              success: false,
              message:
                "academicYear must be a valid year or range (e.g., 2024 or 2024/25)",
            });
            return;
          }
        }

        let validatedSemester: Semester | null = null;
        if (semester != null && semester !== "") {
          if (
            typeof semester !== "string" ||
            !(SEMESTERS as readonly string[]).includes(semester)
          ) {
            res.status(400).json({
              success: false,
              message: `semester must be one of: ${SEMESTERS.join(", ")}`,
            });
            return;
          }
          validatedSemester = semester as Semester;
        }

        let validatedExamType: ExamType | null = null;
        if (examType != null && examType !== "") {
          if (
            typeof examType !== "string" ||
            !(EXAM_TYPES as readonly string[]).includes(examType)
          ) {
            res.status(400).json({
              success: false,
              message: `examType must be one of: ${EXAM_TYPES.join(", ")}`,
            });
            return;
          }
          validatedExamType = examType as ExamType;
        }

        let cleanedTeacherName: string | null = null;
        if (teacherName != null && teacherName !== "") {
          if (typeof teacherName !== "string") {
            res.status(400).json({
              success: false,
              message: "teacherName must be a string",
            });
            return;
          }
          const trimmedTeacher = teacherName.trim();
          if (trimmedTeacher.length > MAX_TEACHER_NAME_LENGTH) {
            res.status(400).json({
              success: false,
              message: `teacherName must be ${MAX_TEACHER_NAME_LENGTH} characters or fewer`,
            });
            return;
          }
          cleanedTeacherName = trimmedTeacher || null;
        }

        const tagNames = parseInputTags(body.tags);

        if (tagNames.length > MAX_TAGS) {
          res.status(400).json({
            success: false,
            message: `A resource can have at most ${MAX_TAGS} tags`,
          });
          return;
        }
        if (tagNames.some((name) => name.length > MAX_TAG_LENGTH)) {
          res.status(400).json({
            success: false,
            message: `Each tag must be ${MAX_TAG_LENGTH} characters or fewer`,
          });
          return;
        }

        if (!req.file || !req.file.buffer || !req.file.originalname) {
          res
            .status(400)
            .json({ success: false, message: "Please attach a valid file" });
          return;
        }

        const trimmedCourseId = courseId.trim();
        const courseExists = await prisma.course.findUnique({
          where: { id: trimmedCourseId },
          select: { id: true },
        });
        if (!courseExists) {
          res.status(404).json({
            success: false,
            message: "Course not found",
          });
          return;
        }

        // SHA-256 deduplication BEFORE uploading to storage
        const contentHash = computeContentHash(req.file.buffer);
        const existingResource = await prisma.resource.findUnique({
          where: { contentHash },
          include: {
            course: { select: { id: true, code: true, title: true } },
          },
        });

        if (existingResource) {
          res.status(409).json(buildDuplicateResourceResponse(existingResource));
          return;
        }

        uploaded = await storage.uploadFile(
          req.file.buffer,
          req.file.originalname,
          req.file.mimetype
        );

        let newResource;
        try {
          newResource = await prisma.resource.create({
            data: {
              title: title.trim(),
              description: description?.trim() || null,
              resourceType: resourceType as ResourceType,
              courseId: trimmedCourseId,
              uploaderId: req.user.id,
              academicYear: normalizedYear,
              semester: validatedSemester,
              examType: validatedExamType,
              teacherName: cleanedTeacherName,
              contentHash,
              verificationStatus: "unverified",
              originalFilename: req.file.originalname,
              mimeType: req.file.mimetype || null,
              fileSize: req.file.size ?? req.file.buffer.length,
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
        } catch (createError) {
          if (
            typeof createError === "object" &&
            createError !== null &&
            (createError as { code?: string }).code === "P2002"
          ) {
            const conflicting = await prisma.resource.findUnique({
              where: { contentHash },
              include: {
                course: { select: { id: true, code: true, title: true } },
              },
            });
            if (conflicting) {
              await destroyFile(uploaded.public_id);
              uploaded = null;
              res.status(409).json(buildDuplicateResourceResponse(conflicting));
              return;
            }
          }
          throw createError;
        }

        if (newResource.verificationStatus !== "taken_down") {
          await evaluateAndAwardBadges(prisma, req.user.id);
          const canEnqueue =
            typeof (prisma as { job?: { create?: unknown } }).job?.create ===
            "function";
          if (canEnqueue) {
            try {
              await enqueueJob(prisma, {
                type: "ingest_resource",
                resourceId: newResource.id,
                courseId: newResource.courseId,
                idempotencyKey: `ingest_resource:${newResource.id}:${contentHash}`,
              });
            } catch (enqueueError) {
              console.error(
                "Failed to enqueue ingestion job for resource",
                newResource.id,
                enqueueError
              );
            }
          }
          const canBumpCourse =
            typeof (prisma as { course?: { update?: unknown } }).course
              ?.update === "function";
          if (canBumpCourse) {
            try {
              await prisma.course.update({
                where: { id: newResource.courseId },
                data: { aiContentVersion: { increment: 1 } },
              });
            } catch (bumpError) {
              console.error(
                "Failed to bump course aiContentVersion",
                newResource.courseId,
                bumpError
              );
            }
          }
        }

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
        department,
        course,
        type,
        academicYear,
        semester,
        examType,
        teacherName,
        tag,
        verificationStatus,
        search,
        sort = "newest",
        page = "1",
        limit = "10",
      } = req.query;

      const requester = tryGetOptionalUser(req, getSecret);

      const pageStr = typeof page === "string" ? page : "1";
      const limitStr = typeof limit === "string" ? limit : "10";
      const sortKey = typeof sort === "string" ? sort : "newest";

      const pageNum = Math.max(1, parseInt(pageStr, 10) || 1);
      const limitNum = Math.min(50, Math.max(1, parseInt(limitStr, 10) || 10));
      const skip = (pageNum - 1) * limitNum;

      const where: Prisma.ResourceWhereInput = {};

      // Public views ALWAYS exclude taken_down. Only authenticated admins may explicitly query taken_down.
      if (
        typeof verificationStatus === "string" &&
        verificationStatus === "taken_down" &&
        requester?.role === "admin"
      ) {
        where.verificationStatus = "taken_down";
      } else if (
        typeof verificationStatus === "string" &&
        (verificationStatus === "unverified" ||
          verificationStatus === "verified")
      ) {
        where.verificationStatus = verificationStatus;
      } else {
        where.verificationStatus = { not: "taken_down" };
      }

      if (typeof department === "string" && department.trim()) {
        const deptValue = department.trim();
        const deptOr: Prisma.CourseDepartmentWhereInput[] = [
          { department: { slug: deptValue.toLowerCase() } },
        ];
        if (isValidUuid(deptValue)) {
          deptOr.unshift({ departmentId: deptValue });
        }
        where.course = {
          departments: { some: { OR: deptOr } },
        };
      }

      if (typeof course === "string" && course.trim()) {
        const courseValue = course.trim();
        if (isValidUuid(courseValue)) {
          where.courseId = courseValue;
        } else {
          where.course = {
            ...(where.course as Prisma.CourseWhereInput | undefined),
            code: courseValue.toUpperCase(),
          };
        }
      }

      if (typeof type === "string" && type.trim()) {
        const typeValue = type.trim();
        if (!(RESOURCE_TYPES as readonly string[]).includes(typeValue)) {
          res.status(400).json({
            success: false,
            message: `Invalid resource type. Expected one of: ${RESOURCE_TYPES.join(", ")}`,
          });
          return;
        }
        where.resourceType = typeValue as ResourceType;
      }

      if (typeof academicYear === "string" && academicYear.trim()) {
        const normalized = normalizeAcademicYear(academicYear);
        where.academicYear = normalized ?? academicYear.trim();
      }

      if (typeof semester === "string" && semester.trim()) {
        const semesterValue = semester.trim();
        if (!(SEMESTERS as readonly string[]).includes(semesterValue)) {
          res.status(400).json({
            success: false,
            message: `Invalid semester. Expected one of: ${SEMESTERS.join(", ")}`,
          });
          return;
        }
        where.semester = semesterValue as Semester;
      }

      if (typeof examType === "string" && examType.trim()) {
        const examTypeValue = examType.trim();
        if (!(EXAM_TYPES as readonly string[]).includes(examTypeValue)) {
          res.status(400).json({
            success: false,
            message: `Invalid examType. Expected one of: ${EXAM_TYPES.join(", ")}`,
          });
          return;
        }
        where.examType = examTypeValue as ExamType;
      }

      if (typeof teacherName === "string" && teacherName.trim()) {
        where.teacherName = {
          contains: teacherName.trim(),
          mode: "insensitive",
        };
      }

      if (typeof tag === "string" && tag.trim()) {
        where.tags = { some: { tag: { name: tag.trim().toLowerCase() } } };
      }

      if (typeof search === "string" && search.trim()) {
        const term = search.trim();
        where.OR = [
          { title: { contains: term, mode: "insensitive" } },
          { description: { contains: term, mode: "insensitive" } },
          { teacherName: { contains: term, mode: "insensitive" } },
          { course: { code: { contains: term, mode: "insensitive" } } },
          { course: { title: { contains: term, mode: "insensitive" } } },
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

  // ---------- DOWNLOAD ----------
  router.get("/:id/download", async (req, res, next) => {
    try {
      const id = getParamId(req.params.id);
      if (!isValidUuid(id)) {
        res.status(400).json({ success: false, message: "Invalid resource id" });
        return;
      }

      const resource = await prisma.resource.findUnique({
        where: { id },
        select: {
          id: true,
          title: true,
          fileUrl: true,
          originalFilename: true,
          mimeType: true,
          verificationStatus: true,
          courseId: true,
          course: {
            select: {
              departments: {
                select: { departmentId: true },
              },
            },
          },
        },
      });

      if (!resource) {
        res.status(404).json({ success: false, message: "Resource not found" });
        return;
      }

      if (resource.verificationStatus === "taken_down") {
        const requester = tryGetOptionalUser(req, getSecret);
        if (
          !requester ||
          !(await canModerateResource(prisma, requester, resource))
        ) {
          res.status(404).json({ success: false, message: "Resource not found" });
          return;
        }
      }

      const downloadUrl = buildSafeDownloadUrl(resource.fileUrl);
      if (!downloadUrl) {
        res.status(400).json({
          success: false,
          message: "Resource download URL is invalid",
        });
        return;
      }

      res.setHeader("X-Content-Type-Options", "nosniff");

      if (req.query.format === "json") {
        res.json({
          success: true,
          data: {
            url: downloadUrl,
            filename: deriveDownloadFilename(
              resource.title,
              resource.originalFilename,
              resource.mimeType
            ),
          },
        });
        return;
      }

      res.redirect(302, downloadUrl);
    } catch (error) {
      next(error);
    }
  });

  // ---------- GET ONE ----------
  router.get("/:id", async (req, res, next) => {
    try {
      const id = getParamId(req.params.id);
      if (!isValidUuid(id)) {
        res.status(400).json({ success: false, message: "Invalid resource id" });
        return;
      }

      const resource = await prisma.resource.findUnique({
        where: { id },
        include: RESOURCE_INCLUDE,
        omit: HIDDEN,
      });

      if (!resource) {
        res.status(404).json({ success: false, message: "Resource not found" });
        return;
      }

      if (resource.verificationStatus === "taken_down") {
        const requester = tryGetOptionalUser(req, getSecret);
        if (
          !requester ||
          !(await canModerateResource(prisma, requester, resource))
        ) {
          res.status(404).json({ success: false, message: "Resource not found" });
          return;
        }
      }

      let lowConfidencePages: number[] = [];
      const canQueryPages =
        typeof (prisma as { resourcePage?: { findMany?: unknown } })
          .resourcePage?.findMany === "function";
      if (canQueryPages) {
        const flaggedPages = await prisma.resourcePage.findMany({
          where: { resourceId: resource.id, needsReview: true },
          select: { pageNo: true },
          orderBy: { pageNo: "asc" },
        });
        lowConfidencePages = flaggedPages.map((p) => p.pageNo);
      }

      res.json({
        success: true,
        message: "Resource found",
        data: {
          ...formatResource(resource),
          needsOcrReview: lowConfidencePages.length > 0,
          lowConfidencePages,
        },
      });
    } catch (error) {
      next(error);
    }
  });

  // ---------- UPDATE METADATA ----------
  router.patch("/:id", authMiddleware, async (req, res, next) => {
    try {
      if (!req.user) {
        res.status(401).json({ success: false, message: "Not authenticated" });
        return;
      }

      const id = getParamId(req.params.id);
      if (!isValidUuid(id)) {
        res.status(400).json({ success: false, message: "Invalid resource id" });
        return;
      }

      const existing = await prisma.resource.findUnique({
        where: { id },
        include: {
          course: {
            select: {
              departments: {
                select: { departmentId: true },
              },
            },
          },
        },
      });

      if (!existing) {
        res.status(404).json({ success: false, message: "Resource not found" });
        return;
      }

      const isOwner = existing.uploaderId === req.user.id;
      const canMod = await canModerateResource(prisma, req.user, existing);

      if (!isOwner && !canMod) {
        res.status(403).json({
          success: false,
          message: "You are not allowed to edit this resource",
        });
        return;
      }

      if (existing.verificationStatus === "taken_down" && !canMod) {
        res.status(403).json({
          success: false,
          message: "Taken-down resources cannot be edited by their owner",
        });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const data: Prisma.ResourceUpdateInput = {};

      if (Object.hasOwn(body, "title")) {
        if (typeof body.title !== "string" || !body.title.trim()) {
          res.status(400).json({
            success: false,
            message: "title must be a non-empty string",
          });
          return;
        }
        data.title = body.title.trim();
      }

      if (Object.hasOwn(body, "description")) {
        if (body.description !== null && typeof body.description !== "string") {
          res.status(400).json({
            success: false,
            message: "description must be a string or null",
          });
          return;
        }
        data.description =
          typeof body.description === "string" && body.description.trim()
            ? body.description.trim()
            : null;
      }

      if (Object.hasOwn(body, "resourceType")) {
        if (
          typeof body.resourceType !== "string" ||
          !(RESOURCE_TYPES as readonly string[]).includes(body.resourceType)
        ) {
          res.status(400).json({
            success: false,
            message: `resourceType must be one of: ${RESOURCE_TYPES.join(", ")}`,
          });
          return;
        }
        data.resourceType = body.resourceType as ResourceType;
      }

      if (Object.hasOwn(body, "academicYear")) {
        if (body.academicYear === null || body.academicYear === "") {
          data.academicYear = null;
        } else if (typeof body.academicYear !== "string") {
          res.status(400).json({
            success: false,
            message: "academicYear must be a string or null",
          });
          return;
        } else {
          const normalized = normalizeAcademicYear(body.academicYear);
          if (!normalized) {
            res.status(400).json({
              success: false,
              message:
                "academicYear must be a valid year or range (e.g., 2024 or 2024/25)",
            });
            return;
          }
          data.academicYear = normalized;
        }
      }

      if (Object.hasOwn(body, "semester")) {
        if (body.semester === null || body.semester === "") {
          data.semester = null;
        } else if (
          typeof body.semester !== "string" ||
          !(SEMESTERS as readonly string[]).includes(body.semester)
        ) {
          res.status(400).json({
            success: false,
            message: `semester must be one of: ${SEMESTERS.join(", ")}`,
          });
          return;
        } else {
          data.semester = body.semester as Semester;
        }
      }

      if (Object.hasOwn(body, "examType")) {
        if (body.examType === null || body.examType === "") {
          data.examType = null;
        } else if (
          typeof body.examType !== "string" ||
          !(EXAM_TYPES as readonly string[]).includes(body.examType)
        ) {
          res.status(400).json({
            success: false,
            message: `examType must be one of: ${EXAM_TYPES.join(", ")}`,
          });
          return;
        } else {
          data.examType = body.examType as ExamType;
        }
      }

      if (Object.hasOwn(body, "teacherName")) {
        if (body.teacherName === null || body.teacherName === "") {
          data.teacherName = null;
        } else if (typeof body.teacherName !== "string") {
          res.status(400).json({
            success: false,
            message: "teacherName must be a string or null",
          });
          return;
        } else {
          const trimmedTeacher = body.teacherName.trim();
          if (trimmedTeacher.length > MAX_TEACHER_NAME_LENGTH) {
            res.status(400).json({
              success: false,
              message: `teacherName must be ${MAX_TEACHER_NAME_LENGTH} characters or fewer`,
            });
            return;
          }
          data.teacherName = trimmedTeacher || null;
        }
      }

      if (Object.hasOwn(body, "tags")) {
        const tagNames = parseInputTags(body.tags);
        if (tagNames.length > MAX_TAGS) {
          res.status(400).json({
            success: false,
            message: `A resource can have at most ${MAX_TAGS} tags`,
          });
          return;
        }
        if (tagNames.some((name) => name.length > MAX_TAG_LENGTH)) {
          res.status(400).json({
            success: false,
            message: `Each tag must be ${MAX_TAG_LENGTH} characters or fewer`,
          });
          return;
        }
        data.tags = {
          deleteMany: {},
          create: tagNames.map((name) => ({
            tag: {
              connectOrCreate: {
                where: { name },
                create: { name },
              },
            },
          })),
        };
      }

      const updated = await prisma.resource.update({
        where: { id },
        data,
        omit: HIDDEN,
        include: RESOURCE_INCLUDE,
      });

      const canBumpCourse =
        typeof (prisma as { course?: { update?: unknown } }).course?.update ===
        "function";
      if (canBumpCourse) {
        try {
          await prisma.course.update({
            where: { id: existing.courseId },
            data: { aiContentVersion: { increment: 1 } },
          });
        } catch (bumpError) {
          console.error(
            "Failed to bump course aiContentVersion on update",
            existing.courseId,
            bumpError
          );
        }
      }

      const becamePastExam =
        existing.resourceType !== "past_exam" &&
        updated.resourceType === "past_exam";
      if (becamePastExam && updated.verificationStatus !== "taken_down") {
        const canEnqueue =
          typeof (prisma as { job?: { create?: unknown } }).job?.create ===
          "function";
        if (canEnqueue) {
          try {
            await enqueueJob(prisma, {
              type: "extract_topics",
              resourceId: updated.id,
              courseId: updated.courseId,
              idempotencyKey: `extract_topics:${updated.id}:${existing.contentHash ?? "v1"}`,
            });
          } catch (enqueueError) {
            console.error(
              "Failed to enqueue extract_topics job for resource",
              updated.id,
              enqueueError
            );
          }
        }
      }

      res.json({
        success: true,
        message: "Resource updated successfully!",
        data: formatResource(updated),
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
      if (!isValidUuid(id)) {
        res.status(400).json({ success: false, message: "Invalid resource id" });
        return;
      }

      const { id: userId, role } = req.user;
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

      const canBumpCourse =
        typeof (prisma as { course?: { update?: unknown } }).course?.update ===
        "function";
      if (canBumpCourse) {
        try {
          await prisma.course.update({
            where: { id: resource.courseId },
            data: { aiContentVersion: { increment: 1 } },
          });
        } catch (bumpError) {
          console.error(
            "Failed to bump course aiContentVersion on delete",
            resource.courseId,
            bumpError
          );
        }
      }

      res.status(204).send();
    } catch (error) {
      next(error);
    }
  });

  return router;
}
