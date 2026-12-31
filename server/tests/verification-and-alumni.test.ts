import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import bcrypt from "bcrypt";
import express, { type Express } from "express";
import jwt from "jsonwebtoken";
import {
  buildVerificationEmail,
  createBrevoEmailAdapter,
  createGmailApiEmailAdapter,
  createManualEmailAdapter,
  createResendEmailAdapter,
  type EmailMessage,
} from "../src/adapters/email";
import type { PrismaClient } from "../src/db/prisma";
import { createAuthMiddleware } from "../src/middleware/auth.middleware";
import errorHandler from "../src/middleware/errorHandler";
import { createAdminUsersRouter } from "../src/routes/adminUsers.routes";
import { createAlumniRouter } from "../src/routes/alumni.routes";
import { createAuthRouter } from "../src/routes/auth.routes";
import { createUserRouter } from "../src/routes/user.routes";
import {
  CODE_EXPIRY_MINUTES,
  MAX_CODE_ATTEMPTS,
  RESEND_COOLDOWN_SECONDS,
  generateVerificationCode,
  hashVerificationCode,
  verifyCodeHash,
} from "../src/utils/verificationCode";

const TEST_SECRET = "verification-test-secret-key";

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

interface StoredUser {
  id: string;
  name: string;
  email: string;
  role: "student" | "moderator" | "admin";
  password: string;
  emailVerifiedAt: Date | null;
  backupEmail: string | null;
  isAlumnus: boolean;
  graduationYear: number | null;
  createdAt: Date;
  moderatorScopes: Array<{
    id: string;
    departmentId: string | null;
    courseId: string | null;
    createdAt: Date;
    department: { id: string; name: string; slug: string } | null;
    course: { id: string; code: string; title: string } | null;
  }>;
}

interface StoredCode {
  id: string;
  userId: string;
  codeHash: string;
  expiresAt: Date;
  attempts: number;
  consumedAt: Date | null;
  createdAt: Date;
}

interface StoredDepartment {
  id: string;
  name: string;
  slug: string;
}

interface StoredAlumniRequest {
  id: string;
  userId: string | null;
  name: string;
  email: string;
  graduationYear: number;
  departmentId: string | null;
  note: string | null;
  status: "pending" | "approved" | "rejected";
  reviewedById: string | null;
  reviewNote: string | null;
  reviewedAt: Date | null;
  createdAt: Date;
}

function projectUser(
  user: StoredUser,
  select: Record<string, unknown> | undefined,
  alumniRequests: StoredAlumniRequest[]
) {
  if (!select) return { ...user };
  const { password: _pw, ...safe } = user;
  const result: Record<string, unknown> = {
    ...safe,
    moderatorScopes: user.moderatorScopes.map((scope) => ({
      ...scope,
      department: scope.department ? { ...scope.department } : null,
      course: scope.course ? { ...scope.course } : null,
    })),
  };
  if ("alumniRequests" in select) {
    result.alumniRequests = alumniRequests
      .filter((r) => r.userId === user.id && r.status === "pending")
      .slice(0, 1)
      .map((r) => ({ id: r.id }));
  }
  return result;
}

function createFakePrisma() {
  const users: StoredUser[] = [];
  const codes: StoredCode[] = [];
  const departments: StoredDepartment[] = [];
  const alumniRequests: StoredAlumniRequest[] = [];

  const matchesUserWhere = (u: StoredUser, where: Record<string, unknown> = {}) => {
    if (where.id && u.id !== where.id) return false;
    if (where.email && u.email !== where.email) return false;
    if (where.emailVerifiedAt === null && u.emailVerifiedAt !== null) return false;
    if (
      where.emailVerifiedAt &&
      typeof where.emailVerifiedAt === "object" &&
      "not" in where.emailVerifiedAt &&
      (where.emailVerifiedAt as { not: unknown }).not === null &&
      u.emailVerifiedAt === null
    ) {
      return false;
    }
    if (Array.isArray(where.OR)) {
      const matched = where.OR.some((clause) => {
        const rec = clause as Record<string, { contains?: string }>;
        if (rec.name?.contains) {
          return u.name.toLowerCase().includes(rec.name.contains.toLowerCase());
        }
        if (rec.email?.contains) {
          return u.email.toLowerCase().includes(rec.email.contains.toLowerCase());
        }
        return false;
      });
      if (!matched) return false;
    }
    return true;
  };

  const hydrateAlumniRequest = (req: StoredAlumniRequest) => {
    const dept = req.departmentId
      ? departments.find((d) => d.id === req.departmentId) ?? null
      : null;
    const reviewer = req.reviewedById
      ? users.find((u) => u.id === req.reviewedById) ?? null
      : null;
    return {
      ...req,
      department: dept ? { id: dept.id, name: dept.name, slug: dept.slug } : null,
      reviewedBy: reviewer
        ? {
            id: reviewer.id,
            name: reviewer.name,
            role: reviewer.role,
          }
        : null,
    };
  };

  const prismaObj = {
    user: {
      findUnique: async (args: {
        where: Record<string, unknown>;
        select?: Record<string, unknown>;
      }) => {
        const found = users.find((u) => matchesUserWhere(u, args.where));
        return found ? projectUser(found, args.select, alumniRequests) : null;
      },
      findMany: async (args: {
        where?: Record<string, unknown>;
        skip?: number;
        take?: number;
        select?: Record<string, unknown>;
      }) => {
        const filtered = users
          .filter((u) => matchesUserWhere(u, args.where))
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        const start = args.skip ?? 0;
        const end = args.take !== undefined ? start + args.take : undefined;
        return filtered
          .slice(start, end)
          .map((u) => projectUser(u, args.select, alumniRequests));
      },
      count: async (args: { where?: Record<string, unknown> } = {}) => {
        return users.filter((u) => matchesUserWhere(u, args.where)).length;
      },
      create: async (args: {
        data: {
          name: string;
          email: string;
          password: string;
          role?: "student" | "moderator" | "admin";
          emailVerifiedAt?: Date | null;
          backupEmail?: string | null;
          isAlumnus?: boolean;
          graduationYear?: number | null;
        };
        select?: Record<string, unknown>;
      }) => {
        if (users.some((u) => u.email === args.data.email)) {
          const err = new Error("Unique constraint failed") as Error & {
            code: string;
          };
          err.code = "P2002";
          throw err;
        }
        const created: StoredUser = {
          id: crypto.randomUUID(),
          name: args.data.name,
          email: args.data.email,
          role: args.data.role ?? "student",
          password: args.data.password,
          emailVerifiedAt: args.data.emailVerifiedAt ?? null,
          backupEmail: args.data.backupEmail ?? null,
          isAlumnus: args.data.isAlumnus ?? false,
          graduationYear: args.data.graduationYear ?? null,
          createdAt: new Date(),
          moderatorScopes: [],
        };
        users.push(created);
        return projectUser(created, args.select, alumniRequests);
      },
      update: async (args: {
        where: { id: string };
        data: Partial<StoredUser>;
        select?: Record<string, unknown>;
      }) => {
        const user = users.find((u) => u.id === args.where.id);
        if (!user) throw new Error("User not found");
        Object.assign(user, args.data);
        return projectUser(user, args.select, alumniRequests);
      },
    },
    emailVerificationCode: {
      create: async (args: {
        data: {
          userId: string;
          codeHash: string;
          expiresAt: Date;
          attempts?: number;
          consumedAt?: Date | null;
          createdAt?: Date;
        };
      }) => {
        const row: StoredCode = {
          id: crypto.randomUUID(),
          userId: args.data.userId,
          codeHash: args.data.codeHash,
          expiresAt: args.data.expiresAt,
          attempts: args.data.attempts ?? 0,
          consumedAt: args.data.consumedAt ?? null,
          createdAt: args.data.createdAt ?? new Date(),
        };
        codes.push(row);
        return { ...row };
      },
      findFirst: async (args: {
        where: { userId?: string; consumedAt?: null };
        orderBy?: { createdAt?: "asc" | "desc" };
      }) => {
        const matches = codes.filter((c) => {
          if (args.where.userId && c.userId !== args.where.userId) return false;
          if (args.where.consumedAt === null && c.consumedAt !== null) return false;
          return true;
        });
        matches.sort((a, b) =>
          args.orderBy?.createdAt === "asc"
            ? a.createdAt.getTime() - b.createdAt.getTime()
            : b.createdAt.getTime() - a.createdAt.getTime()
        );
        return matches[0] ? { ...matches[0] } : null;
      },
      update: async (args: {
        where: { id: string };
        data: { attempts?: { increment: number }; consumedAt?: Date | null };
      }) => {
        const row = codes.find((c) => c.id === args.where.id);
        if (!row) throw new Error("Code not found");
        if (args.data.attempts?.increment) {
          row.attempts += args.data.attempts.increment;
        }
        if (args.data.consumedAt !== undefined) {
          row.consumedAt = args.data.consumedAt;
        }
        return { ...row };
      },
      findUnique: async (args: { where: { id: string } }) => {
        const row = codes.find((c) => c.id === args.where.id);
        return row ? { ...row } : null;
      },
      updateMany: async (args: {
        where: {
          id?: string;
          userId?: string;
          consumedAt?: null;
          attempts?: { lt?: number };
        };
        data: { consumedAt?: Date | null; attempts?: { increment: number } };
      }) => {
        let count = 0;
        for (const row of codes) {
          if (args.where.id && row.id !== args.where.id) continue;
          if (args.where.userId && row.userId !== args.where.userId) continue;
          if (args.where.consumedAt === null && row.consumedAt !== null) continue;
          if (
            args.where.attempts?.lt !== undefined &&
            !(row.attempts < args.where.attempts.lt)
          ) {
            continue;
          }
          if (args.data.consumedAt !== undefined) {
            row.consumedAt = args.data.consumedAt;
          }
          if (args.data.attempts?.increment) {
            row.attempts += args.data.attempts.increment;
          }
          count++;
        }
        return { count };
      },
    },
    department: {
      findUnique: async (args: { where: { id: string } }) => {
        return departments.find((d) => d.id === args.where.id) ?? null;
      },
    },
    alumniRequest: {
      create: async (args: {
        data: {
          userId: string | null;
          name: string;
          email: string;
          graduationYear: number;
          departmentId: string | null;
          note: string | null;
          status: "pending" | "approved" | "rejected";
        };
      }) => {
        const row: StoredAlumniRequest = {
          id: crypto.randomUUID(),
          userId: args.data.userId,
          name: args.data.name,
          email: args.data.email,
          graduationYear: args.data.graduationYear,
          departmentId: args.data.departmentId,
          note: args.data.note,
          status: args.data.status,
          reviewedById: null,
          reviewNote: null,
          reviewedAt: null,
          createdAt: new Date(),
        };
        alumniRequests.push(row);
        return hydrateAlumniRequest(row);
      },
      findUnique: async (args: { where: { id: string } }) => {
        const row = alumniRequests.find((r) => r.id === args.where.id);
        return row ? hydrateAlumniRequest(row) : null;
      },
      findMany: async (args: {
        where?: { status?: "pending" | "approved" | "rejected" };
      }) => {
        return alumniRequests
          .filter((r) => (!args.where?.status ? true : r.status === args.where.status))
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .map(hydrateAlumniRequest);
      },
      update: async (args: {
        where: { id: string };
        data: Partial<StoredAlumniRequest>;
      }) => {
        const row = alumniRequests.find((r) => r.id === args.where.id);
        if (!row) throw new Error("Alumni request not found");
        Object.assign(row, args.data);
        return hydrateAlumniRequest(row);
      },
      updateMany: async (args: {
        where: { id?: string; status?: "pending" | "approved" | "rejected" };
        data: Partial<StoredAlumniRequest>;
      }) => {
        let count = 0;
        for (const row of alumniRequests) {
          if (args.where.id && row.id !== args.where.id) continue;
          if (args.where.status && row.status !== args.where.status) continue;
          Object.assign(row, args.data);
          count++;
        }
        return { count };
      },
    },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
      return fn(prismaObj);
    },
  };

  return {
    prisma: prismaObj as unknown as PrismaClient,
    users,
    codes,
    departments,
    alumniRequests,
  };
}

function buildTestApp(options: {
  prisma: PrismaClient;
  email?: { sendEmail: (msg: EmailMessage) => Promise<void> };
  studentEmailDomains?: string[];
}) {
  const app = express();
  app.use(express.json());
  const authMiddleware = createAuthMiddleware(() => TEST_SECRET);

  app.use(
    "/api/auth",
    createAuthRouter({
      getPrisma: () => options.prisma,
      getJwtSecret: () => TEST_SECRET,
      authMiddleware,
      email: options.email,
      studentEmailDomains: options.studentEmailDomains,
    })
  );
  app.use(
    "/api/users",
    createUserRouter({
      getPrisma: () => options.prisma,
      authMiddleware,
    })
  );
  app.use(
    "/api/admin/users",
    createAdminUsersRouter({
      prisma: options.prisma,
      jwtSecret: TEST_SECRET,
    })
  );
  app.use(
    "/api/alumni-requests",
    createAlumniRouter({
      prisma: options.prisma,
      email: options.email,
      jwtSecret: TEST_SECRET,
    })
  );
  app.use(errorHandler);
  return app;
}

describe("Brevo HTTP v3 email adapter", () => {
  it("posts exact headers and JSON payload to Brevo v3 API", async () => {
    let capturedUrl = "";
    let capturedInit: RequestInit | undefined;

    const adapter = createBrevoEmailAdapter({
      apiKey: "super-secret-brevo-key",
      senderEmail: "no-reply@camparc.me",
      senderName: "CampArc",
      fetchFn: async (url, init) => {
        capturedUrl = String(url);
        capturedInit = init;
        return new Response(JSON.stringify({ messageId: "<abc@brevo>" }), {
          status: 201,
          headers: { "content-type": "application/json" },
        });
      },
    });

    await adapter.sendEmail({
      to: "student@aau.edu.et",
      subject: "Verify",
      htmlContent: "<p>123456</p>",
      textContent: "123456",
    });

    assert.equal(capturedUrl, "https://api.brevo.com/v3/smtp/email");
    assert.equal(capturedInit?.method, "POST");
    assert.deepEqual(capturedInit?.headers, {
      accept: "application/json",
      "content-type": "application/json",
      "api-key": "super-secret-brevo-key",
    });
    assert.deepEqual(JSON.parse(String(capturedInit?.body)), {
      sender: { name: "CampArc", email: "no-reply@camparc.me" },
      to: [{ email: "student@aau.edu.et" }],
      subject: "Verify",
      htmlContent: "<p>123456</p>",
      textContent: "123456",
    });
  });

  it("throws a descriptive error on non-2xx without leaking apiKey", async () => {
    const secretKey = "xkeysib-never-leak-this-value";
    const adapter = createBrevoEmailAdapter({
      apiKey: secretKey,
      senderEmail: "no-reply@camparc.me",
      senderName: "CampArc",
      fetchFn: async () =>
        new Response(`unauthorized for key ${secretKey}`, { status: 401 }),
    });

    await assert.rejects(
      () =>
        adapter.sendEmail({
          to: "student@aau.edu.et",
          subject: "Verify",
          htmlContent: "<p>123456</p>",
        }),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.match(err.message, /401/);
        assert.equal(err.message.includes(secretKey), false);
        return true;
      }
    );
  });

  it("builds HTML-escaped verification email content", () => {
    const email = buildVerificationEmail({
      name: "<Ada>",
      code: "042199",
      expiresMinutes: CODE_EXPIRY_MINUTES,
    });
    assert.match(email.subject, /CampArc/i);
    assert.match(email.htmlContent, /&lt;Ada&gt;/);
    assert.match(email.htmlContent, /042199/);
    assert.match(email.textContent, /042199/);
    assert.match(email.textContent, new RegExp(String(CODE_EXPIRY_MINUTES)));
  });
});

describe("Resend HTTP email adapter", () => {
  it("posts exact headers and JSON payload to Resend API", async () => {
    let capturedUrl = "";
    let capturedInit: RequestInit | undefined;

    const adapter = createResendEmailAdapter({
      apiKey: "re_test_secret_key",
      senderEmail: "no-reply@camparc.me",
      senderName: "CampArc",
      fetchFn: async (url, init) => {
        capturedUrl = String(url);
        capturedInit = init;
        return new Response(JSON.stringify({ id: "email-123" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    });

    await adapter.sendEmail({
      to: "student@aau.edu.et",
      subject: "Verify",
      htmlContent: "<p>123456</p>",
      textContent: "123456",
    });

    assert.equal(capturedUrl, "https://api.resend.com/emails");
    assert.equal(capturedInit?.method, "POST");
    assert.deepEqual(capturedInit?.headers, {
      accept: "application/json",
      "content-type": "application/json",
      authorization: "Bearer re_test_secret_key",
    });
    assert.deepEqual(JSON.parse(String(capturedInit?.body)), {
      from: "CampArc <no-reply@camparc.me>",
      to: ["student@aau.edu.et"],
      subject: "Verify",
      html: "<p>123456</p>",
      text: "123456",
    });
  });

  it("throws a descriptive error on non-2xx without leaking apiKey", async () => {
    const secretKey = "re_never_leak_this_value";
    const adapter = createResendEmailAdapter({
      apiKey: secretKey,
      senderEmail: "no-reply@camparc.me",
      senderName: "CampArc",
      fetchFn: async () =>
        new Response(`unauthorized for key ${secretKey}`, { status: 403 }),
    });

    await assert.rejects(
      () =>
        adapter.sendEmail({
          to: "student@aau.edu.et",
          subject: "Verify",
          htmlContent: "<p>123456</p>",
        }),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.match(err.message, /403/);
        assert.equal(err.message.includes(secretKey), false);
        return true;
      }
    );
  });
});

describe("Gmail API HTTPS email adapter", () => {
  it("exchanges refresh token once, caches access token, and sends base64url MIME email", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    let tokenFetches = 0;

    const adapter = createGmailApiEmailAdapter({
      clientId: "cid.apps.googleusercontent.com",
      clientSecret: "secret-client-val",
      refreshToken: "refresh-token-val",
      senderEmail: "camparc.app@gmail.com",
      senderName: "CampArc",
      fetchFn: async (url, init) => {
        const urlStr = String(url);
        calls.push({ url: urlStr, init });
        if (urlStr === "https://oauth2.googleapis.com/token") {
          tokenFetches += 1;
          return new Response(
            JSON.stringify({ access_token: "ya29.test-token", expires_in: 3600 }),
            { status: 200, headers: { "content-type": "application/json" } }
          );
        }
        return new Response(JSON.stringify({ id: "gmail-msg-1" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    });

    await adapter.sendEmail({
      to: "student@aau.edu.et",
      subject: "Verify\r\nBcc: evil@example.com",
      htmlContent: "<p>654321</p>",
      textContent: "654321",
    });
    await adapter.sendEmail({
      to: "student2@aau.edu.et",
      subject: "Second email",
      htmlContent: "<p>111111</p>",
    });

    assert.equal(tokenFetches, 1);
    assert.equal(calls.length, 3);
    assert.equal(calls[0]?.url, "https://oauth2.googleapis.com/token");
    assert.equal(
      calls[1]?.url,
      "https://gmail.googleapis.com/gmail/v1/users/me/messages/send"
    );
    const sendBody = JSON.parse(String(calls[1]?.init?.body)) as { raw: string };
    const decodedMime = Buffer.from(sendBody.raw, "base64url").toString("utf8");
    assert.match(decodedMime, /From: CampArc <camparc\.app@gmail\.com>/);
    assert.match(decodedMime, /To: student@aau\.edu\.et/);
    assert.equal(decodedMime.includes("\r\nBcc:"), false);
    assert.match(decodedMime, /multipart\/alternative/);
  });

  it("redacts clientSecret, refreshToken, and accessToken on failure", async () => {
    const adapter = createGmailApiEmailAdapter({
      clientId: "cid",
      clientSecret: "ultra-secret-cs",
      refreshToken: "ultra-secret-rt",
      senderEmail: "camparc.app@gmail.com",
      senderName: "CampArc",
      fetchFn: async () =>
        new Response("bad token ultra-secret-cs ultra-secret-rt", { status: 400 }),
    });

    await assert.rejects(
      () =>
        adapter.sendEmail({
          to: "student@aau.edu.et",
          subject: "Verify",
          htmlContent: "<p>1</p>",
        }),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.match(err.message, /400/);
        assert.equal(err.message.includes("ultra-secret-cs"), false);
        assert.equal(err.message.includes("ultra-secret-rt"), false);
        return true;
      }
    );
  });
});

describe("Manual email adapter", () => {
  it("disables outbound delivery and never logs verification codes", async () => {
    const adapter = createManualEmailAdapter();
    assert.equal(adapter.enabled, false);

    const logged: unknown[][] = [];
    const originalLog = console.log;
    console.log = (...args: unknown[]) => {
      logged.push(args);
    };
    try {
      await adapter.sendEmail({
        to: "student@aau.edu.et",
        subject: "Verify",
        htmlContent: "<p>999888</p>",
        textContent: "999888",
      });
    } finally {
      console.log = originalLog;
    }

    assert.equal(logged.length, 0);
  });
});

describe("verificationCode utilities", () => {
  it("generates 6-digit codes, hashes with HMAC-SHA256, and verifies constant-time", () => {
    for (let i = 0; i < 20; i++) {
      const code = generateVerificationCode();
      assert.match(code, /^\d{6}$/);
    }

    const code = "007421";
    const hash = hashVerificationCode(code, TEST_SECRET);
    assert.match(hash, /^[0-9a-f]{64}$/);
    assert.notEqual(hash, code);
    assert.equal(hash, hashVerificationCode(code, TEST_SECRET));
    assert.notEqual(hash, hashVerificationCode(code, "different-secret"));

    assert.equal(verifyCodeHash(code, hash, TEST_SECRET), true);
    assert.equal(verifyCodeHash("007422", hash, TEST_SECRET), false);
    assert.equal(verifyCodeHash(code, hash, "different-secret"), false);
    assert.equal(verifyCodeHash(code, "short", TEST_SECRET), false);
    assert.equal(verifyCodeHash(code, "", TEST_SECRET), false);
  });
});

describe("Auth verification & domain rules routes", () => {
  it("enforces STUDENT_EMAIL_DOMAINS, sends hashed 6-digit code, and handles email failures", async () => {
    const fake = createFakePrisma();
    const sent: EmailMessage[] = [];
    let shouldFailSend = false;

    const app = buildTestApp({
      prisma: fake.prisma,
      studentEmailDomains: ["aau.edu.et"],
      email: {
        async sendEmail(msg) {
          if (shouldFailSend) throw new Error("Brevo down");
          sent.push(msg);
        },
      },
    });

    await withServer(app, async (baseUrl) => {
      // Disallowed domain
      const badDomainRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Grad",
          email: "grad@gmail.com",
          password: "password123",
        }),
      });
      assert.equal(badDomainRes.status, 400);
      const badDomainJson = (await badDomainRes.json()) as { message: string };
      assert.match(badDomainJson.message, /university email/i);
      assert.match(badDomainJson.message, /Alumni Request/i);

      // Invalid backup email
      const badBackupRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Student",
          email: "ada@cs.aau.edu.et",
          password: "password123",
          backupEmail: "not-an-email",
        }),
      });
      assert.equal(badBackupRes.status, 400);

      // Valid university subdomain
      const okRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Ada Lovelace",
          email: "Ada@cs.aau.edu.et",
          password: "password123",
          backupEmail: "ada.personal@gmail.com",
        }),
      });
      assert.equal(okRes.status, 201);
      const okJson = (await okRes.json()) as {
        success: boolean;
        data: {
          token: string;
          emailSent: boolean;
          user: Record<string, unknown>;
        };
      };
      assert.equal(okJson.success, true);
      assert.equal(okJson.data.emailSent, true);
      assert.equal(okJson.data.user.email, "ada@cs.aau.edu.et");
      assert.equal(okJson.data.user.backupEmail, "ada.personal@gmail.com");
      assert.equal(okJson.data.user.emailVerifiedAt, null);
      assert.equal("password" in okJson.data.user, false);
      assert.ok(okJson.data.token);

      assert.equal(sent.length, 1);
      const match = /\b(\d{6})\b/.exec(sent[0].textContent ?? "");
      assert.ok(match);
      const plainCode = match[1];
      assert.equal(fake.codes.length, 1);
      assert.notEqual(fake.codes[0].codeHash, plainCode);
      assert.equal(
        verifyCodeHash(plainCode, fake.codes[0].codeHash, TEST_SECRET),
        true
      );

      // Email adapter failure still returns 201 with emailSent: false
      shouldFailSend = true;
      const failMailRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Grace Hopper",
          email: "grace@aau.edu.et",
          password: "password123",
        }),
      });
      assert.equal(failMailRes.status, 201);
      const failMailJson = (await failMailRes.json()) as {
        data: { emailSent: boolean };
      };
      assert.equal(failMailJson.data.emailSent, false);
    });
  });

  it("verifies code, decrements attempts, locks out on 5 tries, rejects expired, and enforces resend cooldown", async () => {
    const fake = createFakePrisma();
    const sent: EmailMessage[] = [];
    const app = buildTestApp({
      prisma: fake.prisma,
      studentEmailDomains: ["aau.edu.et"],
      email: {
        async sendEmail(msg) {
          sent.push(msg);
        },
      },
    });

    await withServer(app, async (baseUrl) => {
      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Student One",
          email: "one@aau.edu.et",
          password: "password123",
        }),
      });
      const regJson = (await regRes.json()) as {
        data: { token: string; user: { id: string } };
      };
      const token = regJson.data.token;
      const firstCode = /\b(\d{6})\b/.exec(sent[0].textContent ?? "")![1];
      const wrongCode = firstCode === "000000" ? "111111" : "000000";

      // First 4 wrong attempts -> 400 with remaining attempts
      for (let attempt = 1; attempt < MAX_CODE_ATTEMPTS; attempt++) {
        const res = await fetch(`${baseUrl}/api/auth/verify-email`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ code: wrongCode }),
        });
        assert.equal(res.status, 400);
        const json = (await res.json()) as { remainingAttempts: number };
        assert.equal(json.remainingAttempts, MAX_CODE_ATTEMPTS - attempt);
      }

      // 5th wrong attempt -> 429 lockout
      const fifthRes = await fetch(`${baseUrl}/api/auth/verify-email`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ code: wrongCode }),
      });
      assert.equal(fifthRes.status, 429);

      // Even correct code is blocked after lockout
      const lockedRes = await fetch(`${baseUrl}/api/auth/verify-email`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ code: firstCode }),
      });
      assert.equal(lockedRes.status, 429);

      // Resend inside cooldown -> 429 with retryAfterSeconds
      const cooldownRes = await fetch(`${baseUrl}/api/auth/resend-verification`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(cooldownRes.status, 429);
      const cooldownJson = (await cooldownRes.json()) as {
        retryAfterSeconds: number;
      };
      assert.ok(cooldownJson.retryAfterSeconds >= 1);
      assert.ok(cooldownJson.retryAfterSeconds <= RESEND_COOLDOWN_SECONDS);

      // Age the code past cooldown and resend
      fake.codes[0].createdAt = new Date(
        Date.now() - (RESEND_COOLDOWN_SECONDS + 5) * 1000
      );
      const resendRes = await fetch(`${baseUrl}/api/auth/resend-verification`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(resendRes.status, 200);
      assert.ok(fake.codes[0].consumedAt !== null);
      const secondCode = /\b(\d{6})\b/.exec(sent[1].textContent ?? "")![1];

      // Expired code -> 400
      fake.codes[1].expiresAt = new Date(Date.now() - 1000);
      const expiredRes = await fetch(`${baseUrl}/api/auth/verify-email`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ code: secondCode }),
      });
      assert.equal(expiredRes.status, 400);

      // Restore expiry and verify
      fake.codes[1].expiresAt = new Date(Date.now() + 60_000);
      const verifyOkRes = await fetch(`${baseUrl}/api/auth/verify-email`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ code: secondCode }),
      });
      assert.equal(verifyOkRes.status, 200);
      const verifyOkJson = (await verifyOkRes.json()) as {
        data: { user: { emailVerifiedAt: string | null } };
      };
      assert.ok(verifyOkJson.data.user.emailVerifiedAt);
      assert.ok(fake.codes[1].consumedAt !== null);

      // Re-verifying already verified account is 200
      const repeatRes = await fetch(`${baseUrl}/api/auth/verify-email`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ code: secondCode }),
      });
      assert.equal(repeatRes.status, 200);
    });
  });

  it("atomically guards verify-email against concurrent attempts past MAX_CODE_ATTEMPTS", async () => {
    const fake = createFakePrisma();
    const sent: EmailMessage[] = [];
    const app = buildTestApp({
      prisma: fake.prisma,
      studentEmailDomains: ["aau.edu.et"],
      email: {
        async sendEmail(msg) {
          sent.push(msg);
        },
      },
    });

    await withServer(app, async (baseUrl) => {
      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Race Tester",
          email: "race@aau.edu.et",
          password: "password123",
        }),
      });
      const regJson = (await regRes.json()) as { data: { token: string } };
      const token = regJson.data.token;
      const realCode = /\b(\d{6})\b/.exec(sent[0].textContent ?? "")![1];
      const wrongCode = realCode === "000000" ? "111111" : "000000";

      const responses = await Promise.all(
        Array.from({ length: 8 }, () =>
          fetch(`${baseUrl}/api/auth/verify-email`, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ code: wrongCode }),
          })
        )
      );
      const statuses = responses.map((r) => r.status);
      assert.equal(statuses.filter((s) => s === 400).length, MAX_CODE_ATTEMPTS - 1);
      assert.equal(
        statuses.filter((s) => s === 429).length,
        8 - (MAX_CODE_ATTEMPTS - 1)
      );
      assert.equal(fake.codes[0].attempts, MAX_CODE_ATTEMPTS);
    });
  });

  it("returns moderatorScopes on login and GET /api/users/me without password", async () => {
    const fake = createFakePrisma();
    const passwordHash = await bcrypt.hash("password123", 4);
    const modId = crypto.randomUUID();
    fake.users.push({
      id: modId,
      name: "CS Mod",
      email: "mod@aau.edu.et",
      role: "moderator",
      password: passwordHash,
      emailVerifiedAt: new Date(),
      backupEmail: null,
      isAlumnus: false,
      graduationYear: null,
      createdAt: new Date(),
      moderatorScopes: [
        {
          id: crypto.randomUUID(),
          departmentId: "dept-1",
          courseId: "course-1",
          createdAt: new Date(),
          department: { id: "dept-1", name: "Computer Science", slug: "computer-science" },
          course: { id: "course-1", code: "CSC101", title: "Intro to CS" },
        },
      ],
    });

    const app = buildTestApp({ prisma: fake.prisma });
    await withServer(app, async (baseUrl) => {
      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "mod@aau.edu.et", password: "password123" }),
      });
      assert.equal(loginRes.status, 200);
      const loginJson = (await loginRes.json()) as {
        data: {
          token: string;
          user: {
            role: string;
            moderatorScopes: Array<{
              department: { slug: string };
              course: { code: string };
            }>;
          };
        };
      };
      assert.equal("password" in loginJson.data.user, false);
      assert.equal(loginJson.data.user.role, "moderator");
      assert.equal(
        loginJson.data.user.moderatorScopes[0].department.slug,
        "computer-science"
      );
      assert.equal(loginJson.data.user.moderatorScopes[0].course.code, "CSC101");

      const meRes = await fetch(`${baseUrl}/api/users/me`, {
        headers: { Authorization: `Bearer ${loginJson.data.token}` },
      });
      assert.equal(meRes.status, 200);
      const meJson = (await meRes.json()) as {
        data: { moderatorScopes: Array<{ course: { code: string } }> };
      };
      assert.equal("password" in meJson.data, false);
      assert.equal(meJson.data.moderatorScopes[0].course.code, "CSC101");
    });
  });
});

describe("Admin users routes", () => {
  it("restricts to admin, filters list, and manually verifies users idempotently", async () => {
    const fake = createFakePrisma();
    const studentId = crypto.randomUUID();
    const adminId = crypto.randomUUID();
    const now = new Date();

    fake.users.push(
      {
        id: studentId,
        name: "Unverified Student",
        email: "unverified@aau.edu.et",
        role: "student",
        password: "hash",
        emailVerifiedAt: null,
        backupEmail: null,
        isAlumnus: false,
        graduationYear: null,
        createdAt: now,
        moderatorScopes: [],
      },
      {
        id: adminId,
        name: "Site Admin",
        email: "admin@aau.edu.et",
        role: "admin",
        password: "hash",
        emailVerifiedAt: now,
        backupEmail: null,
        isAlumnus: false,
        graduationYear: null,
        createdAt: now,
        moderatorScopes: [],
      }
    );
    fake.codes.push({
      id: crypto.randomUUID(),
      userId: studentId,
      codeHash: "abc",
      expiresAt: new Date(Date.now() + 60_000),
      attempts: 0,
      consumedAt: null,
      createdAt: now,
    });

    const studentToken = jwt.sign({ id: studentId, role: "student" }, TEST_SECRET);
    const adminToken = jwt.sign({ id: adminId, role: "admin" }, TEST_SECRET);

    const app = buildTestApp({ prisma: fake.prisma });
    await withServer(app, async (baseUrl) => {
      // Student forbidden
      const forbiddenList = await fetch(`${baseUrl}/api/admin/users`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert.equal(forbiddenList.status, 403);

      const forbiddenVerify = await fetch(
        `${baseUrl}/api/admin/users/${studentId}/verify`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${studentToken}` },
        }
      );
      assert.equal(forbiddenVerify.status, 403);

      // Add a pending alumni request for the student to test hasPendingAlumniRequest
      fake.alumniRequests.push({
        id: crypto.randomUUID(),
        userId: studentId,
        name: "Unverified Student",
        email: "unverified@aau.edu.et",
        graduationYear: 2022,
        departmentId: null,
        note: null,
        status: "pending",
        reviewedById: null,
        reviewNote: null,
        reviewedAt: null,
        createdAt: now,
      });

      // Admin filter unverified + search
      const listRes = await fetch(
        `${baseUrl}/api/admin/users?verified=false&search=unverified&page=1&limit=10`,
        { headers: { Authorization: `Bearer ${adminToken}` } }
      );
      assert.equal(listRes.status, 200);
      const listJson = (await listRes.json()) as {
        data: Array<{ id: string; hasPendingAlumniRequest: boolean }>;
        pagination: { total: number };
      };
      assert.equal(listJson.pagination.total, 1);
      assert.equal(listJson.data[0].id, studentId);
      assert.equal("password" in listJson.data[0], false);
      assert.equal("alumniRequests" in listJson.data[0], false);
      assert.equal(listJson.data[0].hasPendingAlumniRequest, true);

      // Admin list without pending alumni request returns false
      const adminListRes = await fetch(
        `${baseUrl}/api/admin/users?verified=true`,
        { headers: { Authorization: `Bearer ${adminToken}` } }
      );
      assert.equal(adminListRes.status, 200);
      const adminListJson = (await adminListRes.json()) as {
        data: Array<{ id: string; hasPendingAlumniRequest: boolean }>;
      };
      assert.equal(adminListJson.data[0].hasPendingAlumniRequest, false);
      assert.equal("alumniRequests" in adminListJson.data[0], false);

      // Invalid UUID
      const badIdRes = await fetch(`${baseUrl}/api/admin/users/not-a-uuid/verify`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(badIdRes.status, 400);

      // Manual verify
      const verifyRes = await fetch(
        `${baseUrl}/api/admin/users/${studentId}/verify`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${adminToken}` },
        }
      );
      assert.equal(verifyRes.status, 200);
      const verifyJson = (await verifyRes.json()) as {
        data: { emailVerifiedAt: string | null };
      };
      assert.ok(verifyJson.data.emailVerifiedAt);
      assert.ok(fake.codes[0].consumedAt !== null);

      // Idempotent second call
      const againRes = await fetch(
        `${baseUrl}/api/admin/users/${studentId}/verify`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${adminToken}` },
        }
      );
      assert.equal(againRes.status, 200);
    });
  });
});

describe("Alumni Request routes", () => {
  it("handles public submission, duplicate conflict, listing, approve, and reject", async () => {
    const fake = createFakePrisma();
    const sent: EmailMessage[] = [];
    const deptId = crypto.randomUUID();
    fake.departments.push({
      id: deptId,
      name: "Computer Science",
      slug: "computer-science",
    });

    const studentToken = jwt.sign(
      { id: crypto.randomUUID(), role: "student" },
      TEST_SECRET
    );
    const modId = crypto.randomUUID();
    const modToken = jwt.sign({ id: modId, role: "moderator" }, TEST_SECRET);
    fake.users.push({
      id: modId,
      name: "CS Mod",
      email: "mod@aau.edu.et",
      role: "moderator",
      password: "hash",
      emailVerifiedAt: new Date(),
      backupEmail: null,
      isAlumnus: false,
      graduationYear: null,
      createdAt: new Date(),
      moderatorScopes: [],
    });

    const app = buildTestApp({
      prisma: fake.prisma,
      email: {
        async sendEmail(msg) {
          sent.push(msg);
        },
      },
    });

    await withServer(app, async (baseUrl) => {
      // Submit alumni request 1 (to approve)
      const submitRes = await fetch(`${baseUrl}/api/alumni-requests`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Alumnus One",
          email: "alum1@gmail.com",
          password: "password123",
          graduationYear: 2022,
          departmentId: deptId,
          note: "Graduated CS BSc",
        }),
      });
      assert.equal(submitRes.status, 201);
      const submitJson = (await submitRes.json()) as {
        data: {
          request: { id: string; status: string; department: { slug: string } };
          user: { id: string; isAlumnus: boolean; emailVerifiedAt: null };
        };
      };
      assert.equal(submitJson.data.request.status, "pending");
      assert.equal(submitJson.data.request.department.slug, "computer-science");
      assert.equal(submitJson.data.user.isAlumnus, true);
      assert.equal(submitJson.data.user.emailVerifiedAt, null);
      assert.equal("password" in submitJson.data.user, false);

      // Duplicate email -> 409
      const dupRes = await fetch(`${baseUrl}/api/alumni-requests`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Alumnus One",
          email: "alum1@gmail.com",
          password: "password123",
          graduationYear: 2022,
        }),
      });
      assert.equal(dupRes.status, 409);

      // Submit alumni request 2 (to reject)
      const submit2Res = await fetch(`${baseUrl}/api/alumni-requests`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Alumnus Two",
          email: "alum2@gmail.com",
          password: "password123",
          graduationYear: 2020,
        }),
      });
      assert.equal(submit2Res.status, 201);
      const submit2Json = (await submit2Res.json()) as {
        data: { request: { id: string }; user: { id: string } };
      };

      // Student cannot list queue
      const forbiddenList = await fetch(`${baseUrl}/api/alumni-requests`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert.equal(forbiddenList.status, 403);

      // Moderator lists pending queue
      const listRes = await fetch(
        `${baseUrl}/api/alumni-requests?status=pending`,
        { headers: { Authorization: `Bearer ${modToken}` } }
      );
      assert.equal(listRes.status, 200);
      const listJson = (await listRes.json()) as { data: unknown[] };
      assert.equal(listJson.data.length, 2);

      // Approve request 1
      const approveRes = await fetch(
        `${baseUrl}/api/alumni-requests/${submitJson.data.request.id}/approve`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            Authorization: `Bearer ${modToken}`,
          },
          body: JSON.stringify({ note: "Verified in grad list" }),
        }
      );
      assert.equal(approveRes.status, 200);
      const approveJson = (await approveRes.json()) as {
        data: { status: string; reviewedBy: Record<string, unknown> };
      };
      assert.equal(approveJson.data.status, "approved");
      assert.equal(approveJson.data.reviewedBy.id, modId);
      assert.equal("email" in approveJson.data.reviewedBy, false);

      const approvedUser = fake.users.find(
        (u) => u.id === submitJson.data.user.id
      )!;
      assert.ok(approvedUser.emailVerifiedAt !== null);
      assert.equal(approvedUser.isAlumnus, true);
      assert.equal(sent.length, 1);
      assert.equal(sent[0].to, "alum1@gmail.com");

      // Double approve -> 409
      const doubleApprove = await fetch(
        `${baseUrl}/api/alumni-requests/${submitJson.data.request.id}/approve`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${modToken}` },
        }
      );
      assert.equal(doubleApprove.status, 409);

      // Reject request 2
      const rejectRes = await fetch(
        `${baseUrl}/api/alumni-requests/${submit2Json.data.request.id}/reject`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            Authorization: `Bearer ${modToken}`,
          },
          body: JSON.stringify({ note: "Could not confirm graduation" }),
        }
      );
      assert.equal(rejectRes.status, 200);
      const rejectJson = (await rejectRes.json()) as {
        data: { status: string; reviewNote: string };
      };
      assert.equal(rejectJson.data.status, "rejected");
      assert.equal(rejectJson.data.reviewNote, "Could not confirm graduation");

      const rejectedUser = fake.users.find(
        (u) => u.id === submit2Json.data.user.id
      )!;
      assert.equal(rejectedUser.emailVerifiedAt, null);
    });
  });
});
