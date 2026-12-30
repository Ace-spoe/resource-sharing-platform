import type { RequestHandler } from "express";

export function requireRole(role: string): RequestHandler {
  return (req, res, next) => {
    if (!req.user || req.user.role !== role) {
      res.status(403).json({ success: false, message: "Forbidden" });
      return;
    }
    next();
  };
}
