import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
} from '@nestjs/common';
import type { Response } from 'express';
import { NightWatchHttpException } from './types.js';

@Catch()
export class NightWatchExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();

    if (exception instanceof NightWatchHttpException) {
      res.status(exception.status).json({ error: exception.code });
      return;
    }

    if (
      exception instanceof SyntaxError ||
      (typeof exception === 'object' &&
        exception !== null &&
        (exception as Record<string, unknown>).type === 'entity.parse.failed')
    ) {
      res.status(400).json({ error: 'MALFORMED_JSON' });
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const resp = exception.getResponse();
      const code =
        typeof resp === 'object' &&
        resp !== null &&
        typeof (resp as Record<string, unknown>).error === 'string'
          ? ((resp as Record<string, unknown>).error as string)
          : status === 400
            ? 'MALFORMED_JSON'
            : 'INTERNAL_ERROR';
      res.status(status).json({ error: code });
      return;
    }

    res.status(500).json({ error: 'INTERNAL_ERROR' });
  }
}
