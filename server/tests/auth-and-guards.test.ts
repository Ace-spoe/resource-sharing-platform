import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import bcrypt from "bcrypt";
import type { Express, Request, Response } from "express";
import jwt from "jsonwebtoken";
import type { StorageAdapter } from "../src/adapters/storage";
import { createApp } from "../src/app";
import { JWT_EXPIRES_IN, login } from "../src/controller/auth.controller";
import type { PrismaClient } from "../src/db/prisma";
import { createAuthMiddleware } from "../src/middleware/auth.middleware";
import { requireRole } from "../src/middleware/requireRole";

const TEST_SECRET = "unit-test-secret-key";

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

function createMockRes() {
  let statusCode = 200;
  let body: unknown;
  const res = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: unknown) {
      body = payload;
      return res;
    },
  } as unknown as Response;

  return {
    res,
    getStatus: () => statusCode,
    getBody: () => body,
  };
}

describe("requireRole", () => {
  it("blocks unauthenticated or mismatched role with 403", () => {
    const guard = requireRole("admin");
    let called = false;

    const noUser = createMockRes();
    guard({} as Request, noUser.res, () => {
      called = true;
    });
    assert.equal(called, false);
    assert.equal(noUser.getStatus(), 403);

    const wrongRole = createMockRes();
    guard(
      { user: { id: "u1", role: "student" } } as Request,
      wrongRole.res,
      () => {
        called = true;
      }
    );
    assert.equal(called, false);
    assert.equal(wrongRole.getStatus(), 403);
  });

  it("allows matching role", () => {
    const guard = requireRole("admin");
    let called = false;
    const ok = createMockRes();

    guard({ user: { id: "a1", role: "admin" } } as Request, ok.res, () => {
      called = true;
    });
    assert.equal(called, true);
  });
});

describe("authMiddleware", () => {
  const middleware = createAuthMiddleware(() => TEST_SECRET);

  it("rejects missing token with 401", () => {
    const mock = createMockRes();
    let called = false;
    middleware({ headers: {} } as Request, mock.res, () => {
      called = true;
    });
    assert.equal(called, false);
    assert.equal(mock.getStatus(), 401);
  });

  it("rejects invalid token with 401", () => {
    const mock = createMockRes();
    let called = false;
    middleware(
      { headers: { authorization: "Bearer not-a-jwt" } } as Request,
      mock.res,
      () => {
        called = true;
      }
    );
    assert.equal(called, false);
    assert.equal(mock.getStatus(), 401);
  });

  it("rejects expired token with 401", () => {
    const expired = jwt.sign({ id: "u1", role: "student" }, TEST_SECRET, {
      expiresIn: -10,
    });
    const mock = createMockRes();
    let called = false;
    middleware(
      { headers: { authorization: `Bearer ${expired}` } } as Request,
      mock.res,
      () => {
        called = true;
      }
    );
    assert.equal(called, false);
    assert.equal(mock.getStatus(), 401);
  });

  it("rejects token with unknown legacy role with 401", () => {
    const legacy = jwt.sign({ id: "u1", role: "user" }, TEST_SECRET, {
      expiresIn: "1h",
    });
    const mock = createMockRes();
    let called = false;
    middleware(
      { headers: { authorization: `Bearer ${legacy}` } } as Request,
      mock.res,
      () => {
        called = true;
      }
    );
    assert.equal(called, false);
    assert.equal(mock.getStatus(), 401);
  });

  it("accepts valid token and sets req.user", () => {
    const token = jwt.sign({ id: "u1", role: "student" }, TEST_SECRET, {
      expiresIn: "1h",
    });
    const req = { headers: { authorization: `Bearer ${token}` } } as Request;
    const mock = createMockRes();
    let called = false;

    middleware(req, mock.res, () => {
      called = true;
    });

    assert.equal(called, true);
    assert.deepEqual(req.user, { id: "u1", role: "student" });
  });
});

describe("login JWT expiry", () => {
  it("issues tokens expiring in 7 days", async () => {
    assert.equal(JWT_EXPIRES_IN, "7d");
    const passwordHash = await bcrypt.hash("password123", 4);
    const fakePrisma = {
      user: {
        findUnique: async () => ({
          id: "user-123",
          name: "Ada",
          email: "ada@example.edu",
          role: "student",
          password: passwordHash,
          createdAt: new Date(),
        }),
      },
    } as unknown as PrismaClient;

    const { token, user } = await login(
      "ada@example.edu",
      "password123",
      fakePrisma,
      TEST_SECRET
    );

    const decoded = jwt.verify(token, TEST_SECRET) as jwt.JwtPayload;
    assert.equal(decoded.id, "user-123");
    assert.equal(decoded.role, "student");
    assert.equal((decoded.exp ?? 0) - (decoded.iat ?? 0), 7 * 24 * 3600);
    assert.equal("password" in user, false);
  });
});

describe("createApp integration", () => {
  it("serves /health, returns 404 for unknown routes, and creates resources without ReferenceError", async () => {
    const uploadedFiles: string[] = [];
    const fakeStorage: StorageAdapter = {
      async uploadFile(_buffer, originalname) {
        uploadedFiles.push(originalname);
        return {
          secure_url: "https://example.test/file.pdf",
          public_id: "camparc-resources/uuid-file.pdf",
        };
      },
      async deleteFile() {},
    };

    const COURSE_ID = "11111111-1111-4111-8111-111111111111";

    const fakePrisma = {
      $queryRaw: async () => [{ "?column?": 1 }],
      user: {
        findUnique: async () => ({
          id: "u1",
          role: "student",
          isAlumnus: false,
          emailVerifiedAt: new Date("2026-01-01T00:00:00.000Z"),
        }),
      },
      course: {
        findUnique: async () => ({
          id: COURSE_ID,
          title: "Calculus I",
          code: "MTH101",
        }),
      },
      tag: {
        findMany: async (args: unknown) => {
          lastTagFindManyArgs = args;
          return [{ id: "tag-1", name: "midterm" }];
        },
      },
      resource: {
        findUnique: async () => null,
        create: async (args: { data: Record<string, unknown> }) => ({
          id: "22222222-2222-4222-8222-222222222222",
          title: args.data.title,
          description: args.data.description,
          courseId: args.data.courseId,
          uploaderId: args.data.uploaderId,
          fileUrl: args.data.fileUrl,
          resourceType: args.data.resourceType,
          verificationStatus: args.data.verificationStatus,
          contentHash: args.data.contentHash,
          avgRating: 0,
          ratingCount: 0,
          createdAt: new Date("2026-01-01T00:00:00.000Z"),
          course: { id: COURSE_ID, title: "Calculus I", code: "MTH101", departments: [] },
          uploader: { id: "u1", name: "Ada" },
          verifiedBy: null,
          tags: [{ tag: { name: "midterm" } }],
        }),
      },
    } as unknown as PrismaClient;

    let lastTagFindManyArgs: unknown;

    const app = createApp({
      prisma: fakePrisma,
      storage: fakeStorage,
      clientUrl: "http://localhost:5173",
      jwtSecret: TEST_SECRET,
    });

    await withServer(app, async (baseUrl) => {
      const healthRes = await fetch(`${baseUrl}/health`);
      assert.equal(healthRes.status, 200);
      assert.deepEqual(await healthRes.json(), { status: "ok" });

      const missingRes = await fetch(`${baseUrl}/api/does-not-exist`);
      assert.equal(missingRes.status, 404);

      const tagRes = await fetch(
        `${baseUrl}/api/tags?course=${COURSE_ID}&type=notes&tag=Midterm`
      );
      assert.equal(tagRes.status, 200);
      assert.deepEqual(
        (lastTagFindManyArgs as { where: unknown }).where,
        {
          resourceTags: {
            some: {
              resource: {
                verificationStatus: { not: "taken_down" },
                courseId: COURSE_ID,
                resourceType: "notes",
                tags: { some: { tag: { name: "midterm" } } },
              },
            },
          },
        }
      );

      assert.equal(
        (await fetch(`${baseUrl}/api/tags?course=not-a-uuid`)).status,
        400
      );
      assert.equal(
        (await fetch(`${baseUrl}/api/tags?type=bogus`)).status,
        400
      );

      const token = jwt.sign({ id: "u1", role: "student" }, TEST_SECRET, {
        expiresIn: "1h",
      });
      const form = new FormData();
      form.append("title", "Calculus Midterm Notes");
      form.append("resourceType", "notes");
      form.append("courseId", COURSE_ID);
      form.append("tags", "Midterm");
      form.append(
        "file",
        new Blob(["%PDF-1.4 test"], { type: "application/pdf" }),
        "midterm.pdf"
      );

      const createRes = await fetch(`${baseUrl}/api/resources`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });

      assert.equal(createRes.status, 201);
      const payload = (await createRes.json()) as {
        success: boolean;
        data: { tags: string[]; title: string; verificationStatus: string };
      };
      assert.equal(payload.success, true);
      assert.equal(payload.data.title, "Calculus Midterm Notes");
      assert.equal(payload.data.verificationStatus, "unverified");
      assert.deepEqual(payload.data.tags, ["midterm"]);
      assert.deepEqual(uploadedFiles, ["midterm.pdf"]);
    });
  });
});
