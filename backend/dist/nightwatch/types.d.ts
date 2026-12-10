export declare const VALID_EVENT_TYPES: Set<"SESSION_START" | "SESSION_END" | "RULES_UPDATE" | "ANALYST_VERDICT" | "BENEFICIARY_ADD" | "BILL_PAY" | "CARD_TXN" | "DEVICE_CHANGE" | "LOGIN" | "MFS_CASHOUT" | "PASSWORD_RESET" | "REMITTANCE_IN" | "SALARY_CREDIT" | "SIM_SWAP" | "TRANSFER">;
export type EventType = 'SESSION_START' | 'SESSION_END' | 'RULES_UPDATE' | 'ANALYST_VERDICT' | 'BENEFICIARY_ADD' | 'BILL_PAY' | 'CARD_TXN' | 'DEVICE_CHANGE' | 'LOGIN' | 'MFS_CASHOUT' | 'PASSWORD_RESET' | 'REMITTANCE_IN' | 'SALARY_CREDIT' | 'SIM_SWAP' | 'TRANSFER';
export declare const MONEY_IN_TYPES: Set<string>;
export declare const MONEY_OUT_TYPES: Set<string>;
export declare const MONEY_TYPES: Set<string>;
export declare const RAILS: Set<string>;
export declare const ENTRY_MODES: Set<string>;
export declare const VERDICTS: Set<string>;
export declare const SEGMENTS: Set<string>;
export declare const AGE_BANDS: Set<string>;
export declare const DECISIONS: Set<string>;
export type Decision = 'APPROVE' | 'HOLD' | 'DECLINE';
export declare const FRAUD_REASONS: Set<string>;
export type FraudReason = 'ACCOUNT_TAKEOVER' | 'MULE_ACTIVITY' | 'SOCIAL_ENGINEERING_SCAM' | 'CARD_TESTING' | 'DORMANT_REACTIVATION' | 'NONE';
export declare const OPERATORS: Set<string>;
export type Operator = 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'in' | 'not_in' | 'contains_any' | 'is_missing';
export interface LeafCondition {
    fact: string;
    op: Operator;
    value?: unknown;
}
export interface AllCondition {
    all: Condition[];
}
export interface AnyCondition {
    any: Condition[];
}
export interface NotCondition {
    not: Condition;
}
export type Condition = LeafCondition | AllCondition | AnyCondition | NotCondition;
export interface CompiledRuleBody {
    when: Condition;
    then: {
        decision: Decision;
        reason: FraudReason;
        freeze: boolean;
    };
    stop: boolean;
}
export interface CompiledRule extends CompiledRuleBody {
    id: string;
    priority: number;
    enabled: boolean;
}
export interface RawRule {
    id: string;
    priority: number;
    enabled: boolean;
    text: string;
}
export interface RawRuleset {
    version: string;
    default: {
        decision: Decision;
        reason: FraudReason;
    };
    rules: RawRule[];
}
export interface CompiledRuleset {
    version: string;
    default: {
        decision: Decision;
        reason: FraudReason;
    };
    rules: CompiledRule[];
}
export interface SessionAccountConfig {
    account_id: string;
    customer_id: string;
    balance: number;
}
export interface SessionConfig {
    night_start: string;
    night_end: string;
    hold_capacity_per_hour: number;
    gap_timeout_ms: number;
    accounts: SessionAccountConfig[];
    rules: RawRuleset;
}
export interface AccountState {
    accountId: string;
    customerId: string;
    balance: number;
    frozen: boolean;
}
export interface OpenHold {
    seq: number;
    accountId: string;
    amount: number;
    isInternal: boolean;
    receiverAccountId?: string;
}
export interface HistoryEvent {
    event: Record<string, any>;
    tsMs: number;
    seq: number;
}
export interface HttpResult {
    status: number;
    body: Record<string, any>;
}
export interface PendingEntry {
    event: Record<string, any>;
    canonicalPayload: string;
    waiters: Array<(res: HttpResult) => void>;
}
export interface InFlightEntry {
    canonicalPayload: string;
    waiters: Array<(res: HttpResult) => void>;
}
export interface SessionState {
    sessionId: string;
    config: SessionConfig;
    accounts: Map<string, AccountState>;
    liveRuleset: CompiledRuleset;
    history: HistoryEvent[];
    eventsBySeq: Map<number, Record<string, any>>;
    openHolds: Map<number, OpenHold>;
    holdsByHour: Map<string, number>;
    confirmedFraudPayees: Set<string>;
    nextExpectedSeq: number;
    processed: Map<number, {
        canonicalPayload: string;
        response: HttpResult;
    }>;
    inFlight: Map<number, InFlightEntry>;
    skippedSeqs: Set<number>;
    pendingBuffer: Map<number, PendingEntry>;
    gapTimer: NodeJS.Timeout | null;
    cleanupTimer: NodeJS.Timeout | null;
    processingChain: Promise<void>;
}
export declare class NightWatchHttpException extends Error {
    readonly status: number;
    readonly code: string;
    constructor(status: number, code: string);
}
export declare const ACK_RESPONSE: Readonly<Record<string, any>>;
