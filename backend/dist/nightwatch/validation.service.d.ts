import { SessionState } from './types.js';
export type ValidationResult = {
    ok: true;
    event: Record<string, any>;
} | {
    ok: false;
    error: string;
};
export declare class ValidationService {
    validate(parsed: unknown, getSession: (id: string) => SessionState | undefined): ValidationResult;
    private checkNestedMissing;
    private checkRulesetMissing;
    private validateTypeFields;
    private validateOptionalMemo;
    private validateCustomer;
    private validateConfig;
    private validateRuleset;
}
