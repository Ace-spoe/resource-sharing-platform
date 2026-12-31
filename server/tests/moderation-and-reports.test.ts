import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import express, { type Express } from "express";
import jwt from "jsonwebtoken";
import type {
  PrismaClient,
  ReportStatus,
  Role,
  VerificationStatus,
} from "../generated/prisma/client.ts";
import errorHandler from "../src/middleware/errorHandler";
import notFound from "../src/middleware/notFound";
import { createAdminModeratorsRouter } from "../src/routes/adminModerators.routes";
import {
  createModerationQueueRouter,
  createModerationResourceRouter,
} from "../src/routes/moderation.routes";
import { createReportRouter } from "../src/routes/report.routes";
import {
  buildScopedResourceWhere,
  canModerateCourse,
} from "../src/utils/moderationAuth";

const TEST_SECRET = "moderation-unit-test-secret";

const IDS = {
  admin: "11111111-1111-4111-8111-111111111101",
  modCsCourse: "11111111-1111-4111-8111-111111111102",
  modMathDept: "11111111-1111-4111-8111-111111111103",
  modUnscoped: "11111111-1111-4111-8111-111111111104",
  studentVerified: "11111111-1111-4111-8111-111111111105",
  studentUnverified: "11111111-1111-4111-8111-111111111106",
  studentCandidate: "11111111-1111-4111-8111-111111111107",
  missingUser: "11111111-1111-4111-8111-111111111199",

  deptCs: "22222222-2222-4222-8222-222222222201",
  deptMath: "22222222-2222-4222-8222-222222222202",
  missingDept: "22222222-2222-4222-8222-222222222299",

  courseCs101: "33333333-3333-4333-8333-333333333301",
  courseCs201: "33333333-3333-4333-8333-333333333302",
  courseMath101: "33333333-3333-4333-8333-333333333303",
  missingCourse: "33333333-3333-4333-8333-333333333399",

  resCs101Unverified: "44444444-4444-4444-8444-444444444401",
  resCs201Unverified: "44444444-4444-4444-8444-444444444402",
  resMath101Unverified: "44444444-4444-4444-8444-444444444403",
  resCs101TakenDown: "44444444-4444-4444-8444-444444444404",
  missingResource: "44444444-4444-4444-8444-444444444499",

  scopeModCs101: "55555555-5555-4555-8555-555555555501",
  scopeModMathDept: "55555555-5555-4555-8555-555555555502",
  missingScope: "55555555-5555-4555-8555-555555555599",

  reportCs101Open: "66666666-6666-4666-8666-666666666601",
  reportMath101Open: "66666666-6666-4666-8666-666666666602",
  reportCs101Dismissed: "66666666-6666-4666-8666-666666666603",
  missingReport: "66666666-6666-4666-8666-666666666699",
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
}

interface CourseRow {
  id: string;
  code: string;
  title: string;
}

interface CourseDeptRow {
  courseId: string;
  departmentId: string;
}

interface ScopeRow {
  id: string;
  userId: string;
  departmentId: string | null;
  courseId: string | null;
  createdAt: Date;
}

interface ResourceRow {
  id: string;
  title: string;
  courseId: string;
  uploaderId: string | null;
  publicId: string | null;
  contentHash: string | null;
  verificationStatus: VerificationStatus;
  verifiedById: string | null;
  verifiedAt: Date | null;
  takedownReason: string | null;
  takenDownById: string | null;
  takenDownAt: Date | null;
  createdAt: Date;
}

interface ReportRow {
  id: string;
  resourceId: string;
  reporterId: string;
  reason: string;
  details: string | null;
  status: ReportStatus;
  resolvedById: string | null;
  resolutionNote: string | null;
  resolvedAt: Date | null;
  createdAt: Date;
}

function makeUuid(counter: number): string {
  return `99999999-9999-4999-8999-${String(counter).padStart(12, "0")}`;
}

function createFakeState() {
  let seq = 1;

  const users: UserRow[] = [
    {
      id: IDS.admin,
      name: "Admin User",
      email: "admin@univ.edu",
      role: "admin",
      emailVerifiedAt: new Date("2026-01-01T00:00:00.000Z"),
      isAlumnus: false,
    },
    {
      id: IDS.modCsCourse,
      name: "CS101 Mod",
      email: "mod.cs101@univ.edu",
      role: "moderator",
      emailVerifiedAt: new Date("2026-01-01T00:00:00.000Z"),
      isAlumnus: false,
    },
    {
      id: IDS.modMathDept,
      name: "Math Dept Mod",
      email: "mod.math@univ.edu",
      role: "moderator",
      emailVerifiedAt: new Date("2026-01-01T00:00:00.000Z"),
      isAlumnus: false,
    },
    {
      id: IDS.modUnscoped,
      name: "Unscoped Mod",
      email: "mod.none@univ.edu",
      role: "moderator",
      emailVerifiedAt: new Date("2026-01-01T00:00:00.000Z"),
      isAlumnus: false,
    },
    {
      id: IDS.studentVerified,
      name: "Verified Student",
      email: "verified@univ.edu",
      role: "student",
      emailVerifiedAt: new Date("2026-01-01T00:00:00.000Z"),
      isAlumnus: false,
    },
    {
      id: IDS.studentUnverified,
      name: "Unverified Student",
      email: "unverified@univ.edu",
      role: "student",
      emailVerifiedAt: null,
      isAlumnus: false,
    },
    {
      id: IDS.studentCandidate,
      name: "Candidate Student",
      email: "candidate@univ.edu",
      role: "student",
      emailVerifiedAt: new Date("2026-01-01T00:00:00.000Z"),
      isAlumnus: false,
    },
  ];

  const departments: DeptRow[] = [
    { id: IDS.deptCs, name: "Computer Science", slug: "computer-science" },
    { id: IDS.deptMath, name: "Mathematics", slug: "mathematics" },
  ];

  const courses: CourseRow[] = [
    { id: IDS.courseCs101, code: "CSC101", title: "Intro to Programming" },
    { id: IDS.courseCs201, code: "CSC201", title: "Data Structures" },
    { id: IDS.courseMath101, code: "MTH101", title: "Calculus I" },
  ];

  const courseDepartments: CourseDeptRow[] = [
    { courseId: IDS.courseCs101, departmentId: IDS.deptCs },
    { courseId: IDS.courseCs201, departmentId: IDS.deptCs },
    { courseId: IDS.courseMath101, departmentId: IDS.deptMath },
  ];

  const moderatorScopes: ScopeRow[] = [
    {
      id: IDS.scopeModCs101,
      userId: IDS.modCsCourse,
      departmentId: null,
      courseId: IDS.courseCs101,
      createdAt: new Date("2026-01-02T00:00:00.000Z"),
    },
    {
      id: IDS.scopeModMathDept,
      userId: IDS.modMathDept,
      departmentId: IDS.deptMath,
      courseId: null,
      createdAt: new Date("2026-01-03T00:00:00.000Z"),
    },
  ];

  const resources: ResourceRow[] = [
    {
      id: IDS.resCs101Unverified,
      title: "CSC101 Midterm 2025",
      courseId: IDS.courseCs101,
      uploaderId: IDS.studentVerified,
      publicId: "secret-pub-1",
      contentHash: "secret-hash-1",
      verificationStatus: "unverified",
      verifiedById: null,
      verifiedAt: null,
      takedownReason: null,
      takenDownById: null,
      takenDownAt: null,
      createdAt: new Date("2026-02-01T00:00:00.000Z"),
    },
    {
      id: IDS.resCs201Unverified,
      title: "CSC201 Notes",
      courseId: IDS.courseCs201,
      uploaderId: IDS.studentVerified,
      publicId: "secret-pub-2",
      contentHash: "secret-hash-2",
      verificationStatus: "unverified",
      verifiedById: null,
      verifiedAt: null,
      takedownReason: null,
      takenDownById: null,
      takenDownAt: null,
      createdAt: new Date("2026-02-02T00:00:00.000Z"),
    },
    {
      id: IDS.resMath101Unverified,
      title: "MTH101 Final 2024",
      courseId: IDS.courseMath101,
      uploaderId: IDS.studentVerified,
      publicId: "secret-pub-3",
      contentHash: "secret-hash-3",
      verificationStatus: "unverified",
      verifiedById: null,
      verifiedAt: null,
      takedownReason: null,
      takenDownById: null,
      takenDownAt: null,
      createdAt: new Date("2026-02-03T00:00:00.000Z"),
    },
    {
      id: IDS.resCs101TakenDown,
      title: "CSC101 Copyrighted Scan",
      courseId: IDS.courseCs101,
      uploaderId: IDS.studentVerified,
      publicId: "secret-pub-4",
      contentHash: "secret-hash-4",
      verificationStatus: "taken_down",
      verifiedById: null,
      verifiedAt: null,
      takedownReason: "Copyright notice",
      takenDownById: IDS.admin,
      takenDownAt: new Date("2026-02-04T00:00:00.000Z"),
      createdAt: new Date("2026-02-04T00:00:00.000Z"),
    },
  ];

  const reports: ReportRow[] = [
    {
      id: IDS.reportCs101Open,
      resourceId: IDS.resCs101Unverified,
      reporterId: IDS.studentVerified,
      reason: "Wrong course",
      details: "Looks like CS201",
      status: "open",
      resolvedById: null,
      resolutionNote: null,
      resolvedAt: null,
      createdAt: new Date("2026-03-01T00:00:00.000Z"),
    },
    {
      id: IDS.reportMath101Open,
      resourceId: IDS.resMath101Unverified,
      reporterId: IDS.studentVerified,
      reason: "Blurry scan",
      details: null,
      status: "open",
      resolvedById: null,
      resolutionNote: null,
      resolvedAt: null,
      createdAt: new Date("2026-03-02T00:00:00.000Z"),
    },
    {
      id: IDS.reportCs101Dismissed,
      resourceId: IDS.resCs101Unverified,
      reporterId: IDS.studentVerified,
      reason: "Already fixed",
      details: null,
      status: "dismissed",
      resolvedById: IDS.admin,
      resolutionNote: "Duplicate report",
      resolvedAt: new Date("2026-03-03T00:00:00.000Z"),
      createdAt: new Date("2026-03-03T00:00:00.000Z"),
    },
  ];

  function hydrateScope(scope: ScopeRow) {
    const user = users.find((u) => u.id === scope.userId)!;
    const department = scope.departmentId
      ? departments.find((d) => d.id === scope.departmentId) ?? null
      : null;
    const course = scope.courseId
      ? courses.find((c) => c.id === scope.courseId) ?? null
      : null;
    return {
      ...scope,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
      department: department
        ? { id: department.id, name: department.name, slug: department.slug }
        : null,
      course: course
        ? { id: course.id, code: course.code, title: course.title }
        : null,
    };
  }

  function hydrateResource(
    resource: ResourceRow,
    omit?: { publicId?: boolean; contentHash?: boolean }
  ) {
    const course = courses.find((c) => c.id === resource.courseId)!;
    const linkedDepts = courseDepartments
      .filter((cd) => cd.courseId === course.id)
      .map((cd) => {
        const dept = departments.find((d) => d.id === cd.departmentId)!;
        return { department: { id: dept.id, name: dept.name, slug: dept.slug } };
      });
    const uploader = resource.uploaderId
      ? users.find((u) => u.id === resource.uploaderId) ?? null
      : null;
    const verifiedBy = resource.verifiedById
      ? users.find((u) => u.id === resource.verifiedById) ?? null
      : null;
    const takenDownBy = resource.takenDownById
      ? users.find((u) => u.id === resource.takenDownById) ?? null
      : null;

    const result: Record<string, unknown> = {
      ...resource,
      course: {
        id: course.id,
        code: course.code,
        title: course.title,
        departments: linkedDepts,
      },
      uploader: uploader ? { id: uploader.id, name: uploader.name } : null,
      verifiedBy: verifiedBy ? { id: verifiedBy.id, name: verifiedBy.name } : null,
      takenDownBy: takenDownBy
        ? { id: takenDownBy.id, name: takenDownBy.name }
        : null,
      _count: {
        reports: reports.filter((r) => r.resourceId === resource.id).length,
      },
    };
    if (omit?.publicId) delete result.publicId;
    if (omit?.contentHash) delete result.contentHash;
    return result;
  }

  function hydrateReport(report: ReportRow) {
    const resource = resources.find((r) => r.id === report.resourceId)!;
    const course = courses.find((c) => c.id === resource.courseId)!;
    const reporter = users.find((u) => u.id === report.reporterId)!;
    const resolvedBy = report.resolvedById
      ? users.find((u) => u.id === report.resolvedById) ?? null
      : null;

    return {
      ...report,
      resource: {
        id: resource.id,
        title: resource.title,
        verificationStatus: resource.verificationStatus,
        courseId: resource.courseId,
        course: { id: course.id, code: course.code, title: course.title },
      },
      reporter: { id: reporter.id, name: reporter.name },
      resolvedBy: resolvedBy
        ? { id: resolvedBy.id, name: resolvedBy.name }
        : null,
    };
  }

  function matchesResourceWhere(
    resource: ResourceRow,
    where?: Record<string, unknown>
  ): boolean {
    if (!where || Object.keys(where).length === 0) return true;

    if (Array.isArray(where.AND)) {
      if (
        !where.AND.every((clause) =>
          matchesResourceWhere(resource, clause as Record<string, unknown>)
        )
      ) {
        return false;
      }
    }

    if (Array.isArray(where.OR)) {
      if (
        !where.OR.some((clause) =>
          matchesResourceWhere(resource, clause as Record<string, unknown>)
        )
      ) {
        return false;
      }
    }

    if (typeof where.id === "string" && resource.id !== where.id) {
      return false;
    }
    if (
      where.id &&
      typeof where.id === "object" &&
      "in" in where.id &&
      Array.isArray((where.id as { in: unknown[] }).in)
    ) {
      if (!(where.id as { in: string[] }).in.includes(resource.id)) {
        return false;
      }
    }

    if (
      typeof where.verificationStatus === "string" &&
      resource.verificationStatus !== where.verificationStatus
    ) {
      return false;
    }

    if (
      where.courseId &&
      typeof where.courseId === "object" &&
      "in" in where.courseId &&
      Array.isArray((where.courseId as { in: unknown[] }).in)
    ) {
      if (!(where.courseId as { in: string[] }).in.includes(resource.courseId)) {
        return false;
      }
    }

    if (where.course && typeof where.course === "object") {
      const courseWhere = where.course as {
        departments?: { some?: { departmentId?: { in?: string[] } } };
      };
      const deptIn = courseWhere.departments?.some?.departmentId?.in;
      if (Array.isArray(deptIn)) {
        const linked = courseDepartments.some(
          (cd) =>
            cd.courseId === resource.courseId && deptIn.includes(cd.departmentId)
        );
        if (!linked) return false;
      }
    }

    return true;
  }

  const fakePrisma = {
    $transaction: async <T>(fn: (tx: PrismaClient) => Promise<T>): Promise<T> =>
      fn(fakePrisma as unknown as PrismaClient),
    user: {
      findUnique: async (args: { where: { id: string } }) =>
        users.find((u) => u.id === args.where.id) ?? null,
      update: async (args: {
        where: { id: string };
        data: Partial<UserRow>;
      }) => {
        const user = users.find((u) => u.id === args.where.id);
        if (!user) throw Object.assign(new Error("Not found"), { code: "P2025" });
        Object.assign(user, args.data);
        return { ...user };
      },
    },
    department: {
      findUnique: async (args: { where: { id: string } }) =>
        departments.find((d) => d.id === args.where.id) ?? null,
    },
    course: {
      findUnique: async (args: { where: { id: string } }) =>
        courses.find((c) => c.id === args.where.id) ?? null,
    },
    courseDepartment: {
      findFirst: async (args: {
        where: { courseId: string; departmentId: { in: string[] } };
      }) =>
        courseDepartments.find(
          (cd) =>
            cd.courseId === args.where.courseId &&
            args.where.departmentId.in.includes(cd.departmentId)
        ) ?? null,
    },
    moderatorScope: {
      findMany: async (args?: { where?: { userId?: string } }) => {
        const filtered = args?.where?.userId
          ? moderatorScopes.filter((s) => s.userId === args.where!.userId)
          : [...moderatorScopes];
        return filtered.map(hydrateScope);
      },
      findUnique: async (args: { where: { id: string } }) =>
        moderatorScopes.find((s) => s.id === args.where.id) ?? null,
      findFirst: async (args: {
        where: {
          userId?: string;
          departmentId?: string | null;
          courseId?: string | null;
        };
      }) =>
        moderatorScopes.find((s) => {
          if (args.where.userId !== undefined && s.userId !== args.where.userId) {
            return false;
          }
          if (
            args.where.departmentId !== undefined &&
            s.departmentId !== args.where.departmentId
          ) {
            return false;
          }
          if (
            args.where.courseId !== undefined &&
            s.courseId !== args.where.courseId
          ) {
            return false;
          }
          return true;
        }) ?? null,
      count: async (args: { where: { userId: string } }) =>
        moderatorScopes.filter((s) => s.userId === args.where.userId).length,
      create: async (args: {
        data: {
          userId: string;
          departmentId: string | null;
          courseId: string | null;
        };
      }) => {
        const created: ScopeRow = {
          id: makeUuid(seq++),
          userId: args.data.userId,
          departmentId: args.data.departmentId,
          courseId: args.data.courseId,
          createdAt: new Date(),
        };
        moderatorScopes.push(created);
        return hydrateScope(created);
      },
      delete: async (args: { where: { id: string } }) => {
        const index = moderatorScopes.findIndex((s) => s.id === args.where.id);
        if (index === -1) {
          throw Object.assign(new Error("Not found"), { code: "P2025" });
        }
        const [removed] = moderatorScopes.splice(index, 1);
        return removed;
      },
    },
    resource: {
      findUnique: async (args: {
        where: { id: string };
        omit?: { publicId?: boolean; contentHash?: boolean };
      }) => {
        const resource = resources.find((r) => r.id === args.where.id);
        return resource ? hydrateResource(resource, args.omit) : null;
      },
      findMany: async (args?: {
        where?: Record<string, unknown>;
        omit?: { publicId?: boolean; contentHash?: boolean };
      }) =>
        resources
          .filter((r) => matchesResourceWhere(r, args?.where))
          .map((r) => hydrateResource(r, args?.omit)),
      update: async (args: {
        where: { id: string };
        data: Partial<ResourceRow>;
        omit?: { publicId?: boolean; contentHash?: boolean };
      }) => {
        const resource = resources.find((r) => r.id === args.where.id);
        if (!resource) {
          throw Object.assign(new Error("Not found"), { code: "P2025" });
        }
        Object.assign(resource, args.data);
        return hydrateResource(resource, args.omit);
      },
    },
    report: {
      findUnique: async (args: { where: { id: string } }) => {
        const report = reports.find((r) => r.id === args.where.id);
        return report ? hydrateReport(report) : null;
      },
      findMany: async (args?: {
        where?: { status?: ReportStatus; resource?: Record<string, unknown> };
      }) =>
        reports
          .filter((r) => {
            if (args?.where?.status && r.status !== args.where.status) {
              return false;
            }
            if (args?.where?.resource) {
              const resource = resources.find((res) => res.id === r.resourceId);
              if (
                !resource ||
                !matchesResourceWhere(resource, args.where.resource)
              ) {
                return false;
              }
            }
            return true;
          })
          .map(hydrateReport),
      create: async (args: {
        data: {
          resourceId: string;
          reporterId: string;
          reason: string;
          details: string | null;
          status: ReportStatus;
        };
      }) => {
        const created: ReportRow = {
          id: makeUuid(seq++),
          resourceId: args.data.resourceId,
          reporterId: args.data.reporterId,
          reason: args.data.reason,
          details: args.data.details,
          status: args.data.status,
          resolvedById: null,
          resolutionNote: null,
          resolvedAt: null,
          createdAt: new Date(),
        };
        reports.push(created);
        return hydrateReport(created);
      },
      update: async (args: {
        where: { id: string };
        data: Partial<ReportRow>;
      }) => {
        const report = reports.find((r) => r.id === args.where.id);
        if (!report) {
          throw Object.assign(new Error("Not found"), { code: "P2025" });
        }
        Object.assign(report, args.data);
        return hydrateReport(report);
      },
    },
  };

  return {
    prisma: fakePrisma as unknown as PrismaClient,
    users,
    moderatorScopes,
    resources,
    reports,
  };
}

function makeToken(id: string, role: Role): string {
  return jwt.sign({ id, role }, TEST_SECRET, { expiresIn: "1h" });
}

function authHeader(id: string, role: Role): Record<string, string> {
  return { Authorization: `Bearer ${makeToken(id, role)}` };
}

function createTestApp(prisma: PrismaClient): Express {
  const app = express();
  app.use(express.json());
  app.use(
    "/api/admin/moderators",
    createAdminModeratorsRouter({ prisma, jwtSecret: TEST_SECRET })
  );
  app.use(
    "/api/resources",
    createModerationResourceRouter({ prisma, jwtSecret: TEST_SECRET })
  );
  app.use(
    "/api/moderation",
    createModerationQueueRouter({ prisma, jwtSecret: TEST_SECRET })
  );
  app.use(
    "/api/reports",
    createReportRouter({ prisma, jwtSecret: TEST_SECRET })
  );
  app.use(notFound);
  app.use(errorHandler);
  return app;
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

describe("moderationAuth helpers", () => {
  it("builds impossible filter when scopes are empty", () => {
    assert.deepEqual(
      buildScopedResourceWhere({ departmentIds: [], courseIds: [] }),
      { id: { in: [] } }
    );
    assert.deepEqual(
      buildScopedResourceWhere({
        departmentIds: [],
        courseIds: [IDS.courseCs101],
      }),
      { courseId: { in: [IDS.courseCs101] } }
    );
    assert.deepEqual(
      buildScopedResourceWhere({
        departmentIds: [IDS.deptMath],
        courseIds: [IDS.courseCs101],
      }),
      {
        OR: [
          { courseId: { in: [IDS.courseCs101] } },
          {
            course: {
              departments: { some: { departmentId: { in: [IDS.deptMath] } } },
            },
          },
        ],
      }
    );
  });

  it("evaluates canModerateCourse for admin, student, course-scoped, dept-scoped, and unscoped moderators", async () => {
    const { prisma } = createFakeState();

    assert.equal(
      await canModerateCourse(
        prisma,
        { id: IDS.admin, role: "admin" },
        IDS.courseCs201
      ),
      true
    );
    assert.equal(
      await canModerateCourse(
        prisma,
        { id: IDS.studentVerified, role: "student" },
        IDS.courseCs101
      ),
      false
    );
    assert.equal(
      await canModerateCourse(
        prisma,
        { id: IDS.modCsCourse, role: "moderator" },
        IDS.courseCs101
      ),
      true
    );
    assert.equal(
      await canModerateCourse(
        prisma,
        { id: IDS.modCsCourse, role: "moderator" },
        IDS.courseCs201
      ),
      false
    );
    assert.equal(
      await canModerateCourse(
        prisma,
        { id: IDS.modMathDept, role: "moderator" },
        IDS.courseMath101
      ),
      true
    );
    assert.equal(
      await canModerateCourse(
        prisma,
        { id: IDS.modMathDept, role: "moderator" },
        IDS.courseCs101
      ),
      false
    );
    assert.equal(
      await canModerateCourse(
        prisma,
        { id: IDS.modUnscoped, role: "moderator" },
        IDS.courseCs101
      ),
      false
    );
  });
});

describe("admin moderator scopes API", () => {
  it("enforces admin role, validates scope payload, promotes student, handles duplicates, and demotes only when last scope is removed", async () => {
    const state = createFakeState();
    const app = createTestApp(state.prisma);

    await withServer(app, async (baseUrl) => {
      // Unauthenticated -> 401
      assert.equal(
        (await fetch(`${baseUrl}/api/admin/moderators`)).status,
        401
      );

      // Student -> 403
      assert.equal(
        (
          await fetch(`${baseUrl}/api/admin/moderators`, {
            headers: authHeader(IDS.studentVerified, "student"),
          })
        ).status,
        403
      );

      // Moderator -> 403
      assert.equal(
        (
          await fetch(`${baseUrl}/api/admin/moderators`, {
            method: "POST",
            headers: {
              ...authHeader(IDS.modCsCourse, "moderator"),
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              userId: IDS.studentCandidate,
              courseId: IDS.courseCs101,
            }),
          })
        ).status,
        403
      );

      // Both departmentId and courseId -> 400
      assert.equal(
        (
          await fetch(`${baseUrl}/api/admin/moderators`, {
            method: "POST",
            headers: {
              ...authHeader(IDS.admin, "admin"),
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              userId: IDS.studentCandidate,
              departmentId: IDS.deptCs,
              courseId: IDS.courseCs101,
            }),
          })
        ).status,
        400
      );

      // Neither -> 400
      assert.equal(
        (
          await fetch(`${baseUrl}/api/admin/moderators`, {
            method: "POST",
            headers: {
              ...authHeader(IDS.admin, "admin"),
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ userId: IDS.studentCandidate }),
          })
        ).status,
        400
      );

      // Missing entities -> 404
      assert.equal(
        (
          await fetch(`${baseUrl}/api/admin/moderators`, {
            method: "POST",
            headers: {
              ...authHeader(IDS.admin, "admin"),
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              userId: IDS.missingUser,
              courseId: IDS.courseCs101,
            }),
          })
        ).status,
        404
      );
      assert.equal(
        (
          await fetch(`${baseUrl}/api/admin/moderators`, {
            method: "POST",
            headers: {
              ...authHeader(IDS.admin, "admin"),
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              userId: IDS.studentCandidate,
              departmentId: IDS.missingDept,
            }),
          })
        ).status,
        404
      );
      assert.equal(
        (
          await fetch(`${baseUrl}/api/admin/moderators`, {
            method: "POST",
            headers: {
              ...authHeader(IDS.admin, "admin"),
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              userId: IDS.studentCandidate,
              courseId: IDS.missingCourse,
            }),
          })
        ).status,
        404
      );

      // Assign first scope -> promotes student to moderator
      const firstRes = await fetch(`${baseUrl}/api/admin/moderators`, {
        method: "POST",
        headers: {
          ...authHeader(IDS.admin, "admin"),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          userId: IDS.studentCandidate,
          courseId: IDS.courseCs201,
        }),
      });
      assert.equal(firstRes.status, 201);
      const firstJson = (await firstRes.json()) as {
        success: boolean;
        data: { id: string; user: { role: Role } };
      };
      assert.equal(firstJson.success, true);
      assert.equal(firstJson.data.user.role, "moderator");
      assert.equal(
        state.users.find((u) => u.id === IDS.studentCandidate)?.role,
        "moderator"
      );

      // Duplicate scope -> 409
      const dupRes = await fetch(`${baseUrl}/api/admin/moderators`, {
        method: "POST",
        headers: {
          ...authHeader(IDS.admin, "admin"),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          userId: IDS.studentCandidate,
          courseId: IDS.courseCs201,
        }),
      });
      assert.equal(dupRes.status, 409);

      // Assign second (department) scope
      const secondRes = await fetch(`${baseUrl}/api/admin/moderators`, {
        method: "POST",
        headers: {
          ...authHeader(IDS.admin, "admin"),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          userId: IDS.studentCandidate,
          departmentId: IDS.deptCs,
        }),
      });
      assert.equal(secondRes.status, 201);
      const secondJson = (await secondRes.json()) as {
        data: { id: string };
      };

      // GET list includes user, department, course
      const listRes = await fetch(`${baseUrl}/api/admin/moderators`, {
        headers: authHeader(IDS.admin, "admin"),
      });
      assert.equal(listRes.status, 200);
      const listJson = (await listRes.json()) as {
        data: Array<{ id: string; user: { email: string } }>;
      };
      assert.equal(listJson.data.length, 4);

      // Remove first scope -> still has one scope, stays moderator
      const delFirst = await fetch(
        `${baseUrl}/api/admin/moderators/${firstJson.data.id}`,
        {
          method: "DELETE",
          headers: authHeader(IDS.admin, "admin"),
        }
      );
      assert.equal(delFirst.status, 204);
      assert.equal(
        state.users.find((u) => u.id === IDS.studentCandidate)?.role,
        "moderator"
      );

      // Remove last scope -> demoted back to student
      const delSecond = await fetch(
        `${baseUrl}/api/admin/moderators/${secondJson.data.id}`,
        {
          method: "DELETE",
          headers: authHeader(IDS.admin, "admin"),
        }
      );
      assert.equal(delSecond.status, 204);
      assert.equal(
        state.users.find((u) => u.id === IDS.studentCandidate)?.role,
        "student"
      );

      // Delete missing scope -> 404
      assert.equal(
        (
          await fetch(`${baseUrl}/api/admin/moderators/${IDS.missingScope}`, {
            method: "DELETE",
            headers: authHeader(IDS.admin, "admin"),
          })
        ).status,
        404
      );

      // Admin assigned & removed scope must NEVER be downgraded
      const adminScopeRes = await fetch(`${baseUrl}/api/admin/moderators`, {
        method: "POST",
        headers: {
          ...authHeader(IDS.admin, "admin"),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          userId: IDS.admin,
          departmentId: IDS.deptCs,
        }),
      });
      assert.equal(adminScopeRes.status, 201);
      const adminScopeJson = (await adminScopeRes.json()) as {
        data: { id: string; user: { role: Role } };
      };
      assert.equal(adminScopeJson.data.user.role, "admin");
      assert.equal(state.users.find((u) => u.id === IDS.admin)?.role, "admin");

      const delAdminScope = await fetch(
        `${baseUrl}/api/admin/moderators/${adminScopeJson.data.id}`,
        {
          method: "DELETE",
          headers: authHeader(IDS.admin, "admin"),
        }
      );
      assert.equal(delAdminScope.status, 204);
      assert.equal(state.users.find((u) => u.id === IDS.admin)?.role, "admin");
    });
  });
});

describe("verification, takedown, restore, and reports API", () => {
  it("enforces scope on verify & takedown, instant admin takedown & restore, and verified-user reporting", async () => {
    const state = createFakeState();
    const app = createTestApp(state.prisma);

    await withServer(app, async (baseUrl) => {
      // Student cannot verify -> 403
      assert.equal(
        (
          await fetch(
            `${baseUrl}/api/resources/${IDS.resCs101Unverified}/verify`,
            {
              method: "POST",
              headers: authHeader(IDS.studentVerified, "student"),
            }
          )
        ).status,
        403
      );

      // Out-of-scope moderator cannot verify CSC201 -> 403
      assert.equal(
        (
          await fetch(
            `${baseUrl}/api/resources/${IDS.resCs201Unverified}/verify`,
            {
              method: "POST",
              headers: authHeader(IDS.modCsCourse, "moderator"),
            }
          )
        ).status,
        403
      );

      // Missing resource -> 404
      assert.equal(
        (
          await fetch(
            `${baseUrl}/api/resources/${IDS.missingResource}/verify`,
            {
              method: "POST",
              headers: authHeader(IDS.admin, "admin"),
            }
          )
        ).status,
        404
      );

      // In-scope course moderator verifies CSC101 resource
      const verifyCs = await fetch(
        `${baseUrl}/api/resources/${IDS.resCs101Unverified}/verify`,
        {
          method: "POST",
          headers: authHeader(IDS.modCsCourse, "moderator"),
        }
      );
      assert.equal(verifyCs.status, 200);
      const verifyCsJson = (await verifyCs.json()) as {
        data: {
          verificationStatus: VerificationStatus;
          verifiedById: string;
          verifiedAt: string;
        };
      };
      assert.equal(verifyCsJson.data.verificationStatus, "verified");
      assert.equal(verifyCsJson.data.verifiedById, IDS.modCsCourse);
      assert.ok(verifyCsJson.data.verifiedAt);
      assert.equal("publicId" in verifyCsJson.data, false);
      assert.equal("contentHash" in verifyCsJson.data, false);

      // In-scope department moderator verifies MTH101 resource
      const verifyMath = await fetch(
        `${baseUrl}/api/resources/${IDS.resMath101Unverified}/verify`,
        {
          method: "POST",
          headers: authHeader(IDS.modMathDept, "moderator"),
        }
      );
      assert.equal(verifyMath.status, 200);
      assert.equal(
        state.resources.find((r) => r.id === IDS.resMath101Unverified)
          ?.verificationStatus,
        "verified"
      );

      // Moderator cannot verify a taken-down resource -> 403
      assert.equal(
        (
          await fetch(
            `${baseUrl}/api/resources/${IDS.resCs101TakenDown}/verify`,
            {
              method: "POST",
              headers: authHeader(IDS.modCsCourse, "moderator"),
            }
          )
        ).status,
        403
      );

      // Takedown rejects missing reason -> 400
      assert.equal(
        (
          await fetch(
            `${baseUrl}/api/resources/${IDS.resCs101Unverified}/takedown`,
            {
              method: "POST",
              headers: {
                ...authHeader(IDS.modCsCourse, "moderator"),
                "Content-Type": "application/json",
              },
              body: JSON.stringify({ reason: "   " }),
            }
          )
        ).status,
        400
      );

      // Out-of-scope moderator cannot take down -> 403
      assert.equal(
        (
          await fetch(
            `${baseUrl}/api/resources/${IDS.resCs201Unverified}/takedown`,
            {
              method: "POST",
              headers: {
                ...authHeader(IDS.modCsCourse, "moderator"),
                "Content-Type": "application/json",
              },
              body: JSON.stringify({ reason: "Invalid scan" }),
            }
          )
        ).status,
        403
      );

      // Admin instant takedown on any course
      const takedownRes = await fetch(
        `${baseUrl}/api/resources/${IDS.resCs201Unverified}/takedown`,
        {
          method: "POST",
          headers: {
            ...authHeader(IDS.admin, "admin"),
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ reason: "Publisher takedown request" }),
        }
      );
      assert.equal(takedownRes.status, 200);
      const takedownJson = (await takedownRes.json()) as {
        data: {
          verificationStatus: VerificationStatus;
          takedownReason: string;
          takenDownById: string;
          takenDownAt: string;
        };
      };
      assert.equal(takedownJson.data.verificationStatus, "taken_down");
      assert.equal(
        takedownJson.data.takedownReason,
        "Publisher takedown request"
      );
      assert.equal(takedownJson.data.takenDownById, IDS.admin);
      assert.ok(takedownJson.data.takenDownAt);
      assert.equal("publicId" in takedownJson.data, false);
      assert.equal("contentHash" in takedownJson.data, false);

      // Taking down an already taken_down resource -> 409
      assert.equal(
        (
          await fetch(
            `${baseUrl}/api/resources/${IDS.resCs201Unverified}/takedown`,
            {
              method: "POST",
              headers: {
                ...authHeader(IDS.admin, "admin"),
                "Content-Type": "application/json",
              },
              body: JSON.stringify({ reason: "Duplicate takedown" }),
            }
          )
        ).status,
        409
      );

      // Moderator cannot restore -> 403
      assert.equal(
        (
          await fetch(
            `${baseUrl}/api/resources/${IDS.resCs201Unverified}/restore`,
            {
              method: "POST",
              headers: authHeader(IDS.modCsCourse, "moderator"),
            }
          )
        ).status,
        403
      );

      // Admin restores taken_down -> unverified and clears takedown fields
      const restoreRes = await fetch(
        `${baseUrl}/api/resources/${IDS.resCs201Unverified}/restore`,
        {
          method: "POST",
          headers: authHeader(IDS.admin, "admin"),
        }
      );
      assert.equal(restoreRes.status, 200);
      const restoreJson = (await restoreRes.json()) as {
        data: {
          verificationStatus: VerificationStatus;
          takedownReason: string | null;
          takenDownById: string | null;
          takenDownAt: string | null;
        };
      };
      assert.equal(restoreJson.data.verificationStatus, "unverified");
      assert.equal(restoreJson.data.takedownReason, null);
      assert.equal(restoreJson.data.takenDownById, null);
      assert.equal(restoreJson.data.takenDownAt, null);
      assert.equal("publicId" in restoreJson.data, false);
      assert.equal("contentHash" in restoreJson.data, false);

      // Restoring non-taken-down resource -> 409
      assert.equal(
        (
          await fetch(
            `${baseUrl}/api/resources/${IDS.resCs201Unverified}/restore`,
            {
              method: "POST",
              headers: authHeader(IDS.admin, "admin"),
            }
          )
        ).status,
        409
      );

      // Admin verify on taken_down clears takedown fields
      const adminVerifyTd = await fetch(
        `${baseUrl}/api/resources/${IDS.resCs101TakenDown}/verify`,
        {
          method: "POST",
          headers: authHeader(IDS.admin, "admin"),
        }
      );
      assert.equal(adminVerifyTd.status, 200);
      const adminVerifyTdJson = (await adminVerifyTd.json()) as {
        data: {
          verificationStatus: VerificationStatus;
          takedownReason: string | null;
          takenDownById: string | null;
        };
      };
      assert.equal(adminVerifyTdJson.data.verificationStatus, "verified");
      assert.equal(adminVerifyTdJson.data.takedownReason, null);
      assert.equal(adminVerifyTdJson.data.takenDownById, null);

      // Unverified student cannot submit report -> 403
      assert.equal(
        (
          await fetch(
            `${baseUrl}/api/resources/${IDS.resCs101Unverified}/reports`,
            {
              method: "POST",
              headers: {
                ...authHeader(IDS.studentUnverified, "student"),
                "Content-Type": "application/json",
              },
              body: JSON.stringify({ reason: "Spam" }),
            }
          )
        ).status,
        403
      );

      // Verified student submits report -> 201
      const reportRes = await fetch(
        `${baseUrl}/api/resources/${IDS.resCs101Unverified}/reports`,
        {
          method: "POST",
          headers: {
            ...authHeader(IDS.studentVerified, "student"),
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            reason: "Missing pages",
            details: "Pages 3 and 4 are blank",
          }),
        }
      );
      assert.equal(reportRes.status, 201);
      const reportJson = (await reportRes.json()) as {
        data: {
          status: ReportStatus;
          reporterId: string;
          reason: string;
          details: string;
        };
      };
      assert.equal(reportJson.data.status, "open");
      assert.equal(reportJson.data.reporterId, IDS.studentVerified);
      assert.equal(reportJson.data.reason, "Missing pages");
      assert.equal(reportJson.data.details, "Pages 3 and 4 are blank");

      // Report validation (>120 chars reason) -> 400
      assert.equal(
        (
          await fetch(
            `${baseUrl}/api/resources/${IDS.resCs101Unverified}/reports`,
            {
              method: "POST",
              headers: {
                ...authHeader(IDS.studentVerified, "student"),
                "Content-Type": "application/json",
              },
              body: JSON.stringify({ reason: "x".repeat(121) }),
            }
          )
        ).status,
        400
      );

      // Reporting taken_down resource -> 404
      state.resources.find((r) => r.id === IDS.resCs101TakenDown)!.verificationStatus =
        "taken_down";
      assert.equal(
        (
          await fetch(
            `${baseUrl}/api/resources/${IDS.resCs101TakenDown}/reports`,
            {
              method: "POST",
              headers: {
                ...authHeader(IDS.studentVerified, "student"),
                "Content-Type": "application/json",
              },
              body: JSON.stringify({ reason: "Already removed" }),
            }
          )
        ).status,
        404
      );
    });
  });

  it("scopes moderation queue and reports list/resolution by moderator scope", async () => {
    const state = createFakeState();
    const app = createTestApp(state.prisma);

    await withServer(app, async (baseUrl) => {
      // Unverified queue for course-scoped mod -> only CSC101
      const csQueueRes = await fetch(
        `${baseUrl}/api/moderation/queue?tab=unverified`,
        { headers: authHeader(IDS.modCsCourse, "moderator") }
      );
      assert.equal(csQueueRes.status, 200);
      const csQueue = (await csQueueRes.json()) as {
        data: { tab: string; items: Array<{ id: string }> };
      };
      assert.equal(csQueue.data.tab, "unverified");
      assert.deepEqual(
        csQueue.data.items.map((item) => item.id),
        [IDS.resCs101Unverified]
      );
      assert.equal("publicId" in csQueue.data.items[0], false);
      assert.equal("contentHash" in csQueue.data.items[0], false);

      // Unverified queue for dept-scoped mod -> only MTH101
      const mathQueueRes = await fetch(
        `${baseUrl}/api/moderation/queue?tab=unverified`,
        { headers: authHeader(IDS.modMathDept, "moderator") }
      );
      assert.equal(mathQueueRes.status, 200);
      const mathQueue = (await mathQueueRes.json()) as {
        data: { items: Array<{ id: string }> };
      };
      assert.deepEqual(
        mathQueue.data.items.map((item) => item.id),
        [IDS.resMath101Unverified]
      );

      // Unscoped moderator sees zero items
      const emptyQueueRes = await fetch(
        `${baseUrl}/api/moderation/queue?tab=unverified`,
        { headers: authHeader(IDS.modUnscoped, "moderator") }
      );
      assert.equal(emptyQueueRes.status, 200);
      const emptyQueue = (await emptyQueueRes.json()) as {
        data: { items: unknown[] };
      };
      assert.deepEqual(emptyQueue.data.items, []);

      // Moderator blocked from taken_down tab -> 403
      assert.equal(
        (
          await fetch(`${baseUrl}/api/moderation/queue?tab=taken_down`, {
            headers: authHeader(IDS.modCsCourse, "moderator"),
          })
        ).status,
        403
      );

      // Admin sees all taken_down resources
      const adminTdRes = await fetch(
        `${baseUrl}/api/moderation/queue?tab=taken_down`,
        { headers: authHeader(IDS.admin, "admin") }
      );
      assert.equal(adminTdRes.status, 200);
      const adminTd = (await adminTdRes.json()) as {
        data: { items: Array<{ id: string }> };
      };
      assert.deepEqual(
        adminTd.data.items.map((item) => item.id),
        [IDS.resCs101TakenDown]
      );
      assert.equal("publicId" in adminTd.data.items[0], false);
      assert.equal("contentHash" in adminTd.data.items[0], false);

      // Reports tab scoped for moderator
      const modReportsQueueRes = await fetch(
        `${baseUrl}/api/moderation/queue?tab=reports`,
        { headers: authHeader(IDS.modCsCourse, "moderator") }
      );
      assert.equal(modReportsQueueRes.status, 200);
      const modReportsQueue = (await modReportsQueueRes.json()) as {
        data: { items: Array<{ id: string }> };
      };
      assert.deepEqual(
        modReportsQueue.data.items.map((item) => item.id),
        [IDS.reportCs101Open]
      );

      // GET /api/reports?status=open scoped for moderator vs admin
      const modReportsRes = await fetch(`${baseUrl}/api/reports?status=open`, {
        headers: authHeader(IDS.modMathDept, "moderator"),
      });
      assert.equal(modReportsRes.status, 200);
      const modReports = (await modReportsRes.json()) as {
        data: Array<{ id: string }>;
      };
      assert.deepEqual(
        modReports.data.map((r) => r.id),
        [IDS.reportMath101Open]
      );

      const adminReportsRes = await fetch(`${baseUrl}/api/reports`, {
        headers: authHeader(IDS.admin, "admin"),
      });
      assert.equal(adminReportsRes.status, 200);
      const adminReports = (await adminReportsRes.json()) as {
        data: Array<{ id: string }>;
      };
      assert.equal(adminReports.data.length, 3);

      // Invalid status query -> 400
      assert.equal(
        (
          await fetch(`${baseUrl}/api/reports?status=bogus`, {
            headers: authHeader(IDS.admin, "admin"),
          })
        ).status,
        400
      );

      // Out-of-scope moderator cannot resolve MTH101 report -> 403
      assert.equal(
        (
          await fetch(`${baseUrl}/api/reports/${IDS.reportMath101Open}`, {
            method: "PATCH",
            headers: {
              ...authHeader(IDS.modCsCourse, "moderator"),
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ status: "resolved" }),
          })
        ).status,
        403
      );

      // In-scope dept moderator resolves MTH101 report
      const resolveRes = await fetch(
        `${baseUrl}/api/reports/${IDS.reportMath101Open}`,
        {
          method: "PATCH",
          headers: {
            ...authHeader(IDS.modMathDept, "moderator"),
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            status: "resolved",
            resolutionNote: "Replaced with clearer scan",
          }),
        }
      );
      assert.equal(resolveRes.status, 200);
      const resolveJson = (await resolveRes.json()) as {
        data: {
          status: ReportStatus;
          resolvedById: string;
          resolutionNote: string;
          resolvedAt: string;
        };
      };
      assert.equal(resolveJson.data.status, "resolved");
      assert.equal(resolveJson.data.resolvedById, IDS.modMathDept);
      assert.equal(
        resolveJson.data.resolutionNote,
        "Replaced with clearer scan"
      );
      assert.ok(resolveJson.data.resolvedAt);

      // Re-resolving already resolved report -> 409
      assert.equal(
        (
          await fetch(`${baseUrl}/api/reports/${IDS.reportMath101Open}`, {
            method: "PATCH",
            headers: {
              ...authHeader(IDS.modMathDept, "moderator"),
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ status: "dismissed" }),
          })
        ).status,
        409
      );

      // Missing report -> 404
      assert.equal(
        (
          await fetch(`${baseUrl}/api/reports/${IDS.missingReport}`, {
            method: "PATCH",
            headers: {
              ...authHeader(IDS.admin, "admin"),
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ status: "dismissed" }),
          })
        ).status,
        404
      );

      // Invalid status value -> 400
      assert.equal(
        (
          await fetch(`${baseUrl}/api/reports/${IDS.reportCs101Open}`, {
            method: "PATCH",
            headers: {
              ...authHeader(IDS.admin, "admin"),
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ status: "open" }),
          })
        ).status,
        400
      );
    });
  });
});
