import { Router } from "express";
import type { PrismaClient } from "../db/prisma";

export function createHealthRouter(getPrisma: () => PrismaClient): Router {
  const router = Router();

  router.get("/", async (_request, response, next) => {
    try {
      await getPrisma().$queryRaw`SELECT 1`;
      response.json({ status: "ok" });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
