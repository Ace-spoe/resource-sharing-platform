import type { ErrorRequestHandler } from "express";
import multer from "multer";

interface AppLikeError {
  name?: string;
  message?: string;
  code?: string;
  status?: number;
}

const errorHandler: ErrorRequestHandler = (
  error: unknown,
  _request,
  response,
  _next
) => {
  if (error instanceof multer.MulterError) {
    if (error.code === "LIMIT_FILE_SIZE") {
      response.status(413).json({
        success: false,
        message: "File is too large. Maximum allowed size is 10MB.",
      });
      return;
    }
    response.status(400).json({
      success: false,
      message: "Invalid file upload",
    });
    return;
  }

  const err = (typeof error === "object" && error !== null
    ? error
    : {}) as AppLikeError;

  if (typeof err.message === "string" && err.message.includes("Invalid file type")) {
    response.status(400).json({ success: false, message: err.message });
    return;
  }

  if (err.code === "P2002") {
    response.status(409).json({ success: false, message: "Already exists" });
    return;
  }
  if (err.code === "P2003") {
    response.status(400).json({
      success: false,
      message: "A referenced record does not exist (check courseId)",
    });
    return;
  }
  if (err.code === "P2023") {
    response.status(400).json({ success: false, message: "Invalid id format" });
    return;
  }
  if (err.code === "P2025") {
    response.status(404).json({ success: false, message: "Record not found" });
    return;
  }
  if (err.name === "PrismaClientValidationError") {
    response.status(400).json({ success: false, message: "Invalid input" });
    return;
  }
  if (typeof err.status === "number") {
    response.status(err.status).json({
      success: false,
      message: err.message ?? "Request failed",
    });
    return;
  }

  console.error(error);
  response.status(500).json({ success: false, message: "Internal server error" });
};

export default errorHandler;
