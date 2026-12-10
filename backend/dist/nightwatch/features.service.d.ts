import { CompiledRuleset, SessionState } from './types.js';
export declare function getEventPath(event: Record<string, any>, dottedPath: string): unknown;
export declare class FeaturesService {
    collectReferencedFacts(ruleset: CompiledRuleset): string[];
    computeFacts(event: Record<string, any>, tsMs: number, session: SessionState, factNames: string[]): Record<string, string | number | boolean | null>;
    computeSingleFact(event: Record<string, any>, tsMs: number, session: SessionState, name: string): string | number | boolean | null;
    private computeBuiltinFact;
    private computeFeature;
}
