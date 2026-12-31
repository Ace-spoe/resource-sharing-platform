import type { RequestHandler } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env";
import type { AuthUser } from "../types/express";
import { ROLES, type Role } from "../utils/validation";

function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

function isAuthUser(payload: unknown): payload is AuthUser {
  return (
    typeof payload === "object" &&
    payload !== null &&
    "id" in payload &&
    "role" in payload &&
    typeof (payload as { id: unknown }).id === "string" &&
    isRole((payload as { role: unknown }).role)
  );
}

export function createAuthMiddleware(getSecret: () => string): RequestHandler {
  return (req, res, next) => {
    const authHeader = req.headers.authorization ?? "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;

    if (!token) {
      res.status(401).json({ error: "Not authenticated" });
      return;
    }

    try {
      const secret = getSecret();
      if (!secret) {
        res.status(500).json({ error: "Server authentication is not configured" });
        return;
      }
      const decoded = jwt.verify(token, secret, { algorithms: ["HS256"] });
      if (!isAuthUser(decoded)) {
        res.status(401).json({ error: "Invalid or expired token" });
        return;
      }
      req.user = { id: decoded.id, role: decoded.role };
      next();
    } catch {
      res.status(401).json({ error: "Invalid or expired token" });
    }
  };
}

export const authMiddleware: RequestHandler = createAuthMiddleware(
  () => env.jwtSecret
);

export const adminMiddleware: RequestHandler = (req, res, next) => {
  if (!req.user) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }
  if (req.user.role !== "admin") {
    res.status(403).json({ error: "Not authorized" });
    return;
  }
  next();
};
