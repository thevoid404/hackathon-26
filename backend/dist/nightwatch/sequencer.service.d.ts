import { OnModuleDestroy } from '@nestjs/common';
import { HttpResult } from './types.js';
import { ValidationService } from './validation.service.js';
import { PipelineService } from './pipeline.service.js';
export declare class SequencerService implements OnModuleDestroy {
    private readonly validation;
    private readonly pipeline;
    private readonly sessions;
    constructor(validation: ValidationService, pipeline: PipelineService);
    onModuleDestroy(): void;
    handleDecide(parsed: unknown): Promise<HttpResult>;
    private createSession;
    private drainAndSchedule;
    private enqueueExecution;
    private scheduleSessionCleanup;
}
