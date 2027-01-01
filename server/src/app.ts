import cors from "cors";
import express, { type Express } from "express";
import {
  createAiAdapterFromEnv,
  type AiAdapter,
} from "./adapters/ai";
import {
  createBrevoEmailAdapter,
  createConsoleEmailAdapter,
  createGmailApiEmailAdapter,
  createManualEmailAdapter,
  createResendEmailAdapter,
  type EmailAdapter,
} from "./adapters/email";
import {
  createCloudinaryStorage,
  type StorageAdapter,
} from "./adapters/storage";
import { env } from "./config/env";
import { getDefaultPrisma, type PrismaClient } from "./db/prisma";
import { createAuthMiddleware } from "./middleware/auth.middleware";
import errorHandler from "./middleware/errorHandler";
import notFound from "./middleware/notFound";
import { createAdminModeratorsRouter } from "./routes/adminModerators.routes";
import { createAdminUsersRouter } from "./routes/adminUsers.routes";
import { createAlumniRouter } from "./routes/alumni.routes";
import { createAuthRouter } from "./routes/auth.routes";
import { createCoursePostRouter } from "./routes/coursePost.routes";
import { createCourseRouter } from "./routes/course.routes";
import { createDepartmentRouter } from "./routes/department.routes";
import { createDiscussionRouter } from "./routes/discussion.routes";
import { createHealthRouter } from "./routes/health.routes";
import {
  createCourseIntelligenceRouter,
  createModerationIntelligenceRouter,
} from "./routes/intelligence.routes";
import {
  createModerationQueueRouter,
  createModerationResourceRouter,
} from "./routes/moderation.routes";
import { createProfileRouter } from "./routes/profile.routes";
import { createRatingRouter } from "./routes/rating.routes";
import { createReportRouter } from "./routes/report.routes";
import { createResourceRouter } from "./routes/resource.routes";
import { createSearchRouter } from "./routes/search.routes";
import { createTagRouter } from "./routes/tag.routes";
import { createUserRouter } from "./routes/user.routes";
import { createSmartUploadRouter } from "./services/smartUpload";

export interface AppDeps {
  prisma?: PrismaClient;
  storage?: StorageAdapter;
  email?: EmailAdapter;
  ai?: AiAdapter;
  dailyAiLimit?: number;
  detectPgvector?: () => Promise<boolean>;
  clientUrl?: string;
  jwtSecret?: string;
  studentEmailDomains?: string[];
}

let defaultStorage: StorageAdapter | null = null;

function getDefaultStorage(): StorageAdapter {
  if (!defaultStorage) {
    if (
      !env.cloudinaryCloudName ||
      !env.cloudinaryApiKey ||
      !env.cloudinaryApiSecret
    ) {
      throw new Error(
        "Cloudinary credentials are required when no custom StorageAdapter is injected."
      );
    }
    defaultStorage = createCloudinaryStorage({
      cloudName: env.cloudinaryCloudName,
      apiKey: env.cloudinaryApiKey,
      apiSecret: env.cloudinaryApiSecret,
    });
  }
  return defaultStorage;
}

function createLazyStorageAdapter(): StorageAdapter {
  return {
    uploadFile: (buffer, originalname, mimeType) =>
      getDefaultStorage().uploadFile(buffer, originalname, mimeType),
    deleteFile: (publicId) => getDefaultStorage().deleteFile(publicId),
  };
}

function createDefaultEmailAdapter(): EmailAdapter {
  if (env.emailMode === "manual" || env.emailMode === "disabled") {
    return createManualEmailAdapter();
  }
  if (
    env.gmailClientId &&
    env.gmailClientSecret &&
    env.gmailRefreshToken &&
    env.gmailSenderEmail
  ) {
    return createGmailApiEmailAdapter({
      clientId: env.gmailClientId,
      clientSecret: env.gmailClientSecret,
      refreshToken: env.gmailRefreshToken,
      senderEmail: env.gmailSenderEmail,
      senderName: env.gmailSenderName || "CampArc",
    });
  }
  if (env.resendApiKey && env.resendSenderEmail) {
    return createResendEmailAdapter({
      apiKey: env.resendApiKey,
      senderEmail: env.resendSenderEmail,
      senderName: env.resendSenderName || "CampArc",
    });
  }
  if (env.brevoApiKey && env.brevoSenderEmail) {
    return createBrevoEmailAdapter({
      apiKey: env.brevoApiKey,
      senderEmail: env.brevoSenderEmail,
      senderName: env.brevoSenderName || "CampArc",
    });
  }
  if (env.nodeEnv === "production") {
    throw new Error(
      "Configure GMAIL_CLIENT_ID/GMAIL_CLIENT_SECRET/GMAIL_REFRESH_TOKEN/GMAIL_SENDER_EMAIL (or RESEND_* or BREVO_*), or set EMAIL_MODE=manual in production to allow Admin manual verification without sending emails."
    );
  }
  return createConsoleEmailAdapter();
}

export function createApp(deps: AppDeps = {}): Express {
  const app = express();
  const resolvedClientUrl = deps.clientUrl ?? env.clientUrl;
  const prisma = deps.prisma ?? getDefaultPrisma();
  const getPrisma = () => prisma;
  const storageAdapter: StorageAdapter =
    deps.storage ?? createLazyStorageAdapter();
  const resolvedJwtSecret = deps.jwtSecret ?? env.jwtSecret;
  const getJwtSecret = () => resolvedJwtSecret;
  const emailAdapter: EmailAdapter = deps.email ?? createDefaultEmailAdapter();
  const aiAdapter: AiAdapter = deps.ai ?? createAiAdapterFromEnv();
  const dailyAiLimit = deps.dailyAiLimit ?? env.aiDailyLimitPerUser;
  const studentEmailDomains =
    deps.studentEmailDomains ?? env.studentEmailDomains;
  const authMiddleware = createAuthMiddleware(getJwtSecret);

  app.locals.email = emailAdapter;
  app.locals.ai = aiAdapter;

  app.disable("x-powered-by");
  app.use(
    cors({
      origin: resolvedClientUrl,
      credentials: true,
    })
  );
  app.use(express.json({ limit: "1mb" }));

  app.use("/health", createHealthRouter(getPrisma));
  app.use(
    "/api/auth",
    createAuthRouter({
      getPrisma,
      getJwtSecret,
      authMiddleware,
      email: emailAdapter,
      studentEmailDomains,
    })
  );
  app.use(
    "/api/users",
    createProfileRouter({ prisma, jwtSecret: resolvedJwtSecret })
  );
  app.use("/api/users", createUserRouter({ getPrisma, authMiddleware }));
  app.use(
    "/api/departments",
    createDepartmentRouter({ prisma, jwtSecret: resolvedJwtSecret })
  );
  app.use(
    "/api/courses",
    createCourseIntelligenceRouter({
      prisma,
      ai: aiAdapter,
      jwtSecret: resolvedJwtSecret,
      dailyLimit: dailyAiLimit,
      detectPgvector: deps.detectPgvector,
    })
  );
  app.use(
    "/api/courses",
    createCourseRouter({ prisma, jwtSecret: resolvedJwtSecret })
  );
  app.use("/api/search", createSearchRouter({ prisma }));
  app.use(
    "/api/resources/:id/ratings",
    createRatingRouter({ getPrisma, authMiddleware })
  );
  app.use(
    "/api/resources",
    createSmartUploadRouter({
      prisma,
      ai: aiAdapter,
      jwtSecret: resolvedJwtSecret,
      dailyLimit: dailyAiLimit,
    })
  );
  app.use(
    "/api/resources",
    createModerationResourceRouter({ prisma, jwtSecret: resolvedJwtSecret })
  );
  app.use(
    "/api/resources",
    createResourceRouter({
      prisma,
      storage: storageAdapter,
      jwtSecret: resolvedJwtSecret,
    })
  );
  app.use(
    "/api/moderation",
    createModerationIntelligenceRouter({
      prisma,
      jwtSecret: resolvedJwtSecret,
    })
  );
  app.use(
    "/api/moderation",
    createModerationQueueRouter({ prisma, jwtSecret: resolvedJwtSecret })
  );
  app.use(
    "/api/reports",
    createReportRouter({ prisma, jwtSecret: resolvedJwtSecret })
  );
  app.use(
    "/api",
    createDiscussionRouter({ prisma, jwtSecret: resolvedJwtSecret })
  );
  app.use(
    "/api",
    createCoursePostRouter({ prisma, jwtSecret: resolvedJwtSecret })
  );
  app.use("/api/tags", createTagRouter(getPrisma));
  app.use(
    "/api/alumni-requests",
    createAlumniRouter({
      prisma,
      email: emailAdapter,
      jwtSecret: resolvedJwtSecret,
    })
  );
  app.use(
    "/api/admin/users",
    createAdminUsersRouter({ prisma, jwtSecret: resolvedJwtSecret })
  );
  app.use(
    "/api/admin/moderators",
    createAdminModeratorsRouter({ prisma, jwtSecret: resolvedJwtSecret })
  );

  app.use(notFound);
  app.use(errorHandler);

  return app;
}

export const app: Express =
  env.isTest && !env.databaseUrl ? express() : createApp();
