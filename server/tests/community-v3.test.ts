import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import jwt from "jsonwebtoken";
import { createApp } from "../src/app";
import { getDefaultPrisma } from "../src/db/prisma";
import {
  buildCommentTree,
  computeEarnedBadgeIds,
  seedBadges,
} from "../src/services/badges";
import {
  DEFAULT_AVATAR_CONFIG,
  avatarConfigSchema,
  createCoursePostSchema,
  createResourceCommentSchema,
  findLockedAvatarSelections,
  updateProfileSchema,
} from "../src/utils/communityValidation";

const TEST_SECRET = "camparc-v3-community-test-secret";

function signToken(id: string, role: "student" | "moderator" | "admin"): string {
  return jwt.sign({ id, role }, TEST_SECRET, {
    algorithm: "HS256",
    expiresIn: "1h",
  });
}

describe("CampArc v3 pure validators, badge rules & tree builder", () => {
  it("table-tests computeEarnedBadgeIds across all 8 archival badge thresholds", () => {
    const cases: Array<{
      label: string;
      input: Parameters<typeof computeEarnedBadgeIds>[0];
      expected: string[];
    }> = [
      {
        label: "brand new student earns nothing",
        input: {
          role: "student",
          nonTakenDownUploads: 0,
          verifiedUploads: 0,
          errataCount: 0,
          acceptedSolutions: 0,
          requestsFulfilled: 0,
          totalUpvotes: 0,
        },
        expected: [],
      },
      {
        label: "first unverified upload earns first_archive only",
        input: {
          role: "student",
          nonTakenDownUploads: 1,
          verifiedUploads: 0,
          errataCount: 0,
          acceptedSolutions: 0,
          requestsFulfilled: 0,
          totalUpvotes: 9,
        },
        expected: ["first_archive"],
      },
      {
        label: "5 verified uploads + errata + solution + fulfill + 10 upvotes earns 7 student badges",
        input: {
          role: "student",
          nonTakenDownUploads: 5,
          verifiedUploads: 5,
          errataCount: 1,
          acceptedSolutions: 1,
          requestsFulfilled: 1,
          totalUpvotes: 10,
        },
        expected: [
          "first_archive",
          "verified_contributor",
          "archive_pillar",
          "errata_spotter",
          "solution_sharer",
          "request_fulfiller",
          "trusted_helper",
        ],
      },
      {
        label: "moderator earns course_steward",
        input: {
          role: "moderator",
          nonTakenDownUploads: 0,
          verifiedUploads: 0,
          errataCount: 0,
          acceptedSolutions: 0,
          requestsFulfilled: 0,
          totalUpvotes: 0,
        },
        expected: ["course_steward"],
      },
    ];

    for (const tc of cases) {
      assert.deepEqual(computeEarnedBadgeIds(tc.input), tc.expected, tc.label);
    }
  });

  it("rejects locked ArchAvatar selections via findLockedAvatarSelections", () => {
    const emptyBadges = new Set<string>();
    assert.deepEqual(
      findLockedAvatarSelections({ ...DEFAULT_AVATAR_CONFIG }, emptyBadges),
      []
    );

    const locked = findLockedAvatarSelections(
      {
        ...DEFAULT_AVATAR_CONFIG,
        headwear: "mortarboard",
        prop: "key",
        pin: "solution_sharer",
      },
      new Set(["first_archive"])
    );
    assert.equal(locked.length, 3);
    assert.deepEqual(
      locked.map((item) => item.requiredBadge),
      ["archive_pillar", "course_steward", "solution_sharer"]
    );
  });

  it("validates Zod contracts strictly (no unknown keys, normalized years, bounds)", () => {
    assert.equal(
      createResourceCommentSchema.safeParse({
        body: "  Helpful check on Q2  ",
        pageNo: 2,
        tag: "errata",
      }).success,
      true
    );
    assert.equal(
      createResourceCommentSchema.safeParse({ body: "   " }).success,
      false
    );
    assert.equal(
      createResourceCommentSchema.safeParse({ body: "ok", extra: true }).success,
      false
    );

    const postParsed = createCoursePostSchema.safeParse({
      type: "resource_request",
      title: "Need 2023/24 final exam",
      body: "Missing the CS final paper from semester 1.",
      requestedAcademicYear: "2023-2024",
      requestedSemester: "semester_1",
      requestedExamType: "final",
    });
    assert.equal(postParsed.success, true);
    if (postParsed.success) {
      assert.equal(postParsed.data.requestedAcademicYear, "2023/24");
    }

    assert.equal(
      updateProfileSchema.safeParse({ bio: "x".repeat(281) }).success,
      false
    );
    assert.equal(
      avatarConfigSchema.safeParse({
        ...DEFAULT_AVATAR_CONFIG,
        backdrop: "rainbow_glow",
      }).success,
      false
    );
  });

  it("builds depth-capped comment tree and prunes leaf removed nodes while keeping parents with live replies", () => {
    const now = new Date("2027-01-01T10:00:00Z");
    const items = [
      { id: "r1", parentId: null, isRemoved: true, upvotesCount: 0, createdAt: now },
      { id: "c1", parentId: "r1", isRemoved: false, upvotesCount: 2, createdAt: now },
      { id: "r-leaf", parentId: null, isRemoved: true, upvotesCount: 0, createdAt: now },
      { id: "c2", parentId: "c1", isRemoved: false, upvotesCount: 1, createdAt: now },
      { id: "c3", parentId: "c2", isRemoved: false, upvotesCount: 0, createdAt: now },
      { id: "c4-too-deep", parentId: "c3", isRemoved: false, upvotesCount: 0, createdAt: now },
    ];
    const tree = buildCommentTree(items, "top", 4);
    assert.equal(tree.length, 1);
    assert.equal(tree[0].id, "r1");
    assert.equal(tree[0].replies[0].id, "c1");
    const level2 = tree[0].replies[0].replies[0] as { id: string; replies: Array<{ id: string; replies: unknown[] }> };
    assert.equal(level2.id, "c2");
    assert.equal(level2.replies[0].id, "c3");
    assert.equal(level2.replies[0].replies.length, 0);
  });
});

describe("CampArc v3 API integration (real Postgres, auto-cleaned)", () => {
  const prisma = getDefaultPrisma();
  const suffix = randomUUID().slice(0, 8);
  let server: http.Server;
  let baseUrl = "";

  const ids = {
    dept: "",
    course: "",
    otherCourse: "",
    studentA: "",
    studentB: "",
    unverified: "",
    mod: "",
    resource: "",
    takenDownResource: "",
    commentRoot: "",
    commentReply: "",
    postErrata: "",
    postRequest: "",
    postComment: "",
    reportComment: "",
  };

  async function req(
    method: string,
    path: string,
    opts: { token?: string; body?: unknown } = {}
  ): Promise<{ status: number; json: Record<string, unknown> }> {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
        ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const json = (await res.json()) as Record<string, unknown>;
    return { status: res.status, json };
  }

  before(async () => {
    await seedBadges(prisma);

    const app = createApp({
      prisma,
      jwtSecret: TEST_SECRET,
      studentEmailDomains: ["test.edu"],
    });
    server = app.listen(0);
    await new Promise<void>((resolve) => server.once("listening", resolve));
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;

    const dept = await prisma.department.create({
      data: { name: `V3 Test Dept ${suffix}`, slug: `v3-test-dept-${suffix}` },
    });
    ids.dept = dept.id;

    const course = await prisma.course.create({
      data: {
        title: `V3 Algorithms ${suffix}`,
        code: `V3A-${suffix.toUpperCase()}`,
        departments: { create: [{ departmentId: dept.id }] },
      },
    });
    ids.course = course.id;

    const otherCourse = await prisma.course.create({
      data: {
        title: `V3 Other ${suffix}`,
        code: `V3O-${suffix.toUpperCase()}`,
      },
    });
    ids.otherCourse = otherCourse.id;

    const [studentA, studentB, unverified, mod] = await Promise.all([
      prisma.user.create({
        data: {
          name: "Student A",
          email: `v3-a-${suffix}@test.edu`,
          password: "hash",
          role: "student",
          emailVerifiedAt: new Date(),
        },
      }),
      prisma.user.create({
        data: {
          name: "Student B",
          email: `v3-b-${suffix}@test.edu`,
          password: "hash",
          role: "student",
          emailVerifiedAt: new Date(),
        },
      }),
      prisma.user.create({
        data: {
          name: "Unverified U",
          email: `v3-u-${suffix}@test.edu`,
          password: "hash",
          role: "student",
          emailVerifiedAt: null,
        },
      }),
      prisma.user.create({
        data: {
          name: "Mod M",
          email: `v3-m-${suffix}@test.edu`,
          password: "hash",
          role: "moderator",
          emailVerifiedAt: new Date(),
          moderatorScopes: { create: [{ courseId: course.id }] },
        },
      }),
    ]);
    ids.studentA = studentA.id;
    ids.studentB = studentB.id;
    ids.unverified = unverified.id;
    ids.mod = mod.id;

    const resource = await prisma.resource.create({
      data: {
        title: `Midterm 2024 ${suffix}`,
        courseId: course.id,
        uploaderId: studentA.id,
        fileUrl: "https://example.com/midterm.pdf",
        resourceType: "past_exam",
        academicYear: "2024/25",
        semester: "semester_1",
        examType: "midterm",
        verificationStatus: "verified",
        pageCount: 5,
      },
    });
    ids.resource = resource.id;

    const takenDown = await prisma.resource.create({
      data: {
        title: `Taken Down ${suffix}`,
        courseId: course.id,
        uploaderId: studentA.id,
        fileUrl: "https://example.com/removed.pdf",
        resourceType: "notes",
        verificationStatus: "taken_down",
      },
    });
    ids.takenDownResource = takenDown.id;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.department.deleteMany({ where: { id: ids.dept } });
    await prisma.course.deleteMany({
      where: { id: { in: [ids.course, ids.otherCourse].filter(Boolean) } },
    });
    await prisma.user.deleteMany({
      where: {
        id: {
          in: [ids.studentA, ids.studentB, ids.unverified, ids.mod].filter(Boolean),
        },
      },
    });
  });

  it("enforces auth/verification, creates threaded resource comments with pageNo, toggles upvote, accepts solution & hides taken_down resources", async () => {
    const tokenA = signToken(ids.studentA, "student");
    const tokenB = signToken(ids.studentB, "student");
    const tokenUnv = signToken(ids.unverified, "student");

    // Unverified user blocked
    const blocked = await req("POST", `/api/resources/${ids.resource}/comments`, {
      token: tokenUnv,
      body: { body: "Should fail", tag: "general" },
    });
    assert.equal(blocked.status, 403);

    // Taken-down resource returns 404
    const td = await req("GET", `/api/resources/${ids.takenDownResource}/comments`);
    assert.equal(td.status, 404);

    // Invalid pageNo > pageCount rejected
    const badPage = await req("POST", `/api/resources/${ids.resource}/comments`, {
      token: tokenB,
      body: { body: "Too high page", pageNo: 99, tag: "clarification" },
    });
    assert.equal(badPage.status, 400);

    // Valid root comment with errata tag + pageNo
    const createdRoot = await req("POST", `/api/resources/${ids.resource}/comments`, {
      token: tokenB,
      body: { body: "Sign error on page 2 question 3.", pageNo: 2, tag: "errata" },
    });
    assert.equal(createdRoot.status, 201);
    const rootData = createdRoot.json.data as { id: string; pageNo: number; author: Record<string, unknown> };
    ids.commentRoot = rootData.id;
    assert.equal(rootData.pageNo, 2);
    assert.equal("email" in rootData.author, false);

    // Reply nested under root
    const createdReply = await req("POST", `/api/resources/${ids.resource}/comments`, {
      token: tokenA,
      body: { body: "Thanks, fixed in updated notes.", parentId: ids.commentRoot, tag: "solution" },
    });
    assert.equal(createdReply.status, 201);
    ids.commentReply = (createdReply.json.data as { id: string }).id;

    // Idempotent upvote toggle
    const voteOn = await req("POST", `/api/comments/${ids.commentRoot}/vote`, {
      token: tokenA,
    });
    assert.equal(voteOn.status, 200);
    assert.deepEqual(voteOn.json.data, { voted: true, upvotesCount: 1 });

    const voteOff = await req("POST", `/api/comments/${ids.commentRoot}/vote`, {
      token: tokenA,
    });
    assert.equal(voteOff.status, 200);
    assert.deepEqual(voteOff.json.data, { voted: false, upvotesCount: 0 });

    // Non-uploader student cannot accept; uploader CAN accept
    const acceptDenied = await req("PATCH", `/api/comments/${ids.commentRoot}/accept`, {
      token: tokenB,
    });
    assert.equal(acceptDenied.status, 403);

    const acceptOk = await req("PATCH", `/api/comments/${ids.commentRoot}/accept`, {
      token: tokenA,
    });
    assert.equal(acceptOk.status, 200);
    assert.equal((acceptOk.json.data as { isAcceptedSolution: boolean }).isAcceptedSolution, true);

    // GET returns tree with zero PII
    const list = await req("GET", `/api/resources/${ids.resource}/comments?sort=top`, {
      token: tokenA,
    });
    assert.equal(list.status, 200);
    const listData = list.json.data as { totalCount: number; comments: Array<{ id: string; replies: Array<{ id: string }> }> };
    assert.equal(listData.totalCount, 2);
    assert.equal(listData.comments[0].id, ids.commentRoot);
    assert.equal(listData.comments[0].replies[0].id, ids.commentReply);
  });

  it("manages Course Q&A posts, fulfillment, contributor list, and comment soft-remove", async () => {
    const tokenA = signToken(ids.studentA, "student");
    const tokenB = signToken(ids.studentB, "student");

    const errata = await req("POST", `/api/courses/${ids.course}/posts`, {
      token: tokenB,
      body: {
        type: "errata",
        title: "Typo on midterm header",
        body: "Lists semester 2 instead of semester 1.",
        linkedResourceId: ids.resource,
        linkedPageNo: 1,
      },
    });
    assert.equal(errata.status, 201);
    ids.postErrata = (errata.json.data as { id: string }).id;

    const reqPost = await req("POST", `/api/courses/${ids.course}/posts`, {
      token: tokenB,
      body: {
        type: "resource_request",
        title: "Missing 2024/25 Final",
        body: "Anyone have the final paper for this course?",
        requestedAcademicYear: "2024/25",
        requestedSemester: "semester_1",
        requestedExamType: "final",
      },
    });
    assert.equal(reqPost.status, 201);
    ids.postRequest = (reqPost.json.data as { id: string }).id;

    // Reply to post increments commentsCount
    const reply = await req("POST", `/api/posts/${ids.postRequest}/comments`, {
      token: tokenA,
      body: { body: "I can upload my scan tonight!" },
    });
    assert.equal(reply.status, 201);
    ids.postComment = (reply.json.data as { id: string }).id;

    // Cannot fulfill with taken_down resource
    const badFulfill = await req("POST", `/api/posts/${ids.postRequest}/fulfill`, {
      token: tokenA,
      body: { resourceId: ids.takenDownResource },
    });
    assert.equal(badFulfill.status, 404);

    // Fulfill with valid resource in same course
    const okFulfill = await req("POST", `/api/posts/${ids.postRequest}/fulfill`, {
      token: tokenA,
      body: { resourceId: ids.resource },
    });
    assert.equal(okFulfill.status, 200);
    assert.equal((okFulfill.json.data as { status: string }).status, "fulfilled");

    // Vote post
    const voted = await req("POST", `/api/posts/${ids.postRequest}/vote`, {
      token: tokenB,
    });
    assert.equal(voted.status, 200);
    assert.deepEqual(voted.json.data, { voted: true, upvotesCount: 1 });

    // Contributors endpoint exposes zero PII and orders by verified count
    const contrib = await req("GET", `/api/courses/${ids.course}/contributors`);
    assert.equal(contrib.status, 200);
    const contribList = contrib.json.data as Array<{ user: Record<string, unknown>; verifiedUploads: number }>;
    assert.equal(contribList.length, 1);
    assert.equal(contribList[0].verifiedUploads, 1);
    assert.equal("email" in contribList[0].user, false);
  });

  it("enforces server-side badge unlock rules on PATCH /api/users/me/profile and hides PII on public profile", async () => {
    const tokenB = signToken(ids.studentB, "student");
    const tokenA = signToken(ids.studentA, "student");

    // Student B earned errata_spotter and solution_sharer, NOT course_steward or archive_pillar
    const lockedRes = await req("PATCH", "/api/users/me/profile", {
      token: tokenB,
      body: {
        avatarConfig: {
          ...DEFAULT_AVATAR_CONFIG,
          headwear: "laurel_clip",
        },
      },
    });
    assert.equal(lockedRes.status, 403);

    // Unlocked items from earned badges succeed
    const okRes = await req("PATCH", "/api/users/me/profile", {
      token: tokenB,
      body: {
        bio: "CS senior sharing errata and worked solutions.",
        displayTag: "Class of 2027",
        avatarConfig: {
          ...DEFAULT_AVATAR_CONFIG,
          cloakColor: "burgundy",
          headwear: "quill_beret",
          prop: "pencil",
          pin: "errata_spotter",
        },
      },
    });
    assert.equal(okRes.status, 200);

    // Public profile leaks zero PII and omits taken_down resources
    const profB = await req("GET", `/api/users/${ids.studentB}/profile`);
    assert.equal(profB.status, 200);
    const profBData = profB.json.data as {
      user: Record<string, unknown>;
      badges: Array<{ id: string; earned: boolean }>;
      stats: { helpfulSolutions: number };
    };
    assert.equal("email" in profBData.user, false);
    assert.equal("backupEmail" in profBData.user, false);
    assert.equal("password" in profBData.user, false);
    assert.equal(profBData.stats.helpfulSolutions, 1);
    assert.equal(
      profBData.badges.find((b) => b.id === "errata_spotter")?.earned,
      true
    );
    assert.equal(
      profBData.badges.find((b) => b.id === "solution_sharer")?.earned,
      true
    );

    const profA = await req("GET", `/api/users/${ids.studentA}/profile`);
    const profAData = profA.json.data as {
      resources: Array<{ id: string }>;
      stats: { verifiedUploads: number; requestsFulfilled: number };
    };
    assert.equal(profAData.stats.verifiedUploads, 1);
    assert.equal(profAData.stats.requestsFulfilled, 1);
    assert.equal(
      profAData.resources.some((r) => r.id === ids.takenDownResource),
      false
    );
    void tokenA;
  });

  it("supports community reporting and Moderator queue inspection/removal", async () => {
    const tokenA = signToken(ids.studentA, "student");
    const tokenMod = signToken(ids.mod, "moderator");

    const reportRes = await req("POST", "/api/reports/community", {
      token: tokenA,
      body: {
        targetType: "course_post_comment",
        targetId: ids.postComment,
        reason: "Off-topic remark",
      },
    });
    assert.equal(reportRes.status, 201);
    ids.reportComment = (reportRes.json.data as { id: string }).id;

    // Scoped Moderator sees it in community_reports tab
    const queue = await req("GET", "/api/moderation/queue?tab=community_reports", {
      token: tokenMod,
    });
    assert.equal(queue.status, 200);
    const items = (queue.json.data as { items: Array<{ id: string }> }).items;
    assert.equal(items.some((item) => item.id === ids.reportComment), true);

    // Resolve with removeTarget: true soft-removes comment and decrements post commentsCount
    const resolve = await req("PATCH", `/api/reports/${ids.reportComment}`, {
      token: tokenMod,
      body: {
        status: "resolved",
        resolutionNote: "Removed off-topic reply.",
        removeTarget: true,
      },
    });
    assert.equal(resolve.status, 200);

    const refreshedPost = await req("GET", `/api/posts/${ids.postRequest}`);
    assert.equal((refreshedPost.json.data as { commentsCount: number }).commentsCount, 0);
  });
});
