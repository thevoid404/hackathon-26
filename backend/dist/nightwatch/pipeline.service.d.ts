import { HttpResult, SessionState } from './types.js';
import { RuleCompilerService } from './rule-compiler.service.js';
import { FeaturesService } from './features.service.js';
import { RuleEngineService } from './rule-engine.service.js';
export declare class PipelineService {
    private readonly compiler;
    private readonly features;
    private readonly ruleEngine;
    constructor(compiler: RuleCompilerService, features: FeaturesService, ruleEngine: RuleEngineService);
    executeEvent(session: SessionState, event: Record<string, any>): Promise<HttpResult>;
    private executeNonMoneyEvent;
    private executeMoneyEvent;
    private recordHistory;
}
