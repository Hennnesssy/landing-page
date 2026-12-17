import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import { AppError, RateLimitError } from '../../domain/errors.js';

export interface ErrorBody {
  error: { code: string; message: string; fields?: Record<string, string> };
}

function zodFields(err: ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of err.issues) {
    const key = issue.code === 'unrecognized_keys' ? '_' : String(issue.path[0] ?? '_');
    fields[key] ??= issue.code === 'unrecognized_keys' ? 'Unknown field in request' : issue.message;
  }
  return fields;
}

export function registerErrorHandling(app: FastifyInstance): void {
  const send = (reply: FastifyReply, status: number, body: ErrorBody) => reply.status(status).send(body);

  app.setErrorHandler((err: FastifyError | Error, req: FastifyRequest, reply: FastifyReply) => {
    if (err instanceof AppError) {
      if (err instanceof RateLimitError) reply.header('Retry-After', String(Math.max(1, Math.ceil(err.retryAfterSec))));
      const fields = 'fields' in err ? (err.fields as Record<string, string> | undefined) : undefined;
      req.log.info({ code: err.code }, 'request rejected');
      return send(reply, err.httpStatus, { error: { code: err.code, message: err.publicMessage, ...(fields ? { fields } : {}) } });
    }

    if (err instanceof ZodError) {
      return send(reply, 400, { error: { code: 'VALIDATION_ERROR', message: 'Invalid request data', fields: zodFields(err) } });
    }

    const code = (err as FastifyError).code;
    switch (code) {
      case 'FST_ERR_CTP_BODY_TOO_LARGE':
        return send(reply, 413, { error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large' } });
      case 'FST_ERR_CTP_INVALID_MEDIA_TYPE':
        return send(reply, 415, { error: { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Content-Type must be application/json' } });
      case 'FST_ERR_CTP_EMPTY_JSON_BODY':
      case 'FST_ERR_CTP_INVALID_JSON_BODY':
      case 'FST_ERR_CTP_INVALID_CONTENT_LENGTH':
        return send(reply, 400, { error: { code: 'BAD_REQUEST', message: 'Malformed request body' } });
    }
    if (err instanceof SyntaxError) {
      return send(reply, 400, { error: { code: 'BAD_REQUEST', message: 'Malformed request body' } });
    }

    // Anything else: log details server-side only, never leak them to the client.
    req.log.error({ err: { type: err.name, message: err.message, stack: err.stack } }, 'unhandled error');
    return send(reply, 500, { error: { code: 'INTERNAL_ERROR', message: 'Something went wrong. Please try again later.' } });
  });

  app.setNotFoundHandler((_req, reply) => send(reply, 404, { error: { code: 'NOT_FOUND', message: 'Not found' } }));
}
