import { Router, type RequestHandler } from "express";
import { SAFE_USER_SELECT } from "../controller/auth.controller";
import type { PrismaClient } from "../db/prisma";

export interface UserRouterDeps {
  getPrisma: () => PrismaClient;
  authMiddleware: RequestHandler;
}

export function createUserRouter({
  getPrisma,
  authMiddleware,
}: UserRouterDeps): Router {
  const router = Router();

  router.get("/me", authMiddleware, async (req, res, next) => {
    try {
      if (!req.user) {
        res.status(401).json({ error: "Not authenticated" });
        return;
      }
      const userData = await getPrisma().user.findUnique({
        where: { id: req.user.id },
        select: SAFE_USER_SELECT,
      });
      if (!userData) {
        res.status(404).json({ error: "No user with this ID was found!" });
        return;
      }
      res.json({
        success: true,
        data: userData,
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
