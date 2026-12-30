import {
  Catch,
  HttpException,
  HttpStatus,
  type ArgumentsHost,
  type ExceptionFilter,
} from "@nestjs/common";
import type { Response } from "express";
import { ZodError } from "zod";
import {
  CircularDependencyError,
  EvidenceGateError,
  InvalidTransitionError,
  MarkdownCodecError,
  VaultPathError,
} from "@hivemd/core";
import { RepositoryBindingError } from "@hivemd/mcp-server";

@Catch()
export class DomainExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      res.status(status).json(
        typeof body === "string"
          ? { error: exception.name, message: body }
          : body
      );
      return;
    }

    if (exception instanceof EvidenceGateError) {
      res.status(HttpStatus.UNPROCESSABLE_ENTITY).json({
        error: exception.name,
        message: exception.message,
        failures: exception.failures,
      });
      return;
    }

    if (
      exception instanceof InvalidTransitionError ||
      exception instanceof CircularDependencyError ||
      exception instanceof RepositoryBindingError
    ) {
      res.status(HttpStatus.CONFLICT).json({
        error: exception.name,
        message: exception.message,
      });
      return;
    }

    if (
      exception instanceof VaultPathError ||
      exception instanceof MarkdownCodecError
    ) {
      res.status(HttpStatus.BAD_REQUEST).json({
        error: exception.name,
        message: exception.message,
      });
      return;
    }

    if (exception instanceof ZodError) {
      res.status(HttpStatus.BAD_REQUEST).json({
        error: "ValidationError",
        message: exception.issues
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join("; "),
      });
      return;
    }

    if (
      exception instanceof Error &&
      exception.message.startsWith("Task not found")
    ) {
      res.status(HttpStatus.NOT_FOUND).json({
        error: "NotFoundError",
        message: exception.message,
      });
      return;
    }

    res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      error: "InternalServerError",
      message: "Unexpected server error",
    });
  }
}
