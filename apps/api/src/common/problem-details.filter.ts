import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  codeForStatus,
  PROBLEM_CONTENT_TYPE,
  ProblemException,
  problemType,
  titleForStatus,
  type ProblemDetails,
} from './problem.js';

/** Body-parser errors carry an HTTP status and a type such as `entity.parse.failed`. */
interface ParserError {
  status?: number;
  statusCode?: number;
  type?: string;
}

const PARSER_CODES: Record<string, string> = {
  'entity.parse.failed': 'MALFORMED_JSON',
  'entity.too.large': 'PAYLOAD_TOO_LARGE',
  'encoding.unsupported': 'UNSUPPORTED_ENCODING',
};

/**
 * Turns every error into an RFC 9457 response. Unexpected errors are logged with their
 * stack but reported to the client as a generic 500 without internal details.
 */
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger('ProblemDetails');

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const req = http.getRequest<Request & { id?: string }>();
    const res = http.getResponse<Response>();
    const problem = this.toProblem(exception, req);

    if (problem.status >= 500) {
      this.logger.error({ err: exception, requestId: problem.requestId }, 'Unhandled error');
    }
    res.status(problem.status).type(PROBLEM_CONTENT_TYPE).send(JSON.stringify(problem));
  }

  private toProblem(exception: unknown, req: Request & { id?: string }): ProblemDetails {
    const base = { instance: req.originalUrl, ...(req.id ? { requestId: String(req.id) } : {}) };

    if (exception instanceof ProblemException) {
      return {
        type: problemType(exception.code),
        title: exception.title,
        status: exception.getStatus(),
        code: exception.code,
        ...(exception.detail ? { detail: exception.detail } : {}),
        ...(exception.errors ? { errors: exception.errors } : {}),
        ...base,
      };
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      // NestJS wraps body-parser failures in a BadRequestException and keeps the original
      // error (with its `type`, e.g. `entity.parse.failed`) as the cause.
      const parserType = (exception.cause as ParserError | undefined)?.type;
      const code = (parserType && PARSER_CODES[parserType]) ?? codeForStatus(status);
      return { type: problemType(code), title: titleForStatus(status), status, code, ...base };
    }

    // Body-parser errors that reach the filter unwrapped.
    const parser = exception as ParserError | null;
    const parserStatus = parser?.status ?? parser?.statusCode;
    if (parser?.type && parserStatus && parserStatus >= 400 && parserStatus < 500) {
      const code = PARSER_CODES[parser.type] ?? codeForStatus(parserStatus);
      return {
        type: problemType(code),
        title: titleForStatus(parserStatus),
        status: parserStatus,
        code,
        ...base,
      };
    }

    return {
      type: problemType('INTERNAL_ERROR'),
      title: titleForStatus(500),
      status: 500,
      code: 'INTERNAL_ERROR',
      ...base,
    };
  }
}
