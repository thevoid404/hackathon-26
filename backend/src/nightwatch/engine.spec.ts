import { RuleEngineService } from './rule-engine.service.js';
import { FeaturesService } from './features.service.js';
import { CompiledRuleset, SessionState } from './types.js';

function makeEmptySession(): SessionState {
  return {
    sessionId: 'S-UNIT',
    config: {
      night_start: '2026-12-10T22:00:00+06:00',
      night_end: '2026-12-11T04:00:00+06:00',
      hold_capacity_per_hour: 5,
      gap_timeout_ms: 1500,
      accounts: [{ account_id: 'A-1', customer_id: 'C-1', balance: 100000 }],
      rules: {
        version: 'R-1',
        default: { decision: 'APPROVE', reason: 'NONE' },
        rules: [],
      },
    },
    accounts: new Map([
      ['A-1', { accountId: 'A-1', customerId: 'C-1', balance: 100000, frozen: false }],
    ]),
    liveRuleset: {
      version: 'R-1',
      default: { decision: 'APPROVE', reason: 'NONE' },
      rules: [],
    },
    history: [],
    eventsBySeq: new Map(),
    openHolds: new Map(),
    holdsByHour: new Map(),
    confirmedFraudPayees: new Set(),
    nextExpectedSeq: 1,
    processed: new Map(),
    inFlight: new Map(),
    skippedSeqs: new Set(),
    pendingBuffer: new Map(),
    gapTimer: null,
    cleanupTimer: null,
    processingChain: Promise.resolve(),
  };
}

describe('RuleEngineService & FeaturesService Unit Tests', () => {
  const engine = new RuleEngineService();
  const features = new FeaturesService();

  it('handles strict types, missing facts on neq/not_in, and wrapped not', () => {
    const event = {
      type: 'TRANSFER',
      amount: 1000,
      memo: null,
    };
    const facts = {
      'counterparty.is_new': true,
    };

    // boolean vs integer 1 -> false for eq and neq
    expect(
      engine.evalCondition(
        { fact: 'counterparty.is_new', op: 'eq', value: 1 },
        event,
        facts,
      ),
    ).toBe(false);
    expect(
      engine.evalCondition(
        { fact: 'counterparty.is_new', op: 'neq', value: 1 },
        event,
        facts,
      ),
    ).toBe(false);

    // missing fact on neq / not_in -> false, wrapped in not -> true
    expect(
      engine.evalCondition(
        { fact: 'event.memo', op: 'neq', value: 'test' },
        event,
        facts,
      ),
    ).toBe(false);
    expect(
      engine.evalCondition(
        { fact: 'event.memo', op: 'not_in', value: ['test'] },
        event,
        facts,
      ),
    ).toBe(false);
    expect(
      engine.evalCondition(
        { not: { fact: 'event.memo', op: 'neq', value: 'test' } },
        event,
        facts,
      ),
    ).toBe(true);
    expect(
      engine.evalCondition(
        { fact: 'event.memo', op: 'is_missing' },
        event,
        facts,
      ),
    ).toBe(true);

    // empty all -> true, empty any -> false
    expect(engine.evalCondition({ all: [] }, event, facts)).toBe(true);
    expect(engine.evalCondition({ any: [] }, event, facts)).toBe(false);
  });

  it('handles contains_any with Unicode NFC, Bangla, and empty string element', () => {
    const decomposed = 'cafe\u0301 জরুরি';
    const event = { memo: decomposed };

    expect(
      engine.evalCondition(
        { fact: 'event.memo', op: 'contains_any', value: ['CAFÉ'] },
        event,
        {},
      ),
    ).toBe(true);
    expect(
      engine.evalCondition(
        { fact: 'event.memo', op: 'contains_any', value: ['জরুরি'] },
        event,
        {},
      ),
    ).toBe(true);
    expect(
      engine.evalCondition(
        { fact: 'event.memo', op: 'contains_any', value: [''] },
        event,
        {},
      ),
    ).toBe(true);
    expect(
      engine.evalCondition(
        { fact: 'event.memo', op: 'contains_any', value: [] },
        event,
        {},
      ),
    ).toBe(false);
  });

  it('sorts by priority ascending then code-point id order and respects stop flag', () => {
    const ruleset: CompiledRuleset = {
      version: 'R-1',
      default: { decision: 'APPROVE', reason: 'NONE' },
      rules: [
        {
          id: 'R-B',
          priority: 10,
          enabled: true,
          when: { all: [] },
          then: { decision: 'DECLINE', reason: 'MULE_ACTIVITY', freeze: true },
          stop: false,
        },
        {
          id: 'R-A',
          priority: 10,
          enabled: true,
          when: { all: [] },
          then: {
            decision: 'HOLD',
            reason: 'ACCOUNT_TAKEOVER',
            freeze: false,
          },
          stop: true,
        },
        {
          id: 'R-OFF',
          priority: 1,
          enabled: false,
          when: { all: [] },
          then: { decision: 'DECLINE', reason: 'CARD_TESTING', freeze: true },
          stop: true,
        },
      ],
    };

    const res = engine.evaluate({ type: 'TRANSFER' }, ruleset, {});
    expect(res).toEqual({
      decision: 'HOLD',
      reason_codes: ['ACCOUNT_TAKEOVER'],
      matched_rules: ['R-A'],
      shouldFreeze: false,
    });
  });

  it('computes 64-bit arithmetic, inclusive vs exclusive features, and missing last_memo accurately', () => {
    const session = makeEmptySession();
    const baseMs = Date.parse('2026-12-10T22:10:00+06:00');

    // Prior transfer at 22:00 with memo, then a later transfer at 22:05 WITHOUT memo
    session.history.push({
      seq: 2,
      tsMs: Date.parse('2026-12-10T22:00:00+06:00'),
      event: {
        type: 'TRANSFER',
        account_id: 'A-1',
        amount: 2_000_000_000,
        counterparty: { account_id: 'X-1', first_seen: null },
        memo: 'earlier memo',
      },
    });
    session.history.push({
      seq: 3,
      tsMs: Date.parse('2026-12-10T22:05:00+06:00'),
      event: {
        type: 'TRANSFER',
        account_id: 'A-2',
        amount: 3_000_000_000,
        counterparty: { account_id: 'X-2', first_seen: null },
      },
    });
    session.history.push({
      seq: 4,
      tsMs: Date.parse('2026-12-10T22:08:00+06:00'),
      event: {
        type: 'TRANSFER',
        account_id: 'A-1',
        amount: 4_000_000_000,
        counterparty: { account_id: 'X-1', first_seen: null },
        // no memo on latest transfer of A-1
      },
    });

    const curEvent = {
      type: 'TRANSFER',
      ts: '2026-12-10T22:10:00+06:00',
      account_id: 'A-1',
      amount: 5_000_000_000,
      customer: { id: 'C-1', avg_monthly_out: 1000, home_geo: 'Dhaka' },
      geo: 'Dhaka',
      counterparty: { account_id: 'X-2', first_seen: '2026-12-01' },
    };

    const computed = features.computeFacts(curEvent, baseMs, session, [
      'txn.amount_pct_of_monthly_avg',
      'counterparty.first_seen_days',
      'f.out_sum_30m',
      'f.out_sum_30m_inc',
      'f.payers_60m',
      'f.senders_to_cp_60m',
      'f.last_memo',
    ]);

    expect(computed['txn.amount_pct_of_monthly_avg']).toBe(500_000_000);
    expect(computed['counterparty.first_seen_days']).toBe(9);
    expect(computed['f.out_sum_30m']).toBe(6_000_000_000);
    expect(computed['f.out_sum_30m_inc']).toBe(11_000_000_000);
    // X-2 had A-2 earlier; payers_60m excludes current A-1, senders_to_cp_60m includes current A-1
    expect(computed['f.payers_60m']).toBe(1);
    expect(computed['f.senders_to_cp_60m']).toBe(2);
    // Latest transfer of A-1 (seq 4) had no memo -> missing (null), NOT seq 2's memo
    expect(computed['f.last_memo']).toBeNull();
  });
});
