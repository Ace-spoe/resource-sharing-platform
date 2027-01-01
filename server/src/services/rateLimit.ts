import type { PrismaClient } from "../../generated/prisma/client.ts";
import { checkAndConsumeAiQuota, getUtcWindowKey } from "./aiQuota";

/**
 * Durable Postgres fixed-window rate limiter reusing the existing ai_usage table
 * (zero Redis, zero in-memory maps, survives free-tier restarts).
 */
export async function checkCommunityRateLimit(
  prisma: PrismaClient,
  userId: string,
  feature: "community_comment" | "community_post" | "community_report",
  limitPerMinute: number,
  now: Date = new Date()
): Promise<{ allowed: boolean; remaining: number; limit: number }> {
  const result = await checkAndConsumeAiQuota(prisma, {
    userId,
    feature,
    limit: limitPerMinute,
    now,
    windowKey: `rate:${getUtcWindowKey(now, 60_000)}`,
  });
  return {
    allowed: result.allowed,
    remaining: result.remaining,
    limit: result.limit,
  };
}
