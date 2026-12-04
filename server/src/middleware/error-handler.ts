import type {
  ErrorRequestHandler,
  RequestHandler,
} from "express";
import { ZodError } from "zod";
import { AppError } from "../utils/app-error";

export const notFoundHandler: RequestHandler = (request, _response, next) => {
  next(new AppError(`Route ${request.method} ${request.originalUrl} not found`, 404));
};

export const errorHandler: ErrorRequestHandler = (
  error,
  _request,
  response,
  _next,
) => {
  if (error instanceof ZodError) {
    response.status(400).json({
      message: "Validation failed",
      issues: error.issues,
    });
    return;
  }

  if (error instanceof AppError) {
    response.status(error.statusCode).json({
      message: error.message,
    });
    return;
  }

  if (isPrismaKnownError(error)) {
    if (error.code === "P2023") {
      response.status(400).json({
        message: "Invalid identifier format",
      });
      return;
    }

    if (error.code === "P2002") {
      response.status(409).json({
        message: "Resource already exists",
      });
      return;
    }

    if (error.code === "P2025") {
      response.status(404).json({
        message: "Resource not found",
      });
      return;
    }
  }

  response.status(500).json({
    message: "Internal server error",
  });
};

function isPrismaKnownError(
  error: unknown,
): error is { name: string; code: string } {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    "code" in error &&
    (error as { name?: unknown }).name === "PrismaClientKnownRequestError" &&
    typeof (error as { code?: unknown }).code === "string"
  );
}
