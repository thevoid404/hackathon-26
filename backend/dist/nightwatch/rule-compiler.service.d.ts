import { CompiledRuleBody, CompiledRuleset, RawRuleset } from './types.js';
export declare class RuleCompilerService {
    private readonly logger;
    private readonly cache;
    private readonly inFlight;
    compileRuleset(raw: RawRuleset): Promise<CompiledRuleset>;
    private getFromCache;
    private setInCache;
    private fetchAndSettleBatch;
    private compileBatch;
    private compileChunk;
    private callOpenRouter;
    private stripMarkdownFences;
    validateCompiledRuleBody(obj: unknown): {
        ok: true;
        value: CompiledRuleBody;
    } | {
        ok: false;
        error: string;
    };
    private validateCondition;
    private isAllowedFactKeyword;
    private tryDeterministicFallback;
}
