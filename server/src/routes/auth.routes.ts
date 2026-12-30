import { Router } from "express";
import { login, register } from "../controller/auth.controller";
import type { PrismaClient } from "../db/prisma";

export interface AuthRouterDeps {
  getPrisma: () => PrismaClient;
  getJwtSecret: () => string;
}

export function createAuthRouter({
  getPrisma,
  getJwtSecret,
}: AuthRouterDeps): Router {
  const router = Router();

  router.post("/register", async (req, res, next) => {
    try {
      const { name, email, password } = (req.body ?? {}) as {
        name?: unknown;
        email?: unknown;
        password?: unknown;
      };

      if (
        typeof name !== "string" ||
        !name ||
        typeof email !== "string" ||
        !email ||
        typeof password !== "string" ||
        !password
      ) {
        res.status(400).json({
          success: false,
          message: "Name, email, and password are required",
        });
        return;
      }

      const safeUser = await register(name, email, password, getPrisma());
      res.status(201).json({ success: true, data: safeUser });
    } catch (error) {
      next(error);
    }
  });

  router.post("/login", async (req, res, next) => {
    try {
      const { email, password } = (req.body ?? {}) as {
        email?: unknown;
        password?: unknown;
      };

      if (
        typeof email !== "string" ||
        !email ||
        typeof password !== "string" ||
        !password
      ) {
        res.status(400).json({
          success: false,
          message: "Enter email and password",
        });
        return;
      }

      const { token, user } = await login(
        email,
        password,
        getPrisma(),
        getJwtSecret()
      );

      res.json({
        success: true,
        message: "Logged In Successfully!",
        data: { token, user },
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
