import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import type {
  Prisma,
  PrismaClient,
  ResourceType,
  Role,
  VerificationStatus,
} from "../generated/prisma/client.ts";
import {
  createDisabledAiAdapter,
  type AiAdapter,
  type AiAnswerInput,
  type AiAnswerResult,
  type AiExtractedQuestion,
  type AiExtractQuestionsInput,
} from "../src/adapters/ai";
import errorHandler from "../src/middleware/errorHandler";
import notFound from "../src/middleware/notFound";
import {
  createCourseIntelligenceRouter,
  createModerationIntelligenceRouter,
} from "../src/routes/intelligence.routes";
import {
  extractTopicsForResource,
  getCourseInsights,
} from "../src/services/examInsights";
import {
  askCourse,
  QuotaExceededError,
  REFUSAL_MESSAGE,
} from "../src/services/ragAnswer";
import { retrieveCourseChunks } from "../src/services/retrieval";

const TEST_SECRET = "insights-rag-test-secret";

const IDS = {
  admin: "11111111-1111-4111-8111-111111111201",
  modCs: "11111111-1111-4111-8111-111111111202",
  modMath: "11111111-1111-4111-8111-111111111203",
  studentVerified: "11111111-1111-4111-8111-111111111204",
  studentUnverified: "11111111-1111-4111-8111-111111111205",

  deptCs: "22222222-2222-4222-8222-222222222201",
  deptMath: "22222222-2222-4222-8222-222222222202",

  courseCs: "33333333-3333-4333-8333-333333333201",
  courseMath: "33333333-3333-4333-8333-333333333202",
  missingCourse: "33333333-3333-4333-8333-333333333299",

  resCsExam2024: "44444444-4444-4444-8444-444444444201",
  resCsExam2025: "44444444-4444-4444-8444-444444444202",
  resCsNotes: "44444444-4444-4444-8444-444444444203",
  resCsTakenDown: "44444444-4444-4444-8444-444444444204",
  resMathNotes: "44444444-4444-4444-8444-444444444205",

  pageCs1: "55555555-5555-4555-8555-555555555201",
  pageCs2: "55555555-5555-4555-8555-555555555202",
  pageCsTakenDown: "55555555-5555-4555-8555-555555555203",
  pageMath1: "55555555-5555-4555-8555-555555555204",

  topicTrees: "66666666-6666-4666-8666-666666666201",
  topicGraphs: "66666666-6666-4666-8666-666666666202",
  topicCalculus: "66666666-6666-4666-8666-666666666203",

  qCs1: "77777777-7777-4777-8777-777777777201",
  qCs2: "77777777-7777-4777-8777-777777777202",
  qCsTakenDown: "77777777-7777-4777-8777-777777777203",
  qMath1: "77777777-7777-4777-8777-777777777204",
} as const;

interface UserRow {
  id: string;
  role: Role;
  emailVerifiedAt: Date | null;
  isAlumnus: boolean;
}

interface CourseRow {
  id: string;
  code: string;
  title: string;
  aiContentVersion: number;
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
  courseId: string;
  title: string;
  resourceType: ResourceType;
  academicYear: string | null;
  verificationStatus: VerificationStatus;
}

interface PageRow {
  id: string;
  resourceId: string;
  pageNo: number;
  text: string;
  extractionMethod: string;
  ocrConfidence: number | null;
  needsReview: boolean;
  reviewNote: string | null;
  reviewedById: string | null;
  reviewedAt: Date | null;
  updatedAt: Date;
}

interface ChunkRow {
  id: string;
  resourceId: string;
  courseId: string;
  pageNo: number;
  chunkIndex: number;
  text: string;
  embeddingFloats: number[];
}

interface TopicRow {
  id: string;
  courseId: string;
  name: string;
  slug: string;
  approved: boolean;
}

interface QuestionRow {
  id: string;
  courseId: string;
  resourceId: string;
  topicId: string | null;
  pageNo: number;
  questionNumber: string | null;
  text: string;
  contentHash: string;
  academicYear: string | null;
  approved: boolean;
  reviewedById: string | null;
  reviewedAt: Date | null;
}

interface AiUsageRow {
  userId: string;
  day: string;
  feature: string;
  count: number;
}

interface AiCacheRow {
  cacheKey: string;
  feature: string;
  courseId: string | null;
  contentVersion: string;
  response: Prisma.JsonValue;
  expiresAt: Date | null;
}

interface MockState {
  users: UserRow[];
  courses: CourseRow[];
  courseDepartments: CourseDeptRow[];
  scopes: ScopeRow[];
  resources: ResourceRow[];
  pages: PageRow[];
  chunks: ChunkRow[];
  topics: TopicRow[];
  questions: QuestionRow[];
  aiUsage: AiUsageRow[];
  aiCache: AiCacheRow[];
  jobs: Array<{
    id: string;
    type: string;
    resourceId: string | null;
    courseId: string | null;
    idempotencyKey: string | null;
  }>;
  rawQueries: string[];
  queryRawCalls: string[];
  takeCaps: Record<string, number | undefined>;
}

let idCounter = 1;
function nextUuid(prefix = "99999999-9999-4999-8999"): string {
  return `${prefix}-${String(idCounter++).padStart(12, "0")}`;
}

function createBaseState(): MockState {
  const now = new Date("2026-01-01T00:00:00.000Z");
  return {
    users: [
      { id: IDS.admin, role: "admin", emailVerifiedAt: now, isAlumnus: false },
      { id: IDS.modCs, role: "moderator", emailVerifiedAt: now, isAlumnus: false },
      { id: IDS.modMath, role: "moderator", emailVerifiedAt: now, isAlumnus: false },
      { id: IDS.studentVerified, role: "student", emailVerifiedAt: now, isAlumnus: false },
      { id: IDS.studentUnverified, role: "student", emailVerifiedAt: null, isAlumnus: false },
    ],
    courses: [
      { id: IDS.courseCs, code: "CS101", title: "Data Structures", aiContentVersion: 1 },
      { id: IDS.courseMath, code: "MATH101", title: "Calculus I", aiContentVersion: 1 },
    ],
    courseDepartments: [
      { courseId: IDS.courseCs, departmentId: IDS.deptCs },
      { courseId: IDS.courseMath, departmentId: IDS.deptMath },
    ],
    scopes: [
      {
        id: nextUuid(),
        userId: IDS.modCs,
        courseId: IDS.courseCs,
        departmentId: null,
        createdAt: now,
      },
      {
        id: nextUuid(),
        userId: IDS.modMath,
        courseId: null,
        departmentId: IDS.deptMath,
        createdAt: now,
      },
    ],
    resources: [
      {
        id: IDS.resCsExam2024,
        courseId: IDS.courseCs,
        title: "CS101 Final Exam 2024",
        resourceType: "past_exam",
        academicYear: "2023/24",
        verificationStatus: "verified",
      },
      {
        id: IDS.resCsExam2025,
        courseId: IDS.courseCs,
        title: "CS101 Final Exam 2025",
        resourceType: "past_exam",
        academicYear: "2024/25",
        verificationStatus: "unverified",
      },
      {
        id: IDS.resCsNotes,
        courseId: IDS.courseCs,
        title: "CS101 AVL Trees Lecture Notes",
        resourceType: "notes",
        academicYear: "2024/25",
        verificationStatus: "verified",
      },
      {
        id: IDS.resCsTakenDown,
        courseId: IDS.courseCs,
        title: "CS101 Leaked Exam",
        resourceType: "past_exam",
        academicYear: "2024/25",
        verificationStatus: "taken_down",
      },
      {
        id: IDS.resMathNotes,
        courseId: IDS.courseMath,
        title: "MATH101 Integrals Notes",
        resourceType: "notes",
        academicYear: "2024/25",
        verificationStatus: "verified",
      },
    ],
    pages: [
      {
        id: IDS.pageCs1,
        resourceId: IDS.resCsExam2024,
        pageNo: 1,
        text: "Q1. Explain AVL tree rotations and balance factor.",
        extractionMethod: "ocr",
        ocrConfidence: 0.45,
        needsReview: true,
        reviewNote: null,
        reviewedById: null,
        reviewedAt: null,
        updatedAt: now,
      },
      {
        id: IDS.pageCs2,
        resourceId: IDS.resCsExam2025,
        pageNo: 1,
        text: "Q1. Compare BFS and DFS graph traversal complexity.",
        extractionMethod: "text",
        ocrConfidence: null,
        needsReview: false,
        reviewNote: null,
        reviewedById: null,
        reviewedAt: null,
        updatedAt: now,
      },
      {
        id: IDS.pageCsTakenDown,
        resourceId: IDS.resCsTakenDown,
        pageNo: 1,
        text: "Secret taken down page about AVL trees.",
        extractionMethod: "ocr",
        ocrConfidence: 0.3,
        needsReview: true,
        reviewNote: null,
        reviewedById: null,
        reviewedAt: null,
        updatedAt: now,
      },
      {
        id: IDS.pageMath1,
        resourceId: IDS.resMathNotes,
        pageNo: 1,
        text: "Evaluate the definite integral of sin(x).",
        extractionMethod: "ocr",
        ocrConfidence: 0.5,
        needsReview: true,
        reviewNote: null,
        reviewedById: null,
        reviewedAt: null,
        updatedAt: now,
      },
    ],
    chunks: [
      {
        id: nextUuid(),
        resourceId: IDS.resCsExam2024,
        courseId: IDS.courseCs,
        pageNo: 1,
        chunkIndex: 0,
        text: "AVL trees maintain balance factor in {-1, 0, 1} using single and double rotations.",
        embeddingFloats: [1, 0, 0],
      },
      {
        id: nextUuid(),
        resourceId: IDS.resCsNotes,
        courseId: IDS.courseCs,
        pageNo: 2,
        chunkIndex: 0,
        text: "Binary search tree lookup takes O(log n) when balanced with AVL rotations.",
        embeddingFloats: [0.9, 0.2, 0],
      },
      {
        id: nextUuid(),
        resourceId: IDS.resCsTakenDown,
        courseId: IDS.courseCs,
        pageNo: 1,
        chunkIndex: 0,
        text: "Taken down AVL tree rotation secret answer key.",
        embeddingFloats: [1, 0, 0],
      },
      {
        id: nextUuid(),
        resourceId: IDS.resMathNotes,
        courseId: IDS.courseMath,
        pageNo: 1,
        chunkIndex: 0,
        text: "AVL trees are mentioned here accidentally in MATH101 integration notes.",
        embeddingFloats: [1, 0, 0],
      },
    ],
    topics: [
      { id: IDS.topicTrees, courseId: IDS.courseCs, name: "AVL Trees", slug: "avl-trees", approved: true },
      { id: IDS.topicGraphs, courseId: IDS.courseCs, name: "Graph Traversal", slug: "graph-traversal", approved: false },
      { id: IDS.topicCalculus, courseId: IDS.courseMath, name: "Integrals", slug: "integrals", approved: false },
    ],
    questions: [
      {
        id: IDS.qCs1,
        courseId: IDS.courseCs,
        resourceId: IDS.resCsExam2024,
        topicId: IDS.topicTrees,
        pageNo: 1,
        questionNumber: "1",
        text: "Explain AVL tree rotations.",
        contentHash: createHash("sha256").update("explain avl tree rotations").digest("hex"),
        academicYear: "2023/24",
        approved: true,
        reviewedById: null,
        reviewedAt: null,
      },
      {
        id: IDS.qCs2,
        courseId: IDS.courseCs,
        resourceId: IDS.resCsExam2025,
        topicId: IDS.topicTrees,
        pageNo: 1,
        questionNumber: "2",
        text: "Insert keys into an AVL tree.",
        contentHash: createHash("sha256").update("insert keys into an avl tree").digest("hex"),
        academicYear: "2024/25",
        approved: false,
        reviewedById: null,
        reviewedAt: null,
      },
      {
        id: IDS.qCsTakenDown,
        courseId: IDS.courseCs,
        resourceId: IDS.resCsTakenDown,
        topicId: IDS.topicTrees,
        pageNo: 1,
        questionNumber: "3",
        text: "Taken down leaked AVL tree question.",
        contentHash: createHash("sha256").update("taken down leaked avl tree question").digest("hex"),
        academicYear: "2024/25",
        approved: true,
        reviewedById: null,
        reviewedAt: null,
      },
      {
        id: IDS.qMath1,
        courseId: IDS.courseMath,
        resourceId: IDS.resMathNotes,
        topicId: IDS.topicCalculus,
        pageNo: 1,
        questionNumber: "1",
        text: "Compute the integral of x^2.",
        contentHash: createHash("sha256").update("compute the integral of x^2").digest("hex"),
        academicYear: "2024/25",
        approved: false,
        reviewedById: null,
        reviewedAt: null,
      },
    ],
    aiUsage: [],
    aiCache: [],
    jobs: [],
    rawQueries: [],
    queryRawCalls: [],
    takeCaps: {},
  };
}

function matchesCourseFilter(
  state: MockState,
  courseId: string,
  filter: Record<string, unknown> | undefined
): boolean {
  if (!filter) return true;
  if (typeof filter.id === "string") return courseId === filter.id;
  if (filter.id && typeof filter.id === "object" && "in" in filter.id) {
    const ids = (filter.id as { in: string[] }).in;
    return ids.includes(courseId);
  }
  if (filter.departments && typeof filter.departments === "object") {
    const some = (filter.departments as { some?: { departmentId?: { in?: string[] } } }).some;
    const deptIds = some?.departmentId?.in ?? [];
    return state.courseDepartments.some(
      (cd) => cd.courseId === courseId && deptIds.includes(cd.departmentId)
    );
  }
  if (Array.isArray(filter.OR)) {
    return filter.OR.some((branch) =>
      matchesCourseFilter(state, courseId, branch as Record<string, unknown>)
    );
  }
  return true;
}

function matchesResourceFilter(
  state: MockState,
  resource: ResourceRow,
  filter: Record<string, unknown> | undefined
): boolean {
  if (!filter) return true;
  if (filter.verificationStatus) {
    const vs = filter.verificationStatus;
    if (typeof vs === "string" && resource.verificationStatus !== vs) return false;
    if (typeof vs === "object" && vs !== null && "not" in vs) {
      if (resource.verificationStatus === (vs as { not: string }).not) return false;
    }
  }
  if (filter.id && typeof filter.id === "object" && "in" in filter.id) {
    if (!(filter.id as { in: string[] }).in.includes(resource.id)) return false;
  }
  if (filter.courseId && typeof filter.courseId === "object" && "in" in filter.courseId) {
    if (!(filter.courseId as { in: string[] }).in.includes(resource.courseId)) return false;
  }
  if (filter.course && typeof filter.course === "object") {
    if (!matchesCourseFilter(state, resource.courseId, filter.course as Record<string, unknown>)) {
      return false;
    }
  }
  if (Array.isArray(filter.AND)) {
    for (const clause of filter.AND) {
      if (!matchesResourceFilter(state, resource, clause as Record<string, unknown>)) return false;
    }
  }
  if (Array.isArray(filter.OR)) {
    if (!filter.OR.some((clause) => matchesResourceFilter(state, resource, clause as Record<string, unknown>))) {
      return false;
    }
  }
  return true;
}

function createMockPrisma(state: MockState): PrismaClient {
  const prisma = {
    $queryRawUnsafe: async (sql: string, ..._params: unknown[]) => {
      state.rawQueries.push(sql);
      throw new Error("$queryRawUnsafe must not be used");
    },
    $queryRaw: async (strings: TemplateStringsArray | string) => {
      const sql = Array.isArray(strings) ? strings.join("?") : String(strings);
      state.rawQueries.push(sql);
      state.queryRawCalls.push(sql);
      throw new Error("raw sql not available in mock");
    },
    $transaction: async <T>(fn: (tx: PrismaClient) => Promise<T>) =>
      fn(prisma as unknown as PrismaClient),
    job: {
      findUnique: async ({ where }: { where: { id?: string; idempotencyKey?: string } }) =>
        state.jobs.find(
          (j) =>
            (where.id !== undefined && j.id === where.id) ||
            (where.idempotencyKey !== undefined &&
              j.idempotencyKey === where.idempotencyKey)
        ) ?? null,
      create: async ({
        data,
      }: {
        data: {
          type: string;
          resourceId?: string | null;
          courseId?: string | null;
          idempotencyKey?: string | null;
        };
      }) => {
        const created = {
          id: nextUuid(),
          type: data.type,
          resourceId: data.resourceId ?? null,
          courseId: data.courseId ?? null,
          idempotencyKey: data.idempotencyKey ?? null,
        };
        state.jobs.push(created);
        return created;
      },
    },
    user: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        state.users.find((u) => u.id === where.id) ?? null,
    },
    course: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        state.courses.find((c) => c.id === where.id) ?? null,
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: { aiContentVersion?: { increment: number } };
      }) => {
        const course = state.courses.find((c) => c.id === where.id);
        if (!course) throw new Error("Course not found");
        if (data.aiContentVersion?.increment) {
          course.aiContentVersion += data.aiContentVersion.increment;
        }
        return course;
      },
    },
    courseDepartment: {
      findFirst: async ({
        where,
      }: {
        where: { courseId: string; departmentId: { in: string[] } };
      }) =>
        state.courseDepartments.find(
          (cd) =>
            cd.courseId === where.courseId &&
            where.departmentId.in.includes(cd.departmentId)
        ) ?? null,
    },
    moderatorScope: {
      findMany: async ({ where }: { where: { userId: string } }) =>
        state.scopes
          .filter((s) => s.userId === where.userId)
          .map((s) => ({
            ...s,
            department: null,
            course: null,
          })),
    },
    resource: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        const r = state.resources.find((row) => row.id === where.id);
        if (!r) return null;
        const course = state.courses.find((c) => c.id === r.courseId)!;
        return { ...r, course: { code: course.code, title: course.title } };
      },
    },
    resourcePage: {
      findMany: async (args: { where?: Record<string, unknown>; take?: number }) => {
        state.takeCaps.ocrPages = args.take;
        const where = args.where ?? {};
        return state.pages
          .filter((p) => {
            if (typeof where.resourceId === "string" && p.resourceId !== where.resourceId) {
              return false;
            }
            if (typeof where.needsReview === "boolean" && p.needsReview !== where.needsReview) {
              return false;
            }
            if (where.resource) {
              const r = state.resources.find((row) => row.id === p.resourceId);
              if (!r || !matchesResourceFilter(state, r, where.resource as Record<string, unknown>)) {
                return false;
              }
            }
            return true;
          })
          .sort((a, b) => a.pageNo - b.pageNo)
          .map((p) => {
            const r = state.resources.find((row) => row.id === p.resourceId)!;
            const c = state.courses.find((row) => row.id === r.courseId)!;
            return {
              ...p,
              resource: {
                id: r.id,
                title: r.title,
                courseId: r.courseId,
                verificationStatus: r.verificationStatus,
                course: { id: c.id, code: c.code, title: c.title },
              },
            };
          });
      },
      findUnique: async ({ where }: { where: { id: string } }) => {
        const p = state.pages.find((row) => row.id === where.id);
        if (!p) return null;
        const r = state.resources.find((row) => row.id === p.resourceId)!;
        return {
          ...p,
          resource: {
            id: r.id,
            courseId: r.courseId,
            verificationStatus: r.verificationStatus,
          },
        };
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<PageRow>;
      }) => {
        const p = state.pages.find((row) => row.id === where.id);
        if (!p) throw new Error("Page not found");
        Object.assign(p, data, { updatedAt: new Date() });
        const r = state.resources.find((row) => row.id === p.resourceId)!;
        const c = state.courses.find((row) => row.id === r.courseId)!;
        return {
          ...p,
          resource: {
            id: r.id,
            title: r.title,
            courseId: r.courseId,
            verificationStatus: r.verificationStatus,
            course: { id: c.id, code: c.code, title: c.title },
          },
        };
      },
    },
    chunk: {
      findMany: async (args: { where?: Record<string, unknown> }) => {
        const where = args.where ?? {};
        return state.chunks
          .filter((ch) => {
            if (typeof where.courseId === "string" && ch.courseId !== where.courseId) return false;
            if (typeof where.resourceId === "string" && ch.resourceId !== where.resourceId) return false;
            if (typeof where.pageNo === "number" && ch.pageNo !== where.pageNo) return false;
            if (where.resource) {
              const r = state.resources.find((row) => row.id === ch.resourceId);
              if (!r || !matchesResourceFilter(state, r, where.resource as Record<string, unknown>)) {
                return false;
              }
            }
            return true;
          })
          .map((ch) => {
            const r = state.resources.find((row) => row.id === ch.resourceId)!;
            return {
              ...ch,
              resource: {
                title: r.title,
                verificationStatus: r.verificationStatus,
              },
            };
          });
      },
      deleteMany: async ({
        where,
      }: {
        where: { resourceId?: string; pageNo?: number };
      }) => {
        const before = state.chunks.length;
        state.chunks = state.chunks.filter(
          (ch) =>
            !(
              (where.resourceId === undefined || ch.resourceId === where.resourceId) &&
              (where.pageNo === undefined || ch.pageNo === where.pageNo)
            )
        );
        return { count: before - state.chunks.length };
      },
      createMany: async ({
        data,
      }: {
        data: Array<{
          resourceId: string;
          courseId: string;
          pageNo: number;
          chunkIndex: number;
          text: string;
          embeddingFloats?: number[];
        }>;
      }) => {
        for (const item of data) {
          state.chunks.push({
            id: nextUuid(),
            resourceId: item.resourceId,
            courseId: item.courseId,
            pageNo: item.pageNo,
            chunkIndex: item.chunkIndex,
            text: item.text,
            embeddingFloats: item.embeddingFloats ?? [],
          });
        }
        return { count: data.length };
      },
    },
    topic: {
      findMany: async (args: { where?: Record<string, unknown>; take?: number }) => {
        state.takeCaps.topics = args.take;
        const where = args.where ?? {};
        return state.topics
          .filter((t) => {
            if (typeof where.courseId === "string" && t.courseId !== where.courseId) return false;
            if (where.course && !matchesCourseFilter(state, t.courseId, where.course as Record<string, unknown>)) {
              return false;
            }
            return true;
          })
          .map((t) => {
            const c = state.courses.find((row) => row.id === t.courseId)!;
            const qs = state.questions
              .filter((q) => {
                if (q.topicId !== t.id) return false;
                const r = state.resources.find((row) => row.id === q.resourceId);
                return r && r.verificationStatus !== "taken_down";
              })
              .map((q) => {
                const r = state.resources.find((row) => row.id === q.resourceId)!;
                return {
                  ...q,
                  resource: {
                    id: r.id,
                    title: r.title,
                    verificationStatus: r.verificationStatus,
                  },
                };
              });
            return {
              ...t,
              course: { id: c.id, code: c.code, title: c.title },
              questions: qs,
            };
          });
      },
      findUnique: async ({ where }: { where: { id: string } }) =>
        state.topics.find((t) => t.id === where.id) ?? null,
      upsert: async ({
        where,
        create,
      }: {
        where: { courseId_slug: { courseId: string; slug: string } };
        create: { courseId: string; name: string; slug: string; approved: boolean };
      }) => {
        const existing = state.topics.find(
          (t) =>
            t.courseId === where.courseId_slug.courseId &&
            t.slug === where.courseId_slug.slug
        );
        if (existing) return existing;
        const created: TopicRow = { id: nextUuid(), ...create };
        state.topics.push(created);
        return created;
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<TopicRow>;
      }) => {
        const t = state.topics.find((row) => row.id === where.id);
        if (!t) throw new Error("Topic not found");
        if (
          data.slug !== undefined &&
          state.topics.some(
            (other) =>
              other.id !== t.id &&
              other.courseId === t.courseId &&
              other.slug === data.slug
          )
        ) {
          const err = new Error("Unique constraint failed") as Error & {
            code: string;
          };
          err.code = "P2002";
          throw err;
        }
        Object.assign(t, data);
        return t;
      },
    },
    question: {
      findUnique: async ({
        where,
      }: {
        where:
          | { id: string }
          | {
              resourceId_pageNo_contentHash: {
                resourceId: string;
                pageNo: number;
                contentHash: string;
              };
            };
      }) => {
        if ("id" in where) {
          const q = state.questions.find((row) => row.id === where.id);
          if (!q) return null;
          const r = state.resources.find((row) => row.id === q.resourceId);
          return {
            ...q,
            resource: r ? { verificationStatus: r.verificationStatus } : undefined,
          };
        }
        const key = where.resourceId_pageNo_contentHash;
        return (
          state.questions.find(
            (q) =>
              q.resourceId === key.resourceId &&
              q.pageNo === key.pageNo &&
              q.contentHash === key.contentHash
          ) ?? null
        );
      },
      create: async ({
        data,
      }: {
        data: Omit<QuestionRow, "id" | "reviewedById" | "reviewedAt">;
      }) => {
        const dup = state.questions.find(
          (q) =>
            q.resourceId === data.resourceId &&
            q.pageNo === data.pageNo &&
            q.contentHash === data.contentHash
        );
        if (dup) {
          const err = new Error("Duplicate") as Error & { code: string };
          err.code = "P2002";
          throw err;
        }
        const created: QuestionRow = {
          id: nextUuid(),
          ...data,
          reviewedById: null,
          reviewedAt: null,
        };
        state.questions.push(created);
        return created;
      },
      findMany: async (args: { where?: Record<string, unknown> }) => {
        const where = args.where ?? {};
        return state.questions
          .filter((q) => {
            if (typeof where.courseId === "string" && q.courseId !== where.courseId) return false;
            if (where.resource) {
              const r = state.resources.find((row) => row.id === q.resourceId);
              if (!r || !matchesResourceFilter(state, r, where.resource as Record<string, unknown>)) {
                return false;
              }
            }
            return true;
          })
          .map((q) => {
            const topic = q.topicId
              ? state.topics.find((t) => t.id === q.topicId) ?? null
              : null;
            const resource = state.resources.find((r) => r.id === q.resourceId)!;
            return {
              ...q,
              topic: topic
                ? { id: topic.id, name: topic.name, slug: topic.slug, approved: topic.approved }
                : null,
              resource: {
                id: resource.id,
                title: resource.title,
                academicYear: resource.academicYear,
                verificationStatus: resource.verificationStatus,
              },
            };
          });
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<QuestionRow>;
      }) => {
        const q = state.questions.find((row) => row.id === where.id);
        if (!q) throw new Error("Question not found");
        Object.assign(q, data);
        return q;
      },
    },
    aiUsage: {
      upsert: async ({
        where,
        create,
      }: {
        where: { userId_day_feature: { userId: string; day: string; feature: string } };
        create: AiUsageRow;
      }) => {
        const key = where.userId_day_feature;
        const found = state.aiUsage.find(
          (u) => u.userId === key.userId && u.day === key.day && u.feature === key.feature
        );
        if (found) return found;
        state.aiUsage.push({ ...create });
        return create;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: {
          userId: string;
          day: string;
          feature: string;
          count?: { lt?: number; gt?: number; gte?: number };
        };
        data: { count: { increment?: number; decrement?: number } };
      }) => {
        const found = state.aiUsage.find((u) => {
          if (
            u.userId !== where.userId ||
            u.day !== where.day ||
            u.feature !== where.feature
          ) {
            return false;
          }
          if (where.count?.lt !== undefined && !(u.count < where.count.lt)) {
            return false;
          }
          if (where.count?.gt !== undefined && !(u.count > where.count.gt)) {
            return false;
          }
          if (where.count?.gte !== undefined && !(u.count >= where.count.gte)) {
            return false;
          }
          return true;
        });
        if (!found) return { count: 0 };
        if (data.count.increment !== undefined) {
          found.count += data.count.increment;
        }
        if (data.count.decrement !== undefined) {
          found.count = Math.max(0, found.count - data.count.decrement);
        }
        return { count: 1 };
      },
      findUnique: async ({
        where,
      }: {
        where: { userId_day_feature: { userId: string; day: string; feature: string } };
      }) => {
        const key = where.userId_day_feature;
        return (
          state.aiUsage.find(
            (u) => u.userId === key.userId && u.day === key.day && u.feature === key.feature
          ) ?? null
        );
      },
    },
    aiCache: {
      findUnique: async ({ where }: { where: { cacheKey: string } }) =>
        state.aiCache.find((c) => c.cacheKey === where.cacheKey) ?? null,
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { cacheKey: string };
        create: AiCacheRow;
        update: Omit<AiCacheRow, "cacheKey">;
      }) => {
        const found = state.aiCache.find((c) => c.cacheKey === where.cacheKey);
        if (found) {
          Object.assign(found, update);
          return found;
        }
        state.aiCache.push({ ...create });
        return create;
      },
    },
  };

  return prisma as unknown as PrismaClient;
}

function createFakeAi(overrides: {
  extractExamQuestions?: (input: AiExtractQuestionsInput) => Promise<AiExtractedQuestion[]>;
  embedTexts?: (texts: string[]) => Promise<number[][]>;
  answerWithCitations?: (input: AiAnswerInput) => Promise<AiAnswerResult>;
} = {}): AiAdapter {
  return {
    name: "fake-ai",
    isAvailable: () => true,
    extractTextFromImage: async () => ({ text: "", confidence: 1 }),
    embedTexts: overrides.embedTexts ?? (async (texts) => texts.map(() => [1, 0, 0])),
    suggestResourceMetadata: async () => ({ tags: [] }),
    extractExamQuestions: overrides.extractExamQuestions ?? (async () => []),
    answerWithCitations:
      overrides.answerWithCitations ??
      (async () => ({ answer: "Mock answer", citedIndices: [1], refused: false })),
  };
}

function signToken(id: string, role: Role): string {
  return jwt.sign({ id, role }, TEST_SECRET, { algorithm: "HS256" });
}

async function withServer<T>(
  state: MockState,
  ai: AiAdapter,
  fn: (baseUrl: string) => Promise<T>,
  dailyLimit?: number
): Promise<T> {
  const prisma = createMockPrisma(state);
  const app = express();
  app.use(express.json());
  app.use(
    "/api/courses",
    createCourseIntelligenceRouter({
      prisma,
      ai,
      jwtSecret: TEST_SECRET,
      dailyLimit,
      detectPgvector: async () => false,
    })
  );
  app.use(
    "/api/moderation",
    createModerationIntelligenceRouter({
      prisma,
      jwtSecret: TEST_SECRET,
    })
  );
  app.use(notFound);
  app.use(errorHandler);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;

  try {
    return await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
}

describe("extractTopicsForResource", () => {
  it("extracts topics idempotently without duplicating on retry and bumps aiContentVersion once", async () => {
    const state = createBaseState();
    const prisma = createMockPrisma(state);
    const ai = createFakeAi({
      extractExamQuestions: async () => [
        {
          questionNumber: "1",
          text: "Explain AVL tree rotations and balance factor.",
          topicName: "AVL Trees",
        },
        {
          questionNumber: "2",
          text: "Describe Dijkstra shortest path algorithm.",
          topicName: "Shortest Paths",
        },
      ],
    });

    const first = await extractTopicsForResource({ prisma, ai }, IDS.resCsExam2024);
    assert.equal(first.status, "completed");
    assert.equal(first.extractedCount, 2);
    const versionAfterFirst = state.courses.find((c) => c.id === IDS.courseCs)!.aiContentVersion;
    assert.equal(versionAfterFirst, 2);
    const questionCountAfterFirst = state.questions.length;

    const second = await extractTopicsForResource({ prisma, ai }, IDS.resCsExam2024);
    assert.equal(second.status, "completed");
    assert.equal(second.extractedCount, 0);
    assert.equal(state.questions.length, questionCountAfterFirst);
    assert.equal(
      state.courses.find((c) => c.id === IDS.courseCs)!.aiContentVersion,
      versionAfterFirst
    );
  });

  it("skips taken_down and non-past_exam resources", async () => {
    const state = createBaseState();
    const prisma = createMockPrisma(state);
    let called = false;
    const ai = createFakeAi({
      extractExamQuestions: async () => {
        called = true;
        return [];
      },
    });

    const td = await extractTopicsForResource({ prisma, ai }, IDS.resCsTakenDown);
    assert.deepEqual(td, { status: "skipped", extractedCount: 0 });

    const notes = await extractTopicsForResource({ prisma, ai }, IDS.resCsNotes);
    assert.deepEqual(notes, { status: "skipped", extractedCount: 0 });

    assert.equal(called, false);
  });
});

describe("getCourseInsights", () => {
  it("aggregates counts by year, excludes taken_down, reuses cache, and invalidates on aiContentVersion bump", async () => {
    const state = createBaseState();
    const prisma = createMockPrisma(state);

    const first = await getCourseInsights(prisma, IDS.courseCs);
    assert.ok(first);
    assert.equal(first.cached, false);
    assert.equal(first.totalQuestions, 2);
    assert.deepEqual(first.years, ["2024/25", "2023/24"]);
    assert.equal(first.topics.length, 1);
    assert.equal(first.topics[0].name, "AVL Trees");
    assert.equal(first.topics[0].questionCount, 2);
    assert.deepEqual(first.topics[0].byYear, { "2023/24": 1, "2024/25": 1 });
    assert.ok(
      first.topics[0].sources.every((s) => s.resourceId !== IDS.resCsTakenDown)
    );
    assert.equal(first.topics[0].sources[0].verificationStatus, "verified");
    assert.equal(first.topics[0].sources[1].verificationStatus, "unverified");

    // Resource academicYear edit overrides stale Question.academicYear after version bump
    state.resources.find((r) => r.id === IDS.resCsExam2025)!.academicYear = "2025/26";
    state.courses.find((c) => c.id === IDS.courseCs)!.aiContentVersion += 1;
    const updatedYearInsights = await getCourseInsights(prisma, IDS.courseCs);
    assert.ok(updatedYearInsights);
    assert.deepEqual(updatedYearInsights.years, ["2025/26", "2023/24"]);
    assert.deepEqual(updatedYearInsights.topics[0].byYear, {
      "2023/24": 1,
      "2025/26": 1,
    });
    assert.equal(updatedYearInsights.topics[0].sources[1].academicYear, "2025/26");
    // Reset for the cache check below
    state.resources.find((r) => r.id === IDS.resCsExam2025)!.academicYear = "2024/25";
    state.courses.find((c) => c.id === IDS.courseCs)!.aiContentVersion += 1;
    await getCourseInsights(prisma, IDS.courseCs);

    // Second call uses cache
    const second = await getCourseInsights(prisma, IDS.courseCs);
    assert.ok(second);
    assert.equal(second.cached, true);
    assert.equal(second.totalQuestions, 2);

    // Bump version -> invalidates cache
    state.courses.find((c) => c.id === IDS.courseCs)!.aiContentVersion += 1;
    state.questions.push({
      id: nextUuid(),
      courseId: IDS.courseCs,
      resourceId: IDS.resCsExam2025,
      topicId: IDS.topicGraphs,
      pageNo: 1,
      questionNumber: "4",
      text: "Compare BFS and DFS.",
      contentHash: "hash-bfs-dfs",
      academicYear: "2024/25",
      approved: false,
      reviewedById: null,
      reviewedAt: null,
    });

    const third = await getCourseInsights(prisma, IDS.courseCs);
    assert.ok(third);
    assert.equal(third.cached, false);
    assert.equal(third.totalQuestions, 3);
    assert.equal(third.topics.length, 2);
  });

  it("returns null for unknown course", async () => {
    const state = createBaseState();
    const prisma = createMockPrisma(state);
    assert.equal(await getCourseInsights(prisma, IDS.missingCourse), null);
  });
});

describe("retrieveCourseChunks", () => {
  it("falls back when pgvector is unavailable, excludes taken_down, and isolates courseId", async () => {
    const state = createBaseState();
    const prisma = createMockPrisma(state);
    const ai = createFakeAi({
      embedTexts: async () => [[1, 0, 0]],
    });

    const result = await retrieveCourseChunks(
      { prisma, ai, detectPgvector: async () => false },
      { courseId: IDS.courseCs, query: "AVL tree rotations", topK: 5 }
    );

    assert.equal(result.mode, "hybrid_floats");
    assert.ok(result.chunks.length > 0);
    assert.ok(result.chunks.every((c) => c.courseId === IDS.courseCs));
    assert.ok(result.chunks.every((c) => c.resourceId !== IDS.resCsTakenDown));
    assert.ok(result.chunks.every((c) => c.verificationStatus !== "taken_down"));
  });

  it("falls back to tsvector_keyword when embedding throws", async () => {
    const state = createBaseState();
    const prisma = createMockPrisma(state);
    const ai = createFakeAi({
      embedTexts: async () => {
        throw new Error("embedding failed");
      },
    });

    const result = await retrieveCourseChunks(
      { prisma, ai, detectPgvector: async () => true },
      { courseId: IDS.courseCs, query: "AVL tree rotations", topK: 5 }
    );

    assert.equal(result.mode, "tsvector_keyword");
    assert.ok(result.chunks.length > 0);
    assert.ok(result.chunks.every((c) => c.courseId === IDS.courseCs));
  });

  it("checks current_schema() with tagged $queryRaw and caches per PrismaClient via WeakMap", async () => {
    const stateA = createBaseState();
    const stateB = createBaseState();
    const prismaA = createMockPrisma(stateA);
    const prismaB = createMockPrisma(stateB);
    const ai = createFakeAi({ embedTexts: async () => [[1, 0, 0]] });

    await retrieveCourseChunks(
      { prisma: prismaA, ai },
      { courseId: IDS.courseCs, query: "AVL tree rotations", topK: 5 }
    );
    const callsAfterFirstA = stateA.queryRawCalls.length;
    assert.ok(
      stateA.queryRawCalls.some((sql) => sql.includes("current_schema()")),
      "expected pgvector check to query current_schema()"
    );
    assert.ok(
      stateA.queryRawCalls.every((sql) => !sql.includes("table_schema = 'public'"))
    );

    // Second call on prismaA reuses WeakMap cache (no extra information_schema query)
    await retrieveCourseChunks(
      { prisma: prismaA, ai },
      { courseId: IDS.courseCs, query: "AVL tree rotations", topK: 5 }
    );
    const schemaCallsA = stateA.queryRawCalls.filter((sql) =>
      sql.includes("information_schema.columns")
    );
    assert.equal(schemaCallsA.length, 1);
    assert.ok(callsAfterFirstA >= 1);

    // Separate PrismaClient gets its own WeakMap cache entry
    await retrieveCourseChunks(
      { prisma: prismaB, ai },
      { courseId: IDS.courseCs, query: "AVL tree rotations", topK: 5 }
    );
    const schemaCallsB = stateB.queryRawCalls.filter((sql) =>
      sql.includes("information_schema.columns")
    );
    assert.equal(schemaCallsB.length, 1);
  });
});

describe("askCourse", () => {
  it("refuses unsupported questions without consuming quota", async () => {
    const state = createBaseState();
    const prisma = createMockPrisma(state);
    const ai = createFakeAi({
      embedTexts: async () => [[0, 0, 1]],
    });

    const result = await askCourse(
      { prisma, ai, dailyLimit: 2, detectPgvector: async () => false },
      {
        courseId: IDS.courseCs,
        userId: IDS.studentVerified,
        question: "quantum entanglement photosynthesis recipe",
      }
    );

    assert.equal(result.refused, true);
    assert.equal(result.answer, REFUSAL_MESSAGE);
    assert.deepEqual(result.citations, []);
    assert.equal(state.aiUsage.length, 0);
  });

  it("maps valid citations, drops hallucinated indices, and skips quota on cache hit", async () => {
    const state = createBaseState();
    const prisma = createMockPrisma(state);
    let aiCalls = 0;
    const ai = createFakeAi({
      embedTexts: async () => [[1, 0, 0]],
      answerWithCitations: async () => {
        aiCalls += 1;
        return {
          answer: "AVL trees stay balanced via rotations [1].",
          citedIndices: [1, 99, -2],
          refused: false,
        };
      },
    });

    const first = await askCourse(
      { prisma, ai, dailyLimit: 1, detectPgvector: async () => false },
      {
        courseId: IDS.courseCs,
        userId: IDS.studentVerified,
        question: "How do AVL tree rotations work?",
      }
    );

    assert.equal(first.refused, false);
    assert.equal(first.cached, false);
    assert.equal(first.citations.length, 1);
    assert.equal(first.citations[0].index, 1);
    assert.equal(first.remainingQuota, 0);
    assert.equal(aiCalls, 1);

    // Same normalized question -> cache hit even though dailyLimit is 1 and already consumed!
    const second = await askCourse(
      { prisma, ai, dailyLimit: 1, detectPgvector: async () => false },
      {
        courseId: IDS.courseCs,
        userId: IDS.studentVerified,
        question: "  how do avl tree rotations work   ",
      }
    );

    assert.equal(second.cached, true);
    assert.equal(second.refused, false);
    assert.equal(second.citations.length, 1);
    assert.equal(aiCalls, 1);

    // Different question after limit exhausted -> QuotaExceededError
    await assert.rejects(
      () =>
        askCourse(
          { prisma, ai, dailyLimit: 1, detectPgvector: async () => false },
          {
            courseId: IDS.courseCs,
            userId: IDS.studentVerified,
            question: "What is binary search tree lookup complexity?",
          }
        ),
      QuotaExceededError
    );
  });

  it("returns extractive fallback with citations when AI is disabled", async () => {
    const state = createBaseState();
    const prisma = createMockPrisma(state);
    const ai = createDisabledAiAdapter();

    const result = await askCourse(
      { prisma, ai, detectPgvector: async () => false },
      {
        courseId: IDS.courseCs,
        userId: IDS.studentVerified,
        question: "AVL tree balance factor",
      }
    );

    assert.equal(result.aiAvailable, false);
    assert.equal(result.refused, false);
    assert.ok(result.citations.length > 0);
    assert.ok(result.citations.every((c) => c.resourceId !== IDS.resCsTakenDown));
  });

  it("refunds consumed quota when AI generation throws or refuses", async () => {
    const state = createBaseState();
    const prisma = createMockPrisma(state);
    const throwingAi = createFakeAi({
      embedTexts: async () => [[1, 0, 0]],
      answerWithCitations: async () => {
        throw new Error("provider 503");
      },
    });

    await assert.rejects(
      () =>
        askCourse(
          { prisma, ai: throwingAi, dailyLimit: 1, detectPgvector: async () => false },
          {
            courseId: IDS.courseCs,
            userId: IDS.studentVerified,
            question: "How do AVL tree rotations work?",
          }
        ),
      /provider 503/
    );
    assert.equal(state.aiUsage[0]?.count ?? 0, 0);

    const refusingAi = createFakeAi({
      embedTexts: async () => [[1, 0, 0]],
      answerWithCitations: async () => ({
        answer: REFUSAL_MESSAGE,
        citedIndices: [],
        refused: true,
      }),
    });

    const refusedResult = await askCourse(
      { prisma, ai: refusingAi, dailyLimit: 1, detectPgvector: async () => false },
      {
        courseId: IDS.courseCs,
        userId: IDS.studentVerified,
        question: "How do AVL tree rotations work?",
      }
    );
    assert.equal(refusedResult.refused, true);
    assert.equal(refusedResult.remainingQuota, 1);
    assert.equal(state.aiUsage[0]?.count ?? 0, 0);
  });
});

describe("intelligence HTTP routes", () => {
  it("serves GET /api/courses/:id/insights publicly and POST /api/courses/:id/ask with auth + 429 quota", async () => {
    const state = createBaseState();
    const ai = createFakeAi({
      embedTexts: async () => [[1, 0, 0]],
      answerWithCitations: async () => ({
        answer: "Rotations restore balance [1].",
        citedIndices: [1],
        refused: false,
      }),
    });

    await withServer(
      state,
      ai,
      async (baseUrl) => {
        // Public insights
        const insightsRes = await fetch(`${baseUrl}/api/courses/${IDS.courseCs}/insights`);
        assert.equal(insightsRes.status, 200);
        const insightsBody = (await insightsRes.json()) as {
          success: boolean;
          data: { totalQuestions: number };
        };
        assert.equal(insightsBody.success, true);
        assert.equal(insightsBody.data.totalQuestions, 2);

        // Ask requires auth
        const unauthRes = await fetch(`${baseUrl}/api/courses/${IDS.courseCs}/ask`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ question: "AVL tree rotations?" }),
        });
        assert.equal(unauthRes.status, 401);

        // Short question -> 400
        const token = signToken(IDS.studentVerified, "student");
        const badRes = await fetch(`${baseUrl}/api/courses/${IDS.courseCs}/ask`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ question: "hi" }),
        });
        assert.equal(badRes.status, 400);

        // Valid ask succeeds
        const okRes = await fetch(`${baseUrl}/api/courses/${IDS.courseCs}/ask`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ question: "AVL tree rotations?" }),
        });
        assert.equal(okRes.status, 200);

        // Second distinct ask hits dailyLimit=1 -> 429
        const quotaRes = await fetch(`${baseUrl}/api/courses/${IDS.courseCs}/ask`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ question: "Binary search tree lookup complexity?" }),
        });
        assert.equal(quotaRes.status, 429);
      },
      1
    );
  });

  it("enforces RBAC and ModeratorScope on OCR, topic, and question review endpoints", async () => {
    const state = createBaseState();
    const ai = createFakeAi();

    await withServer(state, ai, async (baseUrl) => {
      const studentToken = signToken(IDS.studentVerified, "student");
      const modCsToken = signToken(IDS.modCs, "moderator");
      const modMathToken = signToken(IDS.modMath, "moderator");

      // Student -> 403
      const studentList = await fetch(`${baseUrl}/api/moderation/ocr-pages`, {
        headers: { authorization: `Bearer ${studentToken}` },
      });
      assert.equal(studentList.status, 403);

      // CS moderator sees only CS non-taken-down OCR pages
      const modCsList = await fetch(`${baseUrl}/api/moderation/ocr-pages`, {
        headers: { authorization: `Bearer ${modCsToken}` },
      });
      assert.equal(modCsList.status, 200);
      const modCsPages = (await modCsList.json()) as {
        data: Array<{ id: string; resourceId: string }>;
      };
      assert.deepEqual(
        modCsPages.data.map((p) => p.id),
        [IDS.pageCs1]
      );

      // Out-of-scope moderator -> 403
      const outOfScopePatch = await fetch(
        `${baseUrl}/api/moderation/ocr-pages/${IDS.pageCs1}`,
        {
          method: "PATCH",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${modMathToken}`,
          },
          body: JSON.stringify({ text: "Tampered text" }),
        }
      );
      assert.equal(outOfScopePatch.status, 403);

      // In-scope moderator updates OCR page -> syncs chunks & bumps aiContentVersion
      const vBefore = state.courses.find((c) => c.id === IDS.courseCs)!.aiContentVersion;
      const inScopePatch = await fetch(
        `${baseUrl}/api/moderation/ocr-pages/${IDS.pageCs1}`,
        {
          method: "PATCH",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${modCsToken}`,
          },
          body: JSON.stringify({
            text: "Corrected OCR text about AVL rotations and balance factors.",
            reviewNote: "Fixed scan typo",
          }),
        }
      );
      assert.equal(inScopePatch.status, 200);
      const updatedPage = state.pages.find((p) => p.id === IDS.pageCs1)!;
      assert.equal(updatedPage.needsReview, false);
      assert.equal(updatedPage.reviewedById, IDS.modCs);
      assert.equal(
        state.chunks.find(
          (ch) => ch.resourceId === IDS.resCsExam2024 && ch.pageNo === 1
        )?.text,
        "Corrected OCR text about AVL rotations and balance factors."
      );
      assert.equal(
        state.courses.find((c) => c.id === IDS.courseCs)!.aiContentVersion,
        vBefore + 1
      );
      assert.equal(state.takeCaps.ocrPages, 100);
      assert.ok(
        state.jobs.some(
          (j) =>
            j.type === "embed_resource" &&
            j.resourceId === IDS.resCsExam2024 &&
            j.courseId === IDS.courseCs
        ),
        "expected embed_resource job to be enqueued after OCR text edit"
      );

      // Editing a taken_down OCR page -> 404
      const takenDownPagePatch = await fetch(
        `${baseUrl}/api/moderation/ocr-pages/${IDS.pageCsTakenDown}`,
        {
          method: "PATCH",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${modCsToken}`,
          },
          body: JSON.stringify({ text: "Should be rejected" }),
        }
      );
      assert.equal(takenDownPagePatch.status, 404);

      // Topics list scoped to CS moderator
      const topicsRes = await fetch(`${baseUrl}/api/moderation/topics`, {
        headers: { authorization: `Bearer ${modCsToken}` },
      });
      assert.equal(topicsRes.status, 200);
      const topicsBody = (await topicsRes.json()) as {
        data: Array<{ id: string; courseId: string }>;
      };
      assert.ok(topicsBody.data.every((t) => t.courseId === IDS.courseCs));
      assert.equal(state.takeCaps.topics, 100);

      // Out-of-scope topic patch -> 403
      const badTopic = await fetch(
        `${baseUrl}/api/moderation/topics/${IDS.topicCalculus}`,
        {
          method: "PATCH",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${modCsToken}`,
          },
          body: JSON.stringify({ approved: true }),
        }
      );
      assert.equal(badTopic.status, 403);

      // In-scope topic patch -> 200 & bumps version
      const vTopic = state.courses.find((c) => c.id === IDS.courseCs)!.aiContentVersion;
      const okTopic = await fetch(
        `${baseUrl}/api/moderation/topics/${IDS.topicGraphs}`,
        {
          method: "PATCH",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${modCsToken}`,
          },
          body: JSON.stringify({ name: "Graph Algorithms", approved: true }),
        }
      );
      assert.equal(okTopic.status, 200);
      assert.equal(
        state.topics.find((t) => t.id === IDS.topicGraphs)!.slug,
        "graph-algorithms"
      );
      assert.equal(
        state.courses.find((c) => c.id === IDS.courseCs)!.aiContentVersion,
        vTopic + 1
      );

      // Topic rename colliding with existing slug in same course -> 409
      const dupTopic = await fetch(
        `${baseUrl}/api/moderation/topics/${IDS.topicGraphs}`,
        {
          method: "PATCH",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${modCsToken}`,
          },
          body: JSON.stringify({ name: "AVL Trees" }),
        }
      );
      assert.equal(dupTopic.status, 409);

      // Out-of-scope question patch -> 403
      const badQ = await fetch(
        `${baseUrl}/api/moderation/questions/${IDS.qMath1}`,
        {
          method: "PATCH",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${modCsToken}`,
          },
          body: JSON.stringify({ approved: true }),
        }
      );
      assert.equal(badQ.status, 403);

      // In-scope question patch -> 200 & bumps version
      const vQ = state.courses.find((c) => c.id === IDS.courseCs)!.aiContentVersion;
      const okQ = await fetch(
        `${baseUrl}/api/moderation/questions/${IDS.qCs2}`,
        {
          method: "PATCH",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${modCsToken}`,
          },
          body: JSON.stringify({
            topicId: IDS.topicGraphs,
            approved: true,
          }),
        }
      );
      assert.equal(okQ.status, 200);
      assert.equal(state.questions.find((q) => q.id === IDS.qCs2)!.reviewedById, IDS.modCs);
      assert.equal(
        state.courses.find((c) => c.id === IDS.courseCs)!.aiContentVersion,
        vQ + 1
      );

      // Editing a question belonging to a taken_down resource -> 404
      const takenDownQ = await fetch(
        `${baseUrl}/api/moderation/questions/${IDS.qCsTakenDown}`,
        {
          method: "PATCH",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${modCsToken}`,
          },
          body: JSON.stringify({ approved: false }),
        }
      );
      assert.equal(takenDownQ.status, 404);
    });
  });
});
