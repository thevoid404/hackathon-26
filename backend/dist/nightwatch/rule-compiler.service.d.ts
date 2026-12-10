import { CompiledRuleBody, CompiledRuleset, RawRuleset } from './types.js';
export declare class RuleCompilerService {
    private readonly logger;
    private readonly cache;
    compileRuleset(raw: RawRuleset): Promise<CompiledRuleset>;
    private compileBatch;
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
