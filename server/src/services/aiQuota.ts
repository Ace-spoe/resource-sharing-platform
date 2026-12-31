import type { Prisma } from "../../generated/prisma/client.ts";

export interface AiUsageRecord {
  userId: string;
  day: string;
  feature: string;
  count: number;
}

export interface AiQuotaClient {
  aiUsage: {
    upsert: (args: {
      where: {
        userId_day_feature: { userId: string; day: string; feature: string };
      };
      create: { userId: string; day: string; feature: string; count: number };
      update: Record<string, never>;
    }) => Promise<AiUsageRecord>;
    updateMany: (args: {
      where: {
        userId: string;
        day: string;
        feature: string;
        count: { lt: number } | { gt: number };
      };
      data: { count: { increment: number } | { decrement: number } };
    }) => Promise<{ count: number }>;
    findUnique: (args: {
      where: {
        userId_day_feature: { userId: string; day: string; feature: string };
      };
    }) => Promise<AiUsageRecord | null>;
  };
}

export interface AiCacheRecord {
  cacheKey: string;
  feature: string;
  courseId: string | null;
  contentVersion: string;
  response: Prisma.JsonValue;
  expiresAt: Date | null;
}

export interface AiCacheClient {
  aiCache: {
    findUnique: (args: {
      where: { cacheKey: string };
    }) => Promise<AiCacheRecord | null>;
    upsert: (args: {
      where: { cacheKey: string };
      create: {
        cacheKey: string;
        feature: string;
        courseId?: string | null;
        contentVersion: string;
        response: Prisma.InputJsonValue;
        expiresAt?: Date | null;
      };
      update: {
        feature: string;
        courseId?: string | null;
        contentVersion: string;
        response: Prisma.InputJsonValue;
        expiresAt?: Date | null;
      };
    }) => Promise<AiCacheRecord>;
  };
}

export interface AiQuotaCheckInput {
  userId: string;
  feature: string;
  limit: number;
  now?: Date;
  windowKey?: string;
}

export interface AiQuotaCheckResult {
  allowed: boolean;
  used: number;
  limit: number;
  remaining: number;
}

export function getUtcDayKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Computes a deterministic UTC bucket key for fixed-window durable rate limiting
 * inside the existing ai_usage table (zero extra schema migration).
 */
export function getUtcWindowKey(
  date: Date = new Date(),
  windowMs = 60_000
): string {
  const safeWindowMs = Math.max(1_000, Math.floor(windowMs));
  const bucketStart = Math.floor(date.getTime() / safeWindowMs) * safeWindowMs;
  return new Date(bucketStart).toISOString().slice(0, 19);
}

/**
 * Atomically checks and increments a user's daily AI quota for a feature.
 * Uses a conditional UPDATE (count < limit) so concurrent requests never exceed limit.
 */
export async function checkAndConsumeAiQuota(
  prisma: AiQuotaClient,
  input: AiQuotaCheckInput
): Promise<AiQuotaCheckResult> {
  const { userId, feature, limit, now = new Date(), windowKey } = input;
  if (limit <= 0) {
    return { allowed: false, used: 0, limit, remaining: 0 };
  }

  const day = windowKey ?? getUtcDayKey(now);
  const key = { userId_day_feature: { userId, day, feature } };

  await prisma.aiUsage.upsert({
    where: key,
    create: { userId, day, feature, count: 0 },
    update: {},
  });

  const incremented = await prisma.aiUsage.updateMany({
    where: {
      userId,
      day,
      feature,
      count: { lt: limit },
    },
    data: {
      count: { increment: 1 },
    },
  });

  const current = await prisma.aiUsage.findUnique({ where: key });
  const used = current?.count ?? 0;

  if (incremented.count === 1) {
    return {
      allowed: true,
      used,
      limit,
      remaining: Math.max(0, limit - used),
    };
  }

  return {
    allowed: false,
    used,
    limit,
    remaining: 0,
  };
}

export interface AiQuotaRefundInput {
  userId: string;
  feature: string;
  now?: Date;
}

/**
 * Safely decrements a user's daily AI quota for a feature (only when count > 0)
 * so AI errors or refusals never permanently burn quota.
 */
export async function refundAiQuota(
  prisma: AiQuotaClient,
  input: AiQuotaRefundInput
): Promise<void> {
  const { userId, feature, now = new Date() } = input;
  const day = getUtcDayKey(now);

  await prisma.aiUsage.updateMany({
    where: {
      userId,
      day,
      feature,
      count: { gt: 0 },
    },
    data: {
      count: { decrement: 1 },
    },
  });
}

export async function getRemainingAiQuota(
  prisma: AiQuotaClient,
  input: AiQuotaCheckInput
): Promise<number> {
  const { userId, feature, limit, now = new Date() } = input;
  if (limit <= 0) return 0;

  const day = getUtcDayKey(now);
  const record = await prisma.aiUsage.findUnique({
    where: { userId_day_feature: { userId, day, feature } },
  });
  return Math.max(0, limit - (record?.count ?? 0));
}

export async function readAiCache<T>(
  prisma: AiCacheClient,
  cacheKey: string,
  contentVersion: string,
  now: Date = new Date()
): Promise<T | null> {
  const entry = await prisma.aiCache.findUnique({ where: { cacheKey } });
  if (!entry) return null;
  if (entry.contentVersion !== contentVersion) return null;
  if (entry.expiresAt && entry.expiresAt.getTime() <= now.getTime()) {
    return null;
  }
  return entry.response as T;
}

export interface WriteAiCacheInput<T> {
  cacheKey: string;
  feature: string;
  courseId?: string | null;
  contentVersion: string;
  response: T;
  ttlMs?: number;
  now?: Date;
}

export async function writeAiCache<T extends Prisma.InputJsonValue>(
  prisma: AiCacheClient,
  input: WriteAiCacheInput<T>
): Promise<void> {
  const now = input.now ?? new Date();
  const expiresAt =
    typeof input.ttlMs === "number" && input.ttlMs > 0
      ? new Date(now.getTime() + input.ttlMs)
      : null;

  const data = {
    feature: input.feature,
    courseId: input.courseId ?? null,
    contentVersion: input.contentVersion,
    response: input.response,
    expiresAt,
  };

  await prisma.aiCache.upsert({
    where: { cacheKey: input.cacheKey },
    create: {
      cacheKey: input.cacheKey,
      ...data,
    },
    update: data,
  });
}
