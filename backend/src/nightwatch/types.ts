export const VALID_EVENT_TYPES = new Set([
  'SESSION_START',
  'SESSION_END',
  'RULES_UPDATE',
  'ANALYST_VERDICT',
  'BENEFICIARY_ADD',
  'BILL_PAY',
  'CARD_TXN',
  'DEVICE_CHANGE',
  'LOGIN',
  'MFS_CASHOUT',
  'PASSWORD_RESET',
  'REMITTANCE_IN',
  'SALARY_CREDIT',
  'SIM_SWAP',
  'TRANSFER',
] as const);

export type EventType =
  | 'SESSION_START'
  | 'SESSION_END'
  | 'RULES_UPDATE'
  | 'ANALYST_VERDICT'
  | 'BENEFICIARY_ADD'
  | 'BILL_PAY'
  | 'CARD_TXN'
  | 'DEVICE_CHANGE'
  | 'LOGIN'
  | 'MFS_CASHOUT'
  | 'PASSWORD_RESET'
  | 'REMITTANCE_IN'
  | 'SALARY_CREDIT'
  | 'SIM_SWAP'
  | 'TRANSFER';

export const MONEY_IN_TYPES = new Set<string>([
  'SALARY_CREDIT',
  'REMITTANCE_IN',
]);

export const MONEY_OUT_TYPES = new Set<string>([
  'TRANSFER',
  'MFS_CASHOUT',
  'CARD_TXN',
  'BILL_PAY',
]);

export const MONEY_TYPES = new Set<string>([
  ...MONEY_IN_TYPES,
  ...MONEY_OUT_TYPES,
]);

export const RAILS = new Set(['NPSB', 'BEFTN', 'RTGS', 'INTERNAL']);
export const ENTRY_MODES = new Set(['ONLINE', 'POS']);
export const VERDICTS = new Set(['FRAUD', 'LEGIT']);
export const SEGMENTS = new Set([
  'STUDENT',
  'SALARIED',
  'BUSINESS',
  'ELDERLY',
  'EXPAT_FAMILY',
  'GENERAL',
]);
export const AGE_BANDS = new Set(['18-25', '26-35', '36-45', '46-59', '60+']);

export const DECISIONS = new Set(['APPROVE', 'HOLD', 'DECLINE']);
export type Decision = 'APPROVE' | 'HOLD' | 'DECLINE';

export const FRAUD_REASONS = new Set([
  'ACCOUNT_TAKEOVER',
  'MULE_ACTIVITY',
  'SOCIAL_ENGINEERING_SCAM',
  'CARD_TESTING',
  'DORMANT_REACTIVATION',
  'NONE',
]);
export type FraudReason =
  | 'ACCOUNT_TAKEOVER'
  | 'MULE_ACTIVITY'
  | 'SOCIAL_ENGINEERING_SCAM'
  | 'CARD_TESTING'
  | 'DORMANT_REACTIVATION'
  | 'NONE';

export const OPERATORS = new Set([
  'eq',
  'neq',
  'gt',
  'gte',
  'lt',
  'lte',
  'in',
  'not_in',
  'contains_any',
  'is_missing',
]);
export type Operator =
  | 'eq'
  | 'neq'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'in'
  | 'not_in'
  | 'contains_any'
  | 'is_missing';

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

export type Condition =
  | LeafCondition
  | AllCondition
  | AnyCondition
  | NotCondition;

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
  processed: Map<number, { canonicalPayload: string; response: HttpResult }>;
  inFlight: Map<number, InFlightEntry>;
  skippedSeqs: Set<number>;
  pendingBuffer: Map<number, PendingEntry>;
  gapTimer: NodeJS.Timeout | null;
  cleanupTimer: NodeJS.Timeout | null;
  processingChain: Promise<void>;
}

export class NightWatchHttpException extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
  ) {
    super(code);
  }
}

export const ACK_RESPONSE: Readonly<Record<string, any>> = {
  decision: 'ACK',
  reason_codes: ['NONE'],
  matched_rules: [],
  actions: [],
};
