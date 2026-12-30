import cors from "cors";
import express, { type Express } from "express";
import {
  createConsoleEmailAdapter,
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
import { createAuthRouter } from "./routes/auth.routes";
import { createCourseRouter } from "./routes/course.routes";
import { createHealthRouter } from "./routes/health.routes";
import { createRatingRouter } from "./routes/rating.routes";
import { createResourceRouter } from "./routes/resource.routes";
import { createTagRouter } from "./routes/tag.routes";
import { createUserRouter } from "./routes/user.routes";

export interface AppDeps {
  prisma?: PrismaClient;
  storage?: StorageAdapter;
  email?: EmailAdapter;
  clientUrl?: string;
  jwtSecret?: string;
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

export function createApp(deps: AppDeps = {}): Express {
  const app = express();
  const resolvedClientUrl = deps.clientUrl ?? env.clientUrl;
  const getPrisma = () => deps.prisma ?? getDefaultPrisma();
  const getStorage = () => deps.storage ?? getDefaultStorage();
  const getJwtSecret = () => deps.jwtSecret ?? env.jwtSecret;
  const emailAdapter: EmailAdapter = deps.email ?? createConsoleEmailAdapter();
  const authMiddleware = createAuthMiddleware(getJwtSecret);

  // Exposed for future routes/middleware needing transactional email.
  app.locals.email = emailAdapter;

  app.disable("x-powered-by");
  app.use(
    cors({
      origin: resolvedClientUrl,
      credentials: true,
    })
  );
  app.use(express.json({ limit: "1mb" }));

  app.use("/health", createHealthRouter(getPrisma));
  app.use("/api/courses", createCourseRouter({ getPrisma, authMiddleware }));
  app.use("/api/auth", createAuthRouter({ getPrisma, getJwtSecret }));
  app.use("/api/users", createUserRouter({ getPrisma, authMiddleware }));
  app.use(
    "/api/resources",
    createResourceRouter({ getPrisma, getStorage, authMiddleware })
  );
  app.use("/api/tags", createTagRouter(getPrisma));
  app.use(
    "/api/resources/:id/ratings",
    createRatingRouter({ getPrisma, authMiddleware })
  );

  app.use(notFound);
  app.use(errorHandler);

  return app;
}

export const app = createApp();
