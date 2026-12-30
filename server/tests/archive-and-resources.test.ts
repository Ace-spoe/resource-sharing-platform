import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import express, { type Express } from "express";
import jwt from "jsonwebtoken";
import type { StorageAdapter } from "../src/adapters/storage";
import type { PrismaClient } from "../src/db/prisma";
import { createAuthMiddleware } from "../src/middleware/auth.middleware";
import errorHandler from "../src/middleware/errorHandler";
import { createCourseRouter } from "../src/routes/course.routes";
import { createDepartmentRouter } from "../src/routes/department.routes";
import { createRatingRouter } from "../src/routes/rating.routes";
import { createResourceRouter } from "../src/routes/resource.routes";
import { formatResource, groupResourcesForArchive } from "../src/utils/archive";
import { computeContentHash, type Role } from "../src/utils/validation";

const TEST_SECRET = "archive-test-secret";

const ID = {
  deptCs: "11111111-1111-4111-8111-111111111111",
  deptMath: "11111111-1111-4111-8111-222222222222",
  courseCs101: "22222222-2222-4222-8222-111111111111",
  courseMath101: "22222222-2222-4222-8222-222222222222",
  userVerified: "33333333-3333-4333-8333-111111111111",
  userUnverified: "33333333-3333-4333-8333-222222222222",
  userOther: "33333333-3333-4333-8333-333333333333",
  userModCs: "33333333-3333-4333-8333-444444444444",
  userModMath: "33333333-3333-4333-8333-555555555555",
  userAdmin: "33333333-3333-4333-8333-666666666666",
  resActive: "44444444-4444-4444-8444-111111111111",
  resTakenDown: "44444444-4444-4444-8444-222222222222",
  resMath: "44444444-4444-4444-8444-333333333333",
  scopeModCs: "55555555-5555-4555-8555-111111111111",
  scopeModMath: "55555555-5555-4555-8555-222222222222",
  newResBase: "66666666-6666-4666-8666-",
} as const;

interface UserRow {
  id: string;
  name: string;
  email: string;
  role: Role;
  emailVerifiedAt: Date | null;
  isAlumnus: boolean;
}

interface DeptRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  createdAt: Date;
}

interface CourseRow {
  id: string;
  title: string;
  code: string;
  department: string | null;
  createdAt: Date;
}

interface ResourceRow {
  id: string;
  title: string;
  description: string | null;
  courseId: string;
  uploaderId: string | null;
  publicId: string | null;
  fileUrl: string;
  resourceType: "past_exam" | "notes" | "slides" | "other";
  academicYear: string | null;
  semester: "semester_1" | "semester_2" | "summer" | null;
  examType: "midterm" | "final" | "quiz" | "assignment" | "other" | null;
  teacherName: string | null;
  contentHash: string | null;
  verificationStatus: "unverified" | "verified" | "taken_down";
  verifiedById: string | null;
  verifiedAt: Date | null;
  originalFilename: string | null;
  mimeType: string | null;
  fileSize: number | null;
  avgRating: number;
  ratingCount: number;
  createdAt: Date;
  tags: string[];
}

interface RatingRow {
  id: string;
  resourceId: string;
  userId: string;
  score: number;
  review: string | null;
  createdAt: Date;
}

interface ModScopeRow {
  id: string;
  userId: string;
  departmentId: string | null;
  courseId: string | null;
}

function signToken(id: string, role: Role): string {
  return jwt.sign({ id, role }, TEST_SECRET, { expiresIn: "1h" });
}

function makeUuid(seq: number): string {
  return `${ID.newResBase}${String(seq).padStart(12, "0")}`;
}

function containsInsensitive(haystack: string | null, needle: string): boolean {
  if (!haystack) return false;
  return haystack.toLowerCase().includes(needle.toLowerCase());
}

function createFakeEnv() {
  let seq = 1;
  const users: UserRow[] = [
    {
      id: ID.userVerified,
      name: "Verified Student",
      email: "student@uni.edu",
      role: "student",
      emailVerifiedAt: new Date("2026-01-01T00:00:00Z"),
      isAlumnus: false,
    },
    {
      id: ID.userUnverified,
      name: "Unverified Student",
      email: "pending@uni.edu",
      role: "student",
      emailVerifiedAt: null,
      isAlumnus: false,
    },
    {
      id: ID.userOther,
      name: "Other Student",
      email: "other@uni.edu",
      role: "student",
      emailVerifiedAt: new Date("2026-01-01T00:00:00Z"),
      isAlumnus: false,
    },
    {
      id: ID.userModCs,
      name: "CS Mod",
      email: "modcs@uni.edu",
      role: "moderator",
      emailVerifiedAt: new Date("2026-01-01T00:00:00Z"),
      isAlumnus: false,
    },
    {
      id: ID.userModMath,
      name: "Math Mod",
      email: "modmath@uni.edu",
      role: "moderator",
      emailVerifiedAt: new Date("2026-01-01T00:00:00Z"),
      isAlumnus: false,
    },
    {
      id: ID.userAdmin,
      name: "Admin User",
      email: "admin@uni.edu",
      role: "admin",
      emailVerifiedAt: new Date("2026-01-01T00:00:00Z"),
      isAlumnus: false,
    },
  ];

  const departments: DeptRow[] = [
    {
      id: ID.deptCs,
      name: "Computer Science",
      slug: "computer-science",
      description: "CS dept",
      createdAt: new Date("2026-01-01T00:00:00Z"),
    },
    {
      id: ID.deptMath,
      name: "Mathematics",
      slug: "mathematics",
      description: "Math dept",
      createdAt: new Date("2026-01-02T00:00:00Z"),
    },
  ];

  const courses: CourseRow[] = [
    {
      id: ID.courseCs101,
      title: "Intro to Programming",
      code: "CSC101",
      department: "Computer Science",
      createdAt: new Date("2026-01-01T00:00:00Z"),
    },
    {
      id: ID.courseMath101,
      title: "Calculus I",
      code: "MTH101",
      department: "Mathematics",
      createdAt: new Date("2026-01-02T00:00:00Z"),
    },
  ];

  const courseDepartments: Array<{ courseId: string; departmentId: string }> = [
    { courseId: ID.courseCs101, departmentId: ID.deptCs },
    { courseId: ID.courseMath101, departmentId: ID.deptMath },
  ];

  const moderatorScopes: ModScopeRow[] = [
    {
      id: ID.scopeModCs,
      userId: ID.userModCs,
      departmentId: ID.deptCs,
      courseId: null,
    },
    {
      id: ID.scopeModMath,
      userId: ID.userModMath,
      departmentId: ID.deptMath,
      courseId: null,
    },
  ];

  const existingContent = Buffer.from("%PDF-1.4 already-uploaded");
  const resources: ResourceRow[] = [
    {
      id: ID.resActive,
      title: "CSC101 Midterm Exam",
      description: "Covers loops and recursion",
      courseId: ID.courseCs101,
      uploaderId: ID.userVerified,
      publicId: "camparc-resources/secret-public-id-1.pdf",
      fileUrl:
        "https://res.cloudinary.com/demo/raw/upload/v1/camparc-resources/secret-public-id-1.pdf",
      resourceType: "past_exam",
      academicYear: "2024/25",
      semester: "semester_1",
      examType: "midterm",
      teacherName: "Dr. Abebe",
      contentHash: computeContentHash(existingContent),
      verificationStatus: "verified",
      verifiedById: ID.userModCs,
      verifiedAt: new Date("2026-01-10T00:00:00Z"),
      originalFilename: "csc101-midterm.pdf",
      mimeType: "application/pdf",
      fileSize: existingContent.length,
      avgRating: 0,
      ratingCount: 0,
      createdAt: new Date("2026-01-05T00:00:00Z"),
      tags: ["midterm", "loops"],
    },
    {
      id: ID.resTakenDown,
      title: "Contested Final Paper",
      description: "Removed paper",
      courseId: ID.courseCs101,
      uploaderId: ID.userVerified,
      publicId: "camparc-resources/secret-public-id-2.pdf",
      fileUrl:
        "https://res.cloudinary.com/demo/raw/upload/v1/camparc-resources/secret-public-id-2.pdf",
      resourceType: "past_exam",
      academicYear: "2024/25",
      semester: "semester_1",
      examType: "final",
      teacherName: "Dr. Abebe",
      contentHash: computeContentHash(Buffer.from("%PDF-1.4 taken-down")),
      verificationStatus: "taken_down",
      verifiedById: null,
      verifiedAt: null,
      originalFilename: "removed.pdf",
      mimeType: "application/pdf",
      fileSize: 20,
      avgRating: 0,
      ratingCount: 0,
      createdAt: new Date("2026-01-06T00:00:00Z"),
      tags: ["final"],
    },
    {
      id: ID.resMath,
      title: "Limits Summary Notes",
      description: "Epsilon-delta proofs",
      courseId: ID.courseMath101,
      uploaderId: ID.userOther,
      publicId: "camparc-resources/math-notes.pdf",
      fileUrl:
        "https://res.cloudinary.com/demo/raw/upload/v1/camparc-resources/math-notes.pdf",
      resourceType: "notes",
      academicYear: "2023/24",
      semester: "semester_2",
      examType: null,
      teacherName: "Prof. Kebede",
      contentHash: computeContentHash(Buffer.from("%PDF-1.4 math-notes")),
      verificationStatus: "unverified",
      verifiedById: null,
      verifiedAt: null,
      originalFilename: "limits.pdf",
      mimeType: "application/pdf",
      fileSize: 19,
      avgRating: 0,
      ratingCount: 0,
      createdAt: new Date("2026-01-04T00:00:00Z"),
      tags: ["calculus"],
    },
  ];

  const ratings: RatingRow[] = [];

  const uploadedCalls: string[] = [];
  const deletedCalls: string[] = [];
  let failNextResourceCreate = false;
  let raceNextResourceCreateWith: Buffer | null = null;

  const storage: StorageAdapter = {
    async uploadFile(_buffer, originalname) {
      uploadedCalls.push(originalname);
      return {
        secure_url: `https://res.cloudinary.com/demo/raw/upload/v1/camparc-resources/${originalname}`,
        public_id: `camparc-resources/mock-${originalname}`,
      };
    },
    async deleteFile(publicId) {
      deletedCalls.push(publicId);
    },
  };

  function hydrateCourse(course: CourseRow) {
    const links = courseDepartments
      .filter((cd) => cd.courseId === course.id)
      .map((cd) => ({
        departmentId: cd.departmentId,
        department: departments.find((d) => d.id === cd.departmentId)!,
      }))
      .filter((link) => Boolean(link.department));

    const publicResourceCount = resources.filter(
      (r) => r.courseId === course.id && r.verificationStatus !== "taken_down"
    ).length;

    return {
      ...course,
      departments: links,
      _count: { resources: publicResourceCount },
    };
  }

  function hydrateResource(row: ResourceRow, omitPublicId = false) {
    const course = courses.find((c) => c.id === row.courseId)!;
    const courseLinks = courseDepartments
      .filter((cd) => cd.courseId === course.id)
      .map((cd) => ({
        departmentId: cd.departmentId,
        department: departments.find((d) => d.id === cd.departmentId)!,
      }))
      .filter((link) => Boolean(link.department));
    const uploader = row.uploaderId
      ? users.find((u) => u.id === row.uploaderId) ?? null
      : null;
    const verifiedBy = row.verifiedById
      ? users.find((u) => u.id === row.verifiedById) ?? null
      : null;

    const base: Record<string, unknown> = {
      ...row,
      course: {
        id: course.id,
        title: course.title,
        code: course.code,
        departments: courseLinks,
      },
      uploader: uploader ? { id: uploader.id, name: uploader.name } : null,
      verifiedBy: verifiedBy
        ? { id: verifiedBy.id, name: verifiedBy.name }
        : null,
      tags: row.tags.map((name) => ({ tag: { name } })),
    };

    if (omitPublicId) {
      delete base.publicId;
    }

    return base;
  }

  function matchesResourceWhere(
    row: ResourceRow,
    where: Record<string, unknown> | undefined
  ): boolean {
    if (!where) return true;

    if (where.courseId && row.courseId !== where.courseId) return false;
    if (where.resourceType && row.resourceType !== where.resourceType) {
      return false;
    }
    if (where.academicYear && row.academicYear !== where.academicYear) {
      return false;
    }
    if (where.semester && row.semester !== where.semester) return false;
    if (where.examType && row.examType !== where.examType) return false;

    if (where.verificationStatus) {
      if (typeof where.verificationStatus === "string") {
        if (row.verificationStatus !== where.verificationStatus) return false;
      } else if (
        typeof where.verificationStatus === "object" &&
        where.verificationStatus !== null &&
        "not" in where.verificationStatus
      ) {
        const notVal = (where.verificationStatus as { not: string }).not;
        if (row.verificationStatus === notVal) return false;
      }
    }

    if (
      typeof where.teacherName === "object" &&
      where.teacherName !== null &&
      "contains" in where.teacherName
    ) {
      const needle = (where.teacherName as { contains: string }).contains;
      if (!containsInsensitive(row.teacherName, needle)) return false;
    }

    if (where.tags && typeof where.tags === "object") {
      const tagName = (
        where.tags as { some?: { tag?: { name?: string } } }
      ).some?.tag?.name;
      if (tagName && !row.tags.includes(tagName)) return false;
    }

    if (where.course && typeof where.course === "object") {
      const courseWhere = where.course as {
        code?: string;
        departments?: {
          some?: {
            OR?: Array<{
              departmentId?: string;
              department?: { slug?: string };
            }>;
          };
        };
      };
      const course = courses.find((c) => c.id === row.courseId);
      if (!course) return false;
      if (courseWhere.code && course.code !== courseWhere.code) return false;
      const deptOr = courseWhere.departments?.some?.OR;
      if (deptOr && deptOr.length > 0) {
        const linkedDepts = courseDepartments
          .filter((cd) => cd.courseId === course.id)
          .map((cd) => departments.find((d) => d.id === cd.departmentId))
          .filter((d): d is DeptRow => Boolean(d));

        const matched = deptOr.some((cond) =>
          linkedDepts.some(
            (d) =>
              (cond.departmentId && d.id === cond.departmentId) ||
              (cond.department?.slug && d.slug === cond.department.slug)
          )
        );
        if (!matched) return false;
      }
    }

    if (Array.isArray(where.OR)) {
      const course = courses.find((c) => c.id === row.courseId);
      const anyMatch = where.OR.some((clause) => {
        const c = clause as Record<string, unknown>;
        if (
          c.title &&
          typeof c.title === "object" &&
          "contains" in c.title &&
          containsInsensitive(
            row.title,
            (c.title as { contains: string }).contains
          )
        ) {
          return true;
        }
        if (
          c.description &&
          typeof c.description === "object" &&
          "contains" in c.description &&
          containsInsensitive(
            row.description,
            (c.description as { contains: string }).contains
          )
        ) {
          return true;
        }
        if (
          c.teacherName &&
          typeof c.teacherName === "object" &&
          "contains" in c.teacherName &&
          containsInsensitive(
            row.teacherName,
            (c.teacherName as { contains: string }).contains
          )
        ) {
          return true;
        }
        if (c.course && typeof c.course === "object" && course) {
          const cc = c.course as {
            code?: { contains?: string };
            title?: { contains?: string };
          };
          if (
            cc.code?.contains &&
            containsInsensitive(course.code, cc.code.contains)
          ) {
            return true;
          }
          if (
            cc.title?.contains &&
            containsInsensitive(course.title, cc.title.contains)
          ) {
            return true;
          }
        }
        return false;
      });
      if (!anyMatch) return false;
    }

    return true;
  }

  const fakePrisma = {
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> =>
      fn(fakePrisma),

    user: {
      findUnique: async (args: { where: { id: string } }) =>
        users.find((u) => u.id === args.where.id) ?? null,
    },

    department: {
      findMany: async (args?: { where?: { id?: { in?: string[] } } }) => {
        let list = [...departments].sort((a, b) =>
          a.name.localeCompare(b.name)
        );
        if (args?.where?.id?.in) {
          const set = new Set(args.where.id.in);
          list = list.filter((d) => set.has(d.id));
        }
        return list.map((d) => ({
          ...d,
          _count: {
            courses: courseDepartments.filter((cd) => cd.departmentId === d.id)
              .length,
          },
        }));
      },
      create: async (args: {
        data: { name: string; slug: string; description?: string | null };
      }) => {
        if (
          departments.some(
            (d) => d.name === args.data.name || d.slug === args.data.slug
          )
        ) {
          const err = new Error("Unique constraint") as Error & {
            code: string;
          };
          err.code = "P2002";
          throw err;
        }
        const created: DeptRow = {
          id: makeUuid(seq++),
          name: args.data.name,
          slug: args.data.slug,
          description: args.data.description ?? null,
          createdAt: new Date(),
        };
        departments.push(created);
        return { ...created, _count: { courses: 0 } };
      },
      upsert: async (args: {
        where: { slug: string };
        create: { name: string; slug: string };
      }) => {
        const existing = departments.find((d) => d.slug === args.where.slug);
        if (existing) return existing;
        const created: DeptRow = {
          id: makeUuid(seq++),
          name: args.create.name,
          slug: args.create.slug,
          description: null,
          createdAt: new Date(),
        };
        departments.push(created);
        return created;
      },
    },

    course: {
      findMany: async (args?: {
        where?: {
          departments?: {
            some?: {
              OR?: Array<{
                departmentId?: string;
                department?: { slug?: string };
              }>;
            };
          };
        };
      }) => {
        let list = [...courses].sort((a, b) => a.code.localeCompare(b.code));
        const deptOr = args?.where?.departments?.some?.OR;
        if (deptOr && deptOr.length > 0) {
          list = list.filter((course) => {
            const linked = courseDepartments
              .filter((cd) => cd.courseId === course.id)
              .map((cd) => departments.find((d) => d.id === cd.departmentId))
              .filter((d): d is DeptRow => Boolean(d));
            return deptOr.some((cond) =>
              linked.some(
                (d) =>
                  (cond.departmentId && d.id === cond.departmentId) ||
                  (cond.department?.slug && d.slug === cond.department.slug)
              )
            );
          });
        }
        return list.map(hydrateCourse);
      },
      findUnique: async (args: { where: { id: string } }) => {
        const found = courses.find((c) => c.id === args.where.id);
        return found ? hydrateCourse(found) : null;
      },
      create: async (args: {
        data: {
          title: string;
          code: string;
          department?: string | null;
          departments?: { create?: Array<{ departmentId: string }> };
        };
      }) => {
        if (courses.some((c) => c.code === args.data.code)) {
          const err = new Error("Unique constraint") as Error & {
            code: string;
          };
          err.code = "P2002";
          throw err;
        }
        const created: CourseRow = {
          id: makeUuid(seq++),
          title: args.data.title,
          code: args.data.code,
          department: args.data.department ?? null,
          createdAt: new Date(),
        };
        courses.push(created);
        for (const link of args.data.departments?.create ?? []) {
          courseDepartments.push({
            courseId: created.id,
            departmentId: link.departmentId,
          });
        }
        return hydrateCourse(created);
      },
    },

    moderatorScope: {
      findFirst: async (args: {
        where: {
          userId: string;
          OR?: Array<{ courseId?: string; departmentId?: { in?: string[] } }>;
        };
      }) => {
        return (
          moderatorScopes.find((scope) => {
            if (scope.userId !== args.where.userId) return false;
            if (!args.where.OR) return true;
            return args.where.OR.some((clause) => {
              if (clause.courseId && scope.courseId === clause.courseId) {
                return true;
              }
              if (
                clause.departmentId?.in &&
                scope.departmentId &&
                clause.departmentId.in.includes(scope.departmentId)
              ) {
                return true;
              }
              return false;
            });
          }) ?? null
        );
      },
    },

    resource: {
      findUnique: async (args: {
        where: { id?: string; contentHash?: string };
        omit?: { publicId?: boolean };
        select?: Record<string, unknown>;
      }) => {
        const found = resources.find((r) => {
          if (args.where.id && r.id !== args.where.id) return false;
          if (
            args.where.contentHash &&
            r.contentHash !== args.where.contentHash
          ) {
            return false;
          }
          return true;
        });
        if (!found) return null;
        if (args.select && "ratings" in args.select) {
          const rowRatings = ratings
            .filter((rt) => rt.resourceId === found.id)
            .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
            .map((rt) => ({
              id: rt.id,
              userId: rt.userId,
              user: {
                id: rt.userId,
                name:
                  users.find((u) => u.id === rt.userId)?.name ?? "Unknown",
              },
              review: rt.review,
              score: rt.score,
              createdAt: rt.createdAt,
            }));
          return {
            id: found.id,
            title: found.title,
            resourceType: found.resourceType,
            verificationStatus: found.verificationStatus,
            avgRating: found.avgRating,
            ratingCount: found.ratingCount,
            ratings: rowRatings,
          };
        }
        return hydrateResource(found, Boolean(args.omit?.publicId));
      },
      findMany: async (args: {
        where?: Record<string, unknown>;
        skip?: number;
        take?: number;
        omit?: { publicId?: boolean };
      }) => {
        const filtered = resources.filter((r) =>
          matchesResourceWhere(r, args.where)
        );
        const start = args.skip ?? 0;
        const end = args.take ? start + args.take : undefined;
        return filtered
          .slice(start, end)
          .map((r) => hydrateResource(r, Boolean(args.omit?.publicId)));
      },
      count: async (args: { where?: Record<string, unknown> }) =>
        resources.filter((r) => matchesResourceWhere(r, args.where)).length,
      create: async (args: {
        data: {
          title: string;
          description: string | null;
          resourceType: ResourceRow["resourceType"];
          courseId: string;
          uploaderId: string;
          academicYear: string | null;
          semester: ResourceRow["semester"];
          examType: ResourceRow["examType"];
          teacherName: string | null;
          contentHash: string | null;
          verificationStatus: ResourceRow["verificationStatus"];
          originalFilename: string | null;
          mimeType: string | null;
          fileSize: number | null;
          fileUrl: string;
          publicId: string | null;
          tags?: {
            create?: Array<{
              tag: { connectOrCreate: { where: { name: string } } };
            }>;
          };
        };
        omit?: { publicId?: boolean };
      }) => {
        if (failNextResourceCreate) {
          failNextResourceCreate = false;
          throw new Error("Simulated DB failure");
        }
        if (raceNextResourceCreateWith) {
          const raceContent = raceNextResourceCreateWith;
          raceNextResourceCreateWith = null;
          resources.push({
            id: makeUuid(seq++),
            title: "Winning Concurrent Upload",
            description: null,
            courseId: ID.courseCs101,
            uploaderId: ID.userOther,
            publicId: "camparc-resources/winning.pdf",
            fileUrl:
              "https://res.cloudinary.com/demo/raw/upload/v1/camparc-resources/winning.pdf",
            resourceType: "notes",
            academicYear: null,
            semester: null,
            examType: null,
            teacherName: null,
            contentHash: computeContentHash(raceContent),
            verificationStatus: "unverified",
            verifiedById: null,
            verifiedAt: null,
            originalFilename: "winning.pdf",
            mimeType: "application/pdf",
            fileSize: raceContent.length,
            avgRating: 0,
            ratingCount: 0,
            createdAt: new Date(),
            tags: [],
          });
          const err = new Error("Unique constraint") as Error & { code: string };
          err.code = "P2002";
          throw err;
        }
        const created: ResourceRow = {
          id: makeUuid(seq++),
          title: args.data.title,
          description: args.data.description,
          courseId: args.data.courseId,
          uploaderId: args.data.uploaderId,
          publicId: args.data.publicId,
          fileUrl: args.data.fileUrl,
          resourceType: args.data.resourceType,
          academicYear: args.data.academicYear,
          semester: args.data.semester,
          examType: args.data.examType,
          teacherName: args.data.teacherName,
          contentHash: args.data.contentHash,
          verificationStatus: args.data.verificationStatus,
          verifiedById: null,
          verifiedAt: null,
          originalFilename: args.data.originalFilename,
          mimeType: args.data.mimeType,
          fileSize: args.data.fileSize,
          avgRating: 0,
          ratingCount: 0,
          createdAt: new Date(),
          tags: (args.data.tags?.create ?? []).map(
            (t) => t.tag.connectOrCreate.where.name
          ),
        };
        resources.push(created);
        return hydrateResource(created, Boolean(args.omit?.publicId));
      },
      update: async (args: {
        where: { id: string };
        data: Record<string, unknown>;
        omit?: { publicId?: boolean };
      }) => {
        const target = resources.find((r) => r.id === args.where.id);
        if (!target) {
          const err = new Error("Not found") as Error & { code: string };
          err.code = "P2025";
          throw err;
        }
        for (const [key, value] of Object.entries(args.data)) {
          if (key === "tags" && typeof value === "object" && value !== null) {
            const create = (
              value as {
                create?: Array<{
                  tag: { connectOrCreate: { where: { name: string } } };
                }>;
              }
            ).create;
            target.tags = (create ?? []).map(
              (t) => t.tag.connectOrCreate.where.name
            );
          } else {
            (target as unknown as Record<string, unknown>)[key] = value;
          }
        }
        return hydrateResource(target, Boolean(args.omit?.publicId));
      },
      delete: async (args: { where: { id: string } }) => {
        const idx = resources.findIndex((r) => r.id === args.where.id);
        if (idx === -1) throw new Error("Not found");
        const [removed] = resources.splice(idx, 1);
        return removed;
      },
    },

    rating: {
      upsert: async (args: {
        where: { resourceId_userId: { resourceId: string; userId: string } };
        update: { score: number; review: string | null };
        create: {
          resourceId: string;
          userId: string;
          score: number;
          review: string | null;
        };
      }) => {
        const existing = ratings.find(
          (rt) =>
            rt.resourceId === args.where.resourceId_userId.resourceId &&
            rt.userId === args.where.resourceId_userId.userId
        );
        if (existing) {
          existing.score = args.update.score;
          existing.review = args.update.review;
          return { ...existing };
        }
        const created: RatingRow = {
          id: makeUuid(seq++),
          resourceId: args.create.resourceId,
          userId: args.create.userId,
          score: args.create.score,
          review: args.create.review,
          createdAt: new Date(),
        };
        ratings.push(created);
        return { ...created };
      },
      delete: async (args: {
        where: { resourceId_userId: { resourceId: string; userId: string } };
      }) => {
        const idx = ratings.findIndex(
          (rt) =>
            rt.resourceId === args.where.resourceId_userId.resourceId &&
            rt.userId === args.where.resourceId_userId.userId
        );
        if (idx === -1) {
          const err = new Error("Not found") as Error & { code: string };
          err.code = "P2025";
          throw err;
        }
        ratings.splice(idx, 1);
      },
      aggregate: async (args: { where: { resourceId: string } }) => {
        const matching = ratings.filter(
          (rt) => rt.resourceId === args.where.resourceId
        );
        if (matching.length === 0) {
          return { _avg: { score: null }, _count: { score: 0 } };
        }
        const sum = matching.reduce((acc, rt) => acc + rt.score, 0);
        return {
          _avg: { score: Number((sum / matching.length).toFixed(2)) },
          _count: { score: matching.length },
        };
      },
    },
  } as unknown as PrismaClient;

  const app = express();
  app.use(express.json());

  const authMiddleware = createAuthMiddleware(() => TEST_SECRET);
  app.use(
    "/api/departments",
    createDepartmentRouter({ prisma: fakePrisma, jwtSecret: TEST_SECRET })
  );
  app.use(
    "/api/courses",
    createCourseRouter({ prisma: fakePrisma, jwtSecret: TEST_SECRET })
  );
  app.use(
    "/api/resources",
    createResourceRouter({
      prisma: fakePrisma,
      storage,
      jwtSecret: TEST_SECRET,
    })
  );
  app.use(
    "/api/resources/:id/ratings",
    createRatingRouter({ getPrisma: () => fakePrisma, authMiddleware })
  );
  app.use(errorHandler);

  return {
    app,
    storage,
    uploadedCalls,
    deletedCalls,
    existingContent,
    setFailNextResourceCreate(flag: boolean) {
      failNextResourceCreate = flag;
    },
    setRaceNextResourceCreate(content: Buffer | null) {
      raceNextResourceCreateWith = content;
    },
    resources,
  };
}

async function withServer(
  app: Express,
  fn: (baseUrl: string) => Promise<void>
): Promise<void> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
}

describe("groupResourcesForArchive", () => {
  it("groups by year desc (Unspecified last), semester, and examType, and detects missing exams", () => {
    const grouped = groupResourcesForArchive([
      {
        id: "r1",
        resourceType: "past_exam",
        academicYear: "2024/25",
        semester: "semester_1",
        examType: "midterm",
      },
      {
        id: "r2",
        resourceType: "notes",
        academicYear: null,
        semester: null,
        examType: null,
      },
      {
        id: "r3",
        resourceType: "past_exam",
        academicYear: "2025/26",
        semester: "semester_2",
        examType: "final",
      },
      {
        id: "r4",
        resourceType: "past_exam",
        academicYear: "2025/26",
        semester: "semester_1",
        examType: "midterm",
      },
      {
        id: "r5",
        resourceType: "past_exam",
        academicYear: "2025/26",
        semester: "semester_1",
        examType: "final",
      },
      {
        id: "r6",
        resourceType: "past_exam",
        academicYear: null,
        semester: null,
        examType: "quiz",
      },
      {
        id: "r7",
        resourceType: "notes",
        academicYear: "2024/25",
        semester: "summer",
        examType: null,
      },
    ]);

    assert.equal(grouped.totalResources, 7);
    assert.deepEqual(
      grouped.years.map((y) => y.academicYear),
      ["2025/26", "2024/25", "Unspecified"]
    );

    assert.deepEqual(
      grouped.years[0].semesters.map((s) => s.semester),
      ["semester_1", "semester_2"]
    );
    assert.deepEqual(
      grouped.years[0].semesters[0].examGroups.map((g) => g.examType),
      ["midterm", "final"]
    );

    const unspecifiedYear = grouped.years[2];
    assert.equal(unspecifiedYear.semesters[0].semester, "unspecified");
    assert.deepEqual(
      unspecifiedYear.semesters[0].examGroups.map((g) => g.examType),
      ["quiz", "non_exam"]
    );

    // 2025/26 sem 1 has both midterm and final -> not missing.
    // 2025/26 sem 2 only has final -> missing midterm.
    // 2024/25 sem 1 only has midterm -> missing final.
    // 2024/25 summer only has notes -> NOT flagged.
    // Unspecified year/semester -> NOT flagged.
    assert.deepEqual(grouped.missingExams, [
      { academicYear: "2025/26", semester: "semester_2", examType: "midterm" },
      { academicYear: "2024/25", semester: "semester_1", examType: "final" },
    ]);
  });
});

describe("formatResource", () => {
  it("normalizes avgRating from Decimal-like, string, number, or null to number", () => {
    const base = {
      id: ID.resActive,
      publicId: "secret-id",
      tags: [{ tag: { name: "midterm" } }],
      course: { id: ID.courseCs101, title: "Intro", code: "CSC101" },
      uploader: { id: ID.userVerified, name: "Student" },
    };

    const fromDecimal = formatResource({
      ...base,
      avgRating: { toString: () => "4.25" },
    });
    assert.strictEqual(fromDecimal.avgRating, 4.25);
    assert.equal("publicId" in fromDecimal, false);

    assert.strictEqual(
      formatResource({ ...base, avgRating: "3.50" }).avgRating,
      3.5
    );
    assert.strictEqual(
      formatResource({ ...base, avgRating: 5 }).avgRating,
      5
    );
    assert.strictEqual(
      formatResource({ ...base, avgRating: null }).avgRating,
      0
    );
  });
});

describe("Departments & Courses API", () => {
  it("enforces admin role on POST /departments and POST /courses, supports archive & filters", async () => {
    const env = createFakeEnv();
    const studentToken = signToken(ID.userVerified, "student");
    const modToken = signToken(ID.userModCs, "moderator");
    const adminToken = signToken(ID.userAdmin, "admin");

    await withServer(env.app, async (baseUrl) => {
      // GET departments includes courseCount
      const listDeptRes = await fetch(`${baseUrl}/api/departments`);
      assert.equal(listDeptRes.status, 200);
      const listDeptBody = (await listDeptRes.json()) as {
        data: Array<{ slug: string; courseCount: number }>;
      };
      assert.equal(listDeptBody.data[0].slug, "computer-science");
      assert.equal(listDeptBody.data[0].courseCount, 1);

      // Non-admin blocked
      for (const token of [studentToken, modToken]) {
        const denyDept = await fetch(`${baseUrl}/api/departments`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ name: "Physics" }),
        });
        assert.equal(denyDept.status, 403);

        const denyCourse = await fetch(`${baseUrl}/api/courses`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            title: "Physics I",
            code: "PHY101",
            departmentIds: [ID.deptCs],
          }),
        });
        assert.equal(denyCourse.status, 403);
      }

      // Admin creates department & duplicate returns 409
      const createDept = await fetch(`${baseUrl}/api/departments`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          name: "Software Engineering",
          description: "SE dept",
        }),
      });
      assert.equal(createDept.status, 201);
      const createdDept = (await createDept.json()) as {
        data: { id: string; slug: string };
      };
      assert.equal(createdDept.data.slug, "software-engineering");

      const dupDept = await fetch(`${baseUrl}/api/departments`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ name: "Software Engineering" }),
      });
      assert.equal(dupDept.status, 409);

      // Admin creates course with departmentIds and legacy department string
      const createCourse = await fetch(`${baseUrl}/api/courses`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          title: "Algorithms",
          code: "csc201",
          departmentIds: [ID.deptCs, createdDept.data.id],
        }),
      });
      assert.equal(createCourse.status, 201);
      const createdCourseBody = (await createCourse.json()) as {
        data: { code: string; departments: Array<{ slug: string }> };
      };
      assert.equal(createdCourseBody.data.code, "CSC201");
      assert.equal(createdCourseBody.data.departments.length, 2);

      const legacyCourse = await fetch(`${baseUrl}/api/courses`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          title: "Statics",
          code: "eng101",
          department: "Civil Engineering",
        }),
      });
      assert.equal(legacyCourse.status, 201);

      // Filter courses by slug and check public resourceCount excludes taken_down
      const csCourses = await fetch(
        `${baseUrl}/api/courses?department=computer-science`
      );
      assert.equal(csCourses.status, 200);
      const csBody = (await csCourses.json()) as {
        data: Array<{ code: string; resourceCount: number }>;
      };
      assert.equal(csBody.data.length, 2);
      const csc101 = csBody.data.find((c) => c.code === "CSC101");
      assert.equal(csc101?.resourceCount, 1);

      // Archive excludes taken_down and reports missing final exam
      const archiveRes = await fetch(
        `${baseUrl}/api/courses/${ID.courseCs101}/archive`
      );
      assert.equal(archiveRes.status, 200);
      const archiveBody = (await archiveRes.json()) as {
        data: {
          totalResources: number;
          missingExams: Array<{
            academicYear: string;
            semester: string;
            examType: string;
          }>;
        };
      };
      assert.equal(archiveBody.data.totalResources, 1);
      assert.deepEqual(archiveBody.data.missingExams, [
        {
          academicYear: "2024/25",
          semester: "semester_1",
          examType: "final",
        },
      ]);
    });
  });
});

describe("Resources API", () => {
  it("guards uploads by verification, blocks duplicate SHA-256 before storage, and publishes as unverified", async () => {
    const env = createFakeEnv();
    const unverifiedToken = signToken(ID.userUnverified, "student");
    const verifiedToken = signToken(ID.userVerified, "student");

    await withServer(env.app, async (baseUrl) => {
      // Unverified rejected with 403
      const unverifiedForm = new FormData();
      unverifiedForm.append("title", "Blocked Upload");
      unverifiedForm.append("resourceType", "notes");
      unverifiedForm.append("courseId", ID.courseCs101);
      unverifiedForm.append(
        "file",
        new Blob(["%PDF-1.4 blocked"], { type: "application/pdf" }),
        "blocked.pdf"
      );

      const blockedRes = await fetch(`${baseUrl}/api/resources`, {
        method: "POST",
        headers: { Authorization: `Bearer ${unverifiedToken}` },
        body: unverifiedForm,
      });
      assert.equal(blockedRes.status, 403);
      assert.equal(env.uploadedCalls.length, 0);

      // Duplicate SHA-256 returns 409 and never calls storage.uploadFile
      const dupForm = new FormData();
      dupForm.append("title", "Duplicate Copy");
      dupForm.append("resourceType", "past_exam");
      dupForm.append("courseId", ID.courseCs101);
      dupForm.append(
        "file",
        new Blob([env.existingContent], { type: "application/pdf" }),
        "dup.pdf"
      );

      const dupRes = await fetch(`${baseUrl}/api/resources`, {
        method: "POST",
        headers: { Authorization: `Bearer ${verifiedToken}` },
        body: dupForm,
      });
      assert.equal(dupRes.status, 409);
      const dupBody = (await dupRes.json()) as {
        data: {
          existingResource: {
            id: string;
            course: { code: string };
          };
        };
      };
      assert.equal(dupBody.data.existingResource.id, ID.resActive);
      assert.equal(dupBody.data.existingResource.course.code, "CSC101");
      assert.equal(env.uploadedCalls.length, 0);

      // Duplicate SHA-256 matching taken_down resource hides metadata
      const takenDownDupForm = new FormData();
      takenDownDupForm.append("title", "Reupload Removed");
      takenDownDupForm.append("resourceType", "past_exam");
      takenDownDupForm.append("courseId", ID.courseCs101);
      takenDownDupForm.append(
        "file",
        new Blob([Buffer.from("%PDF-1.4 taken-down")], { type: "application/pdf" }),
        "reupload.pdf"
      );

      const tdDupRes = await fetch(`${baseUrl}/api/resources`, {
        method: "POST",
        headers: { Authorization: `Bearer ${verifiedToken}` },
        body: takenDownDupForm,
      });
      assert.equal(tdDupRes.status, 409);
      const tdDupBody = (await tdDupRes.json()) as {
        success: boolean;
        message: string;
        data?: unknown;
      };
      assert.equal(tdDupBody.success, false);
      assert.equal(
        tdDupBody.message,
        "This file matches a removed Study Resource and cannot be re-uploaded."
      );
      assert.equal("data" in tdDupBody, false);
      assert.equal(env.uploadedCalls.length, 0);

      // Valid upload succeeds as unverified & omits publicId
      const validForm = new FormData();
      validForm.append("title", "Data Structures Notes");
      validForm.append("resourceType", "notes");
      validForm.append("courseId", ID.courseCs101);
      validForm.append("academicYear", "2024-2025");
      validForm.append("semester", "semester_2");
      validForm.append("teacherName", "  Dr. Sara  ");
      validForm.append("tags", "Trees, Graphs");
      validForm.append(
        "file",
        new Blob(["%PDF-1.4 brand-new-content"], { type: "application/pdf" }),
        "ds-notes.pdf"
      );

      const okRes = await fetch(`${baseUrl}/api/resources`, {
        method: "POST",
        headers: { Authorization: `Bearer ${verifiedToken}` },
        body: validForm,
      });
      assert.equal(okRes.status, 201);
      const okBody = (await okRes.json()) as {
        data: Record<string, unknown>;
      };
      assert.equal(okBody.data.verificationStatus, "unverified");
      assert.equal(okBody.data.academicYear, "2024/25");
      assert.equal(okBody.data.teacherName, "Dr. Sara");
      assert.equal(okBody.data.originalFilename, "ds-notes.pdf");
      assert.deepEqual(okBody.data.tags, ["trees", "graphs"]);
      assert.equal("publicId" in okBody.data, false);
      assert.deepEqual(env.uploadedCalls, ["ds-notes.pdf"]);

      // DB error cleans up uploaded orphan file
      env.setFailNextResourceCreate(true);
      const failForm = new FormData();
      failForm.append("title", "Orphan Test");
      failForm.append("resourceType", "slides");
      failForm.append("courseId", ID.courseCs101);
      failForm.append(
        "file",
        new Blob(["%PDF-1.4 orphan-test"], { type: "application/pdf" }),
        "orphan.pdf"
      );
      const failRes = await fetch(`${baseUrl}/api/resources`, {
        method: "POST",
        headers: { Authorization: `Bearer ${verifiedToken}` },
        body: failForm,
      });
      assert.equal(failRes.status, 500);
      assert.deepEqual(env.deletedCalls, ["camparc-resources/mock-orphan.pdf"]);

      // P2002 race condition on contentHash cleans up uploaded file and returns 409
      const raceBuffer = Buffer.from("%PDF-1.4 race-file-content");
      env.setRaceNextResourceCreate(raceBuffer);
      const raceForm = new FormData();
      raceForm.append("title", "Losing Concurrent Upload");
      raceForm.append("resourceType", "notes");
      raceForm.append("courseId", ID.courseCs101);
      raceForm.append(
        "file",
        new Blob([raceBuffer], { type: "application/pdf" }),
        "losing.pdf"
      );
      const raceRes = await fetch(`${baseUrl}/api/resources`, {
        method: "POST",
        headers: { Authorization: `Bearer ${verifiedToken}` },
        body: raceForm,
      });
      assert.equal(raceRes.status, 409);
      const raceBody = (await raceRes.json()) as {
        data: { existingResource: { title: string } };
      };
      assert.equal(
        raceBody.data.existingResource.title,
        "Winning Concurrent Upload"
      );
      assert.deepEqual(env.deletedCalls, [
        "camparc-resources/mock-orphan.pdf",
        "camparc-resources/mock-losing.pdf",
      ]);
    });
  });

  it("filters public list, hides taken_down, handles download, and enforces PATCH scopes", async () => {
    const env = createFakeEnv();
    const ownerToken = signToken(ID.userVerified, "student");
    const otherToken = signToken(ID.userOther, "student");
    const csModToken = signToken(ID.userModCs, "moderator");
    const mathModToken = signToken(ID.userModMath, "moderator");
    const adminToken = signToken(ID.userAdmin, "admin");

    await withServer(env.app, async (baseUrl) => {
      // Public list excludes taken_down even if explicitly requested
      const publicList = await fetch(`${baseUrl}/api/resources`);
      assert.equal(publicList.status, 200);
      const publicBody = (await publicList.json()) as {
        data: Array<{ id: string }>;
      };
      assert.deepEqual(
        publicBody.data.map((r) => r.id).sort(),
        [ID.resActive, ID.resMath].sort()
      );

      const sneakTakenDown = await fetch(
        `${baseUrl}/api/resources?verificationStatus=taken_down`
      );
      const sneakBody = (await sneakTakenDown.json()) as {
        data: Array<{ id: string }>;
      };
      assert.equal(
        sneakBody.data.some((r) => r.id === ID.resTakenDown),
        false
      );

      // Admin can explicitly list taken_down
      const adminTakenDown = await fetch(
        `${baseUrl}/api/resources?verificationStatus=taken_down`,
        { headers: { Authorization: `Bearer ${adminToken}` } }
      );
      const adminBody = (await adminTakenDown.json()) as {
        data: Array<{ id: string }>;
      };
      assert.deepEqual(
        adminBody.data.map((r) => r.id),
        [ID.resTakenDown]
      );

      // Multi-filter checks
      const byTeacher = await fetch(
        `${baseUrl}/api/resources?teacherName=abebe&academicYear=2024/25&semester=semester_1&examType=midterm&department=computer-science&tag=loops&search=CSC101`
      );
      const byTeacherBody = (await byTeacher.json()) as {
        data: Array<{ id: string }>;
      };
      assert.deepEqual(
        byTeacherBody.data.map((r) => r.id),
        [ID.resActive]
      );

      // taken_down returns 404 on GET /:id and /:id/download for public
      const hiddenGet = await fetch(`${baseUrl}/api/resources/${ID.resTakenDown}`);
      assert.equal(hiddenGet.status, 404);
      const hiddenDl = await fetch(
        `${baseUrl}/api/resources/${ID.resTakenDown}/download`,
        { redirect: "manual" }
      );
      assert.equal(hiddenDl.status, 404);

      // Active download redirects 302 and preserves /raw/upload/ URL
      const dlRes = await fetch(
        `${baseUrl}/api/resources/${ID.resActive}/download`,
        { redirect: "manual" }
      );
      assert.equal(dlRes.status, 302);
      assert.equal(dlRes.headers.get("x-content-type-options"), "nosniff");
      assert.equal(
        dlRes.headers.get("location"),
        "https://res.cloudinary.com/demo/raw/upload/v1/camparc-resources/secret-public-id-1.pdf"
      );

      const dlJson = await fetch(
        `${baseUrl}/api/resources/${ID.resActive}/download?format=json`
      );
      assert.equal(dlJson.status, 200);
      const dlJsonBody = (await dlJson.json()) as {
        data: { url: string; filename: string };
      };
      assert.equal(dlJsonBody.data.filename, "csc101-midterm.pdf");

      // Fallback download filename derives extension from mimeType
      const mathRow = env.resources.find((r) => r.id === ID.resMath)!;
      mathRow.originalFilename = null;
      mathRow.mimeType =
        "application/vnd.openxmlformats-officedocument.presentationml.presentation";
      const dlFallback = await fetch(
        `${baseUrl}/api/resources/${ID.resMath}/download?format=json`
      );
      assert.equal(dlFallback.status, 200);
      const dlFallbackBody = (await dlFallback.json()) as {
        data: { filename: string };
      };
      assert.equal(dlFallbackBody.data.filename, "Limits Summary Notes.pptx");

      // Owner cannot PATCH a taken_down resource -> 403
      const denyOwnerTakenDown = await fetch(
        `${baseUrl}/api/resources/${ID.resTakenDown}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${ownerToken}`,
          },
          body: JSON.stringify({ title: "Trying to edit removed" }),
        }
      );
      assert.equal(denyOwnerTakenDown.status, 403);

      // PATCH permissions: owner allowed, unrelated student forbidden, out-of-scope mod forbidden, scoped mod allowed
      const denyOther = await fetch(`${baseUrl}/api/resources/${ID.resActive}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${otherToken}`,
        },
        body: JSON.stringify({ title: "Hijacked" }),
      });
      assert.equal(denyOther.status, 403);

      const denyOutOfScope = await fetch(
        `${baseUrl}/api/resources/${ID.resActive}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${mathModToken}`,
          },
          body: JSON.stringify({ title: "Wrong Dept Edit" }),
        }
      );
      assert.equal(denyOutOfScope.status, 403);

      const allowOwner = await fetch(
        `${baseUrl}/api/resources/${ID.resActive}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${ownerToken}`,
          },
          body: JSON.stringify({
            title: "CSC101 Midterm Exam (Updated)",
            verificationStatus: "taken_down", // must be ignored!
          }),
        }
      );
      assert.equal(allowOwner.status, 200);
      const ownerBody = (await allowOwner.json()) as {
        data: { title: string; verificationStatus: string };
      };
      assert.equal(ownerBody.data.title, "CSC101 Midterm Exam (Updated)");
      assert.equal(ownerBody.data.verificationStatus, "verified");

      const allowScopedMod = await fetch(
        `${baseUrl}/api/resources/${ID.resActive}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${csModToken}`,
          },
          body: JSON.stringify({ teacherName: "Dr. Abebe T." }),
        }
      );
      assert.equal(allowScopedMod.status, 200);
      const modBody = (await allowScopedMod.json()) as {
        data: { teacherName: string };
      };
      assert.equal(modBody.data.teacherName, "Dr. Abebe T.");
    });
  });
});

describe("Ratings API", () => {
  it("guards writes by verification, validates 1-5 integer, hides taken_down, and recalculates averages", async () => {
    const env = createFakeEnv();
    const unverifiedToken = signToken(ID.userUnverified, "student");
    const verifiedToken = signToken(ID.userVerified, "student");
    const otherToken = signToken(ID.userOther, "student");

    await withServer(env.app, async (baseUrl) => {
      // Public GET works for active, 404 for taken_down
      const getOk = await fetch(
        `${baseUrl}/api/resources/${ID.resActive}/ratings`
      );
      assert.equal(getOk.status, 200);
      const getHidden = await fetch(
        `${baseUrl}/api/resources/${ID.resTakenDown}/ratings`
      );
      assert.equal(getHidden.status, 404);

      // Unverified rejected with 403
      const denyPut = await fetch(
        `${baseUrl}/api/resources/${ID.resActive}/ratings`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${unverifiedToken}`,
          },
          body: JSON.stringify({ score: 5 }),
        }
      );
      assert.equal(denyPut.status, 403);

      const denyDel = await fetch(
        `${baseUrl}/api/resources/${ID.resActive}/ratings`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${unverifiedToken}` },
        }
      );
      assert.equal(denyDel.status, 403);

      // Invalid scores rejected with 400
      for (const badScore of [0, 6, 3.5, "5"]) {
        const badRes = await fetch(
          `${baseUrl}/api/resources/${ID.resActive}/ratings`,
          {
            method: "PUT",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${verifiedToken}`,
            },
            body: JSON.stringify({ score: badScore }),
          }
        );
        assert.equal(badRes.status, 400);
      }

      // Rating a taken_down resource returns 404
      const rateHidden = await fetch(
        `${baseUrl}/api/resources/${ID.resTakenDown}/ratings`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${verifiedToken}`,
          },
          body: JSON.stringify({ score: 4 }),
        }
      );
      assert.equal(rateHidden.status, 404);

      // Valid ratings recalculate avgRating & ratingCount
      const r1 = await fetch(
        `${baseUrl}/api/resources/${ID.resActive}/ratings`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${verifiedToken}`,
          },
          body: JSON.stringify({ score: 5, review: "Super clear scan!" }),
        }
      );
      assert.equal(r1.status, 200);
      const r1Body = (await r1.json()) as {
        data: { avgRating: number; ratingCount: number };
      };
      assert.equal(r1Body.data.avgRating, 5);
      assert.equal(r1Body.data.ratingCount, 1);

      const r2 = await fetch(
        `${baseUrl}/api/resources/${ID.resActive}/ratings`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${otherToken}`,
          },
          body: JSON.stringify({ score: 3 }),
        }
      );
      assert.equal(r2.status, 200);
      const r2Body = (await r2.json()) as {
        data: { avgRating: number; ratingCount: number };
      };
      assert.equal(r2Body.data.avgRating, 4);
      assert.equal(r2Body.data.ratingCount, 2);

      // GET ratings includes userId and user.id for matching current user rating
      const getAfter = await fetch(
        `${baseUrl}/api/resources/${ID.resActive}/ratings`
      );
      assert.equal(getAfter.status, 200);
      const getAfterBody = (await getAfter.json()) as {
        data: {
          avgRating: number;
          ratings: Array<{
            userId: string;
            user: { id: string; name: string };
          }>;
        };
      };
      assert.strictEqual(getAfterBody.data.avgRating, 4);
      assert.equal(getAfterBody.data.ratings.length, 2);
      for (const rating of getAfterBody.data.ratings) {
        assert.ok(rating.userId);
        assert.equal(rating.user.id, rating.userId);
        assert.ok(rating.user.name);
      }

      // Invalid UUID returns 400 on GET, PUT, DELETE
      assert.equal(
        (await fetch(`${baseUrl}/api/resources/not-a-uuid/ratings`)).status,
        400
      );
      assert.equal(
        (
          await fetch(`${baseUrl}/api/resources/not-a-uuid/ratings`, {
            method: "PUT",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${verifiedToken}`,
            },
            body: JSON.stringify({ score: 4 }),
          })
        ).status,
        400
      );
      assert.equal(
        (
          await fetch(`${baseUrl}/api/resources/not-a-uuid/ratings`, {
            method: "DELETE",
            headers: { Authorization: `Bearer ${verifiedToken}` },
          })
        ).status,
        400
      );

      // Review over 500 chars returns 400
      const longReviewRes = await fetch(
        `${baseUrl}/api/resources/${ID.resActive}/ratings`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${verifiedToken}`,
          },
          body: JSON.stringify({ score: 5, review: "a".repeat(501) }),
        }
      );
      assert.equal(longReviewRes.status, 400);
    });
  });
});
