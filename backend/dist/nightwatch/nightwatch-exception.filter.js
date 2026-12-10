var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
import { Catch, HttpException, } from '@nestjs/common';
import { NightWatchHttpException } from './types.js';
let NightWatchExceptionFilter = class NightWatchExceptionFilter {
    catch(exception, host) {
        const ctx = host.switchToHttp();
        const res = ctx.getResponse();
        if (exception instanceof NightWatchHttpException) {
            res.status(exception.status).json({ error: exception.code });
            return;
        }
        if (exception instanceof SyntaxError ||
            (typeof exception === 'object' &&
                exception !== null &&
                exception.type === 'entity.parse.failed')) {
            res.status(400).json({ error: 'MALFORMED_JSON' });
            return;
        }
        if (exception instanceof HttpException) {
            const status = exception.getStatus();
            const resp = exception.getResponse();
            const code = typeof resp === 'object' &&
                resp !== null &&
                typeof resp.error === 'string'
                ? resp.error
                : status === 400
                    ? 'MALFORMED_JSON'
                    : 'INTERNAL_ERROR';
            res.status(status).json({ error: code });
            return;
        }
        res.status(500).json({ error: 'INTERNAL_ERROR' });
    }
};
NightWatchExceptionFilter = __decorate([
    Catch()
], NightWatchExceptionFilter);
export { NightWatchExceptionFilter };
//# sourceMappingURL=nightwatch-exception.filter.js.map