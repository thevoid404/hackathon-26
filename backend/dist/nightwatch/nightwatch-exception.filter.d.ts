import { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
export declare class NightWatchExceptionFilter implements ExceptionFilter {
    catch(exception: unknown, host: ArgumentsHost): void;
}
