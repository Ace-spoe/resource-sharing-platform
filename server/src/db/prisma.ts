import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { PrismaClient } from "../../generated/prisma/client.ts";
import { env } from "../config/env";

export type { PrismaClient } from "../../generated/prisma/client.ts";

let defaultPrisma: PrismaClient | null = null;

export function createPrismaClient(connectionString: string): PrismaClient {
  const pool = new Pool({
    connectionString,
    max: 10,
  });
  const adapter = new PrismaPg(pool, { disposeExternalPool: true });
  return new PrismaClient({ adapter });
}

export function getDefaultPrisma(): PrismaClient {
  if (!defaultPrisma) {
    if (!env.databaseUrl) {
      throw new Error("DATABASE_URL is required to initialize Prisma.");
    }
    defaultPrisma = createPrismaClient(env.databaseUrl);
  }
  return defaultPrisma;
}
