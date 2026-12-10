import { CompiledRuleset, Condition, Decision, FraudReason } from './types.js';
export interface RuleEngineResult {
    decision: Decision;
    reason_codes: FraudReason[];
    matched_rules: string[];
    shouldFreeze: boolean;
}
export declare class RuleEngineService {
    evaluate(event: Record<string, any>, ruleset: CompiledRuleset, computedFacts: Record<string, unknown>): RuleEngineResult;
    evalCondition(cond: Condition, event: Record<string, any>, computedFacts: Record<string, unknown>): boolean;
    private evalLeaf;
    private resolveFact;
}
