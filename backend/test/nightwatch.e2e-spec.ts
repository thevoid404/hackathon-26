import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureNightWatchApp } from '../src/nightwatch/configure-app.js';
import { RuleCompilerService } from '../src/nightwatch/rule-compiler.service.js';
import {
  CompiledRule,
  CompiledRuleset,
  NightWatchHttpException,
  RawRuleset,
} from '../src/nightwatch/types.js';

const BASE_CUSTOMER = {
  id: 'C-1',
  segment: 'SALARIED',
  age_band: '26-35',
  account_age_days: 365,
  last_active_days: 1,
  avg_monthly_out: 10000,
  home_geo: 'Dhaka',
};

function makeSessionStart(
  sessionId: string,
  overrides?: Partial<Record<string, any>>,
) {
  return {
    session_id: sessionId,
    seq: 1,
    type: 'SESSION_START',
    ts: '2026-12-10T22:00:00+06:00',
    received_at: '2026-12-10T22:00:00+06:00',
    config: {
      night_start: '2026-12-10T22:00:00+06:00',
      night_end: '2026-12-11T04:00:00+06:00',
      hold_capacity_per_hour: 2,
      gap_timeout_ms: 1500,
      accounts: [
        { account_id: 'A-1', customer_id: 'C-1', balance: 50000 },
        { account_id: 'A-2', customer_id: 'C-2', balance: 10000 },
      ],
      rules: {
        version: 'R-1',
        default: { decision: 'APPROVE', reason: 'NONE' },
        rules: [],
      },
      ...overrides,
    },
  };
}

function makeTransfer(
  sessionId: string,
  seq: number,
  ts: string,
  amount: number,
  overrides?: Record<string, any>,
) {
  return {
    session_id: sessionId,
    seq,
    type: 'TRANSFER',
    ts,
    received_at: ts,
    customer: BASE_CUSTOMER,
    account_id: 'A-1',
    amount,
    rail: 'NPSB',
    device_id: 'D-1',
    geo: 'Dhaka',
    counterparty: {
      account_id: 'X-99',
      bank: 'City Bank',
      name: 'Merchant X',
      first_seen: null,
    },
    memo: 'payment',
    ...overrides,
  };
}

describe('Night Watch E2E Suite', () => {
  let app: INestApplication<App>;
  let compileHandler: (raw: RawRuleset) => Promise<CompiledRuleset>;

  const mockCompiler = {
    compileRuleset: (raw: RawRuleset) => compileHandler(raw),
  };

  beforeEach(async () => {
    compileHandler = async (raw: RawRuleset): Promise<CompiledRuleset> => {
      const rules: CompiledRule[] = raw.rules.map((r) => {
        if (r.text === 'HOLD_OVER_5000') {
          return {
            id: r.id,
            priority: r.priority,
            enabled: r.enabled,
            when: { fact: 'event.amount', op: 'gt', value: 5000 },
            then: {
              decision: 'HOLD',
              reason: 'ACCOUNT_TAKEOVER',
              freeze: false,
            },
            stop: false,
          };
        }
        if (r.text === 'DECLINE_FREEZE_CONFIRMED_FRAUD') {
          return {
            id: r.id,
            priority: r.priority,
            enabled: r.enabled,
            when: { fact: 'counterparty.confirmed_fraud', op: 'eq', value: true },
            then: {
              decision: 'DECLINE',
              reason: 'MULE_ACTIVITY',
              freeze: true,
            },
            stop: true,
          };
        }
        if (r.text === 'FAIL_COMPILE') {
          throw new NightWatchHttpException(422, 'COMPILATION_FAILED');
        }
        return {
          id: r.id,
          priority: r.priority,
          enabled: r.enabled,
          when: { all: [] },
          then: { decision: 'APPROVE', reason: 'NONE', freeze: false },
          stop: false,
        };
      });
      return { version: raw.version, default: raw.default, rules };
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(RuleCompilerService)
      .useValue(mockCompiler)
      .compile();

    app = moduleFixture.createNestApplication({ bodyParser: false });
    configureNightWatchApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  const postRaw = (rawBody: string) =>
    request(app.getHttpServer())
      .post('/decide')
      .set('Content-Type', 'application/json')
      .send(rawBody);

  const postEvent = (ev: Record<string, any>) => postRaw(JSON.stringify(ev));

  it('handles 30 parallel rush-hour transfers without overdraft or race conditions', async () => {
    await postEvent(
      makeSessionStart('S-RUSH', {
        accounts: [{ account_id: 'A-1', customer_id: 'C-1', balance: 10000 }],
      }),
    ).expect(200);

    const requests = Array.from({ length: 30 }, (_, i) => {
      const seq = i + 2;
      const sec = String(i).padStart(2, '0');
      return postEvent(
        makeTransfer('S-RUSH', seq, `2026-12-10T22:01:${sec}+06:00`, 1000),
      );
    });

    const responses = await Promise.all(requests);
    const approved = responses.filter(
      (r) => r.status === 200 && r.body.decision === 'APPROVE',
    );
    const declined = responses.filter(
      (r) =>
        r.status === 200 &&
        r.body.decision === 'DECLINE' &&
        r.body.reason_codes[0] === 'INSUFFICIENT_FUNDS',
    );

    expect(approved).toHaveLength(10);
    expect(declined).toHaveLength(20);
    expect(approved.map((r) => r.body.balance_after).sort((a, b) => a - b)).toEqual([
      0, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000,
    ]);
    for (const r of declined) {
      expect(r.body.balance_after).toBe(0);
    }
  });

  it(
    'applies 1500ms gap timeout for lost seq and returns 409 STALE_SEQ when it arrives late',
    async () => {
      await postEvent(makeSessionStart('S-GAP')).expect(200);

      // Skip seq 2, send seq 3
      const seq3Promise = postEvent({
        session_id: 'S-GAP',
        seq: 3,
        type: 'SIM_SWAP',
        ts: '2026-12-10T22:02:00+06:00',
        received_at: '2026-12-10T22:02:00+06:00',
        customer: BASE_CUSTOMER,
      });

      const seq3Res = await seq3Promise;
      expect(seq3Res.status).toBe(200);
      expect(seq3Res.body.decision).toBe('ACK');

      // Now seq 2 arrives late -> 409 STALE_SEQ
      const seq2LateRes = await postEvent({
        session_id: 'S-GAP',
        seq: 2,
        type: 'SIM_SWAP',
        ts: '2026-12-10T22:01:00+06:00',
        received_at: '2026-12-10T22:05:00+06:00',
        customer: BASE_CUSTOMER,
      });
      expect(seq2LateRes.status).toBe(409);
      expect(seq2LateRes.body).toEqual({ error: 'STALE_SEQ' });
    },
    5000,
  );

  it('enforces exact idempotency across RULES_UPDATE and returns 409 PAYLOAD_MISMATCH on different payload', async () => {
    await postEvent(
      makeSessionStart('S-IDEM', {
        rules: {
          version: 'R-1',
          default: { decision: 'APPROVE', reason: 'NONE' },
          rules: [
            {
              id: 'R-H',
              priority: 1,
              enabled: true,
              text: 'HOLD_OVER_5000',
            },
          ],
        },
      }),
    ).expect(200);

    const tx = makeTransfer('S-IDEM', 2, '2026-12-10T22:01:00+06:00', 6000);
    const first = await postEvent(tx);
    expect(first.status).toBe(200);
    expect(first.body.decision).toBe('HOLD');
    expect(first.body.balance_after).toBe(44000);

    // Update ruleset to empty
    await postEvent({
      session_id: 'S-IDEM',
      seq: 3,
      type: 'RULES_UPDATE',
      ts: '2026-12-10T22:02:00+06:00',
      received_at: '2026-12-10T22:02:00+06:00',
      rules: {
        version: 'R-2',
        default: { decision: 'APPROVE', reason: 'NONE' },
        rules: [],
      },
    }).expect(200);

    // Duplicate seq 2 (with different key order) returns EXACT stored HOLD response
    const dup = await postEvent({
      memo: 'payment',
      amount: 6000,
      seq: 2,
      session_id: 'S-IDEM',
      type: 'TRANSFER',
      ts: '2026-12-10T22:01:00+06:00',
      received_at: '2026-12-10T22:01:00+06:00',
      customer: BASE_CUSTOMER,
      account_id: 'A-1',
      rail: 'NPSB',
      device_id: 'D-1',
      geo: 'Dhaka',
      counterparty: {
        first_seen: null,
        name: 'Merchant X',
        bank: 'City Bank',
        account_id: 'X-99',
      },
    });
    expect(dup.status).toBe(200);
    expect(dup.body).toEqual(first.body);

    // Different payload on seq 2 -> 409 PAYLOAD_MISMATCH
    const mismatch = await postEvent(
      makeTransfer('S-IDEM', 2, '2026-12-10T22:01:00+06:00', 7000),
    );
    expect(mismatch.status).toBe(409);
    expect(mismatch.body).toEqual({ error: 'PAYLOAD_MISMATCH' });
  });

  it('handles ANALYST_VERDICT FRAUD/LEGIT on HOLDs, INTERNAL credit, and confirmed_fraud', async () => {
    await postEvent(
      makeSessionStart('S-AV', {
        hold_capacity_per_hour: 5,
        rules: {
          version: 'R-1',
          default: { decision: 'APPROVE', reason: 'NONE' },
          rules: [
            {
              id: 'R-HOLD',
              priority: 10,
              enabled: true,
              text: 'HOLD_OVER_5000',
            },
            {
              id: 'R-FRAUD-CP',
              priority: 5,
              enabled: true,
              text: 'DECLINE_FREEZE_CONFIRMED_FRAUD',
            },
          ],
        },
      }),
    ).expect(200);

    // seq 2: INTERNAL transfer 6000 -> HOLD (A-1: 50000 -> 44000, A-2 still 10000)
    const holdInternal = await postEvent(
      makeTransfer('S-AV', 2, '2026-12-10T22:01:00+06:00', 6000, {
        rail: 'INTERNAL',
        counterparty: {
          account_id: 'A-2',
          bank: 'Byte City Bank',
          name: 'User 2',
          first_seen: null,
        },
      }),
    );
    expect(holdInternal.body.decision).toBe('HOLD');
    expect(holdInternal.body.balance_after).toBe(44000);

    // seq 3: LEGIT verdict on seq 2 -> credits A-2 to 16000
    await postEvent({
      session_id: 'S-AV',
      seq: 3,
      type: 'ANALYST_VERDICT',
      ts: '2026-12-10T22:02:00+06:00',
      received_at: '2026-12-10T22:02:00+06:00',
      ref_seq: 2,
      verdict: 'LEGIT',
    }).expect(200);

    // seq 4: small transfer from A-2 (check A-2 balance is 16000)
    const checkA2 = await postEvent(
      makeTransfer('S-AV', 4, '2026-12-10T22:03:00+06:00', 1000, {
        account_id: 'A-2',
        customer: { ...BASE_CUSTOMER, id: 'C-2' },
      }),
    );
    expect(checkA2.body.decision).toBe('APPROVE');
    expect(checkA2.body.balance_after).toBe(15000);

    // seq 5: APPROVED transfer of 1000 to X-FRAUD
    const approvedFraud = await postEvent(
      makeTransfer('S-AV', 5, '2026-12-10T22:04:00+06:00', 1000, {
        counterparty: {
          account_id: 'X-FRAUD',
          bank: 'Other',
          name: 'Fraudster',
          first_seen: null,
        },
      }),
    );
    expect(approvedFraud.body.decision).toBe('APPROVE');
    expect(approvedFraud.body.balance_after).toBe(43000);

    // seq 6: HOLD transfer 7000 -> A-1 goes 43000 -> 36000
    const held2 = await postEvent(
      makeTransfer('S-AV', 6, '2026-12-10T22:05:00+06:00', 7000),
    );
    expect(held2.body.decision).toBe('HOLD');
    expect(held2.body.balance_after).toBe(36000);

    // seq 7: FRAUD verdict on held seq 6 -> releases 7000 back to 43000
    await postEvent({
      session_id: 'S-AV',
      seq: 7,
      type: 'ANALYST_VERDICT',
      ts: '2026-12-10T22:06:00+06:00',
      received_at: '2026-12-10T22:06:00+06:00',
      ref_seq: 6,
      verdict: 'FRAUD',
    }).expect(200);

    // seq 8: FRAUD verdict on APPROVED seq 5 -> marks X-FRAUD as confirmed_fraud
    await postEvent({
      session_id: 'S-AV',
      seq: 8,
      type: 'ANALYST_VERDICT',
      ts: '2026-12-10T22:07:00+06:00',
      received_at: '2026-12-10T22:07:00+06:00',
      ref_seq: 5,
      verdict: 'FRAUD',
    }).expect(200);

    // seq 9: transfer to X-FRAUD -> counterparty.confirmed_fraud is true -> DECLINE + FREEZE, balance stays 43000
    const blocked = await postEvent(
      makeTransfer('S-AV', 9, '2026-12-10T22:08:00+06:00', 1000, {
        counterparty: {
          account_id: 'X-FRAUD',
          bank: 'Other',
          name: 'Fraudster',
          first_seen: null,
        },
      }),
    );
    expect(blocked.body.decision).toBe('DECLINE');
    expect(blocked.body.reason_codes).toEqual(['MULE_ACTIVITY']);
    expect(blocked.body.actions).toEqual([{ type: 'FREEZE', account_id: 'A-1' }]);
    expect(blocked.body.balance_after).toBe(43000);
    expect(blocked.body.facts['counterparty.confirmed_fraud']).toBe(true);

    // seq 10: money-in SALARY_CREDIT succeeds even on frozen account A-1
    const salary = await postEvent({
      session_id: 'S-AV',
      seq: 10,
      type: 'SALARY_CREDIT',
      ts: '2026-12-10T22:09:00+06:00',
      received_at: '2026-12-10T22:09:00+06:00',
      customer: BASE_CUSTOMER,
      account_id: 'A-1',
      amount: 2000,
      source: 'Acme Corp',
    });
    expect(salary.body.decision).toBe('APPROVE');
    expect(salary.body.balance_after).toBe(45000);

    // seq 11: money-out on frozen account A-1 -> DECLINE ACCOUNT_FROZEN
    const afterFreeze = await postEvent(
      makeTransfer('S-AV', 11, '2026-12-10T22:10:00+06:00', 500),
    );
    expect(afterFreeze.body.decision).toBe('DECLINE');
    expect(afterFreeze.body.reason_codes).toEqual(['ACCOUNT_FROZEN']);
    expect(afterFreeze.body.matched_rules).toEqual([]);
    expect(afterFreeze.body.balance_after).toBe(45000);
  });

  it('enforces HOLD_CAPACITY_EXCEEDED per Dhaka hour and resets in next hour', async () => {
    await postEvent(
      makeSessionStart('S-CAP', {
        hold_capacity_per_hour: 1,
        rules: {
          version: 'R-1',
          default: { decision: 'APPROVE', reason: 'NONE' },
          rules: [
            {
              id: 'R-HOLD',
              priority: 1,
              enabled: true,
              text: 'HOLD_OVER_5000',
            },
          ],
        },
      }),
    ).expect(200);

    // 22:10 -> HOLD (capacity 1 used)
    const h1 = await postEvent(
      makeTransfer('S-CAP', 2, '2026-12-10T22:10:00+06:00', 6000),
    );
    expect(h1.body.decision).toBe('HOLD');

    // Verdict resolves h1, capacity must NOT come back
    await postEvent({
      session_id: 'S-CAP',
      seq: 3,
      type: 'ANALYST_VERDICT',
      ts: '2026-12-10T22:11:00+06:00',
      received_at: '2026-12-10T22:11:00+06:00',
      ref_seq: 2,
      verdict: 'FRAUD',
    }).expect(200);

    // 22:20 -> HOLD_CAPACITY_EXCEEDED -> APPROVE, matched_rules preserved
    const h2 = await postEvent(
      makeTransfer('S-CAP', 4, '2026-12-10T22:20:00+06:00', 6000),
    );
    expect(h2.body.decision).toBe('APPROVE');
    expect(h2.body.reason_codes).toEqual(['HOLD_CAPACITY_EXCEEDED']);
    expect(h2.body.matched_rules).toEqual(['R-HOLD']);

    // 23:05 (next Dhaka hour) -> HOLD works again
    const h3 = await postEvent(
      makeTransfer('S-CAP', 5, '2026-12-10T23:05:00+06:00', 6000),
    );
    expect(h3.body.decision).toBe('HOLD');
  });

  it('returns all 400 validation errors without consuming seq', async () => {
    // MALFORMED_JSON variants
    for (const bad of ['', '   ', '{bad', '[]', '"str"', '123', 'null']) {
      const res = await postRaw(bad);
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'MALFORMED_JSON' });
    }

    // UNKNOWN_SESSION before SESSION_START
    const unknownSess = await postEvent({
      session_id: 'S-VAL',
      seq: 2,
      type: 'SESSION_END',
      ts: '2026-12-10T22:01:00+06:00',
      received_at: '2026-12-10T22:01:00+06:00',
    });
    expect(unknownSess.status).toBe(400);
    expect(unknownSess.body).toEqual({ error: 'UNKNOWN_SESSION' });

    // Start S-VAL properly
    await postEvent(makeSessionStart('S-VAL')).expect(200);

    // MISSING_FIELD (seq 2 not consumed)
    const missing = await postEvent({
      session_id: 'S-VAL',
      seq: 2,
      type: 'LOGIN',
      ts: '2026-12-10T22:01:00+06:00',
      received_at: '2026-12-10T22:01:00+06:00',
      customer: BASE_CUSTOMER,
      device_id: 'D-1',
      geo: 'Dhaka',
      // success missing
    });
    expect(missing.status).toBe(400);
    expect(missing.body).toEqual({ error: 'MISSING_FIELD' });

    // MISSING_FIELD: counterparty.first_seen key missing
    const missingFirstSeen = makeTransfer(
      'S-VAL',
      2,
      '2026-12-10T22:01:00+06:00',
      100,
    );
    delete (missingFirstSeen.counterparty as any).first_seen;
    const resMissingFs = await postEvent(missingFirstSeen);
    expect(resMissingFs.status).toBe(400);
    expect(resMissingFs.body).toEqual({ error: 'MISSING_FIELD' });

    // UNKNOWN_TYPE
    const unknownType = await postEvent({
      session_id: 'S-VAL',
      seq: 2,
      type: 'WIRE_FRAUD',
      ts: '2026-12-10T22:01:00+06:00',
      received_at: '2026-12-10T22:01:00+06:00',
    });
    expect(unknownType.status).toBe(400);
    expect(unknownType.body).toEqual({ error: 'UNKNOWN_TYPE' });

    // INVALID_FIELD: negative amount, non-integer amount, bad timestamp, boolean amount
    for (const badEvent of [
      makeTransfer('S-VAL', 2, '2026-12-10T22:01:00+06:00', 0),
      makeTransfer('S-VAL', 2, '2026-12-10T22:01:00+06:00', 12.5),
      makeTransfer('S-VAL', 2, '2026-12-10T22:01:00Z', 100),
      makeTransfer('S-VAL', 2, '2026-02-30T22:01:00+06:00', 100),
      makeTransfer('S-VAL', 2, '2026-12-10T22:01:00+06:00', true as any),
      makeTransfer('S-VAL', 2, '2026-12-10T22:01:00+06:00', 100, {
        rail: 'SWIFT',
      }),
    ]) {
      const res = await postEvent(badEvent);
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'INVALID_FIELD' });
    }

    // UNKNOWN_ACCOUNT (sender & INTERNAL receiver)
    const badAcc = await postEvent(
      makeTransfer('S-VAL', 2, '2026-12-10T22:01:00+06:00', 100, {
        account_id: 'A-999',
      }),
    );
    expect(badAcc.status).toBe(400);
    expect(badAcc.body).toEqual({ error: 'UNKNOWN_ACCOUNT' });

    const badInternalReceiver = await postEvent(
      makeTransfer('S-VAL', 2, '2026-12-10T22:01:00+06:00', 100, {
        rail: 'INTERNAL',
        counterparty: {
          account_id: 'A-999',
          bank: 'Byte City',
          name: 'Ghost',
          first_seen: null,
        },
      }),
    );
    expect(badInternalReceiver.status).toBe(400);
    expect(badInternalReceiver.body).toEqual({ error: 'UNKNOWN_ACCOUNT' });

    // Confirm seq 2 was NEVER consumed by any of the 400s above
    const validSeq2 = await postEvent(
      makeTransfer('S-VAL', 2, '2026-12-10T22:01:00+06:00', 1000),
    );
    expect(validSeq2.status).toBe(200);
    expect(validSeq2.body.decision).toBe('APPROVE');
    expect(validSeq2.body.balance_after).toBe(49000);
  });

  it('handles 422 COMPILATION_FAILED on SESSION_START and RULES_UPDATE and isolates concurrent sessions', async () => {
    // Failed SESSION_START -> 422, consumes seq 1, night exists with empty rules
    const startFail = makeSessionStart('S-422-A', {
      rules: {
        version: 'R-BAD',
        default: { decision: 'APPROVE', reason: 'NONE' },
        rules: [{ id: 'R1', priority: 1, enabled: true, text: 'FAIL_COMPILE' }],
      },
    });
    const r1 = await postEvent(startFail);
    expect(r1.status).toBe(422);
    expect(r1.body).toEqual({ error: 'COMPILATION_FAILED' });

    // Duplicate of failed seq 1 returns same 422
    const r1Dup = await postEvent(startFail);
    expect(r1Dup.status).toBe(422);
    expect(r1Dup.body).toEqual({ error: 'COMPILATION_FAILED' });

    // Subsequent transfer in S-422-A uses ruleset default (APPROVE)
    const txAfterFail = await postEvent(
      makeTransfer('S-422-A', 2, '2026-12-10T22:01:00+06:00', 6000),
    );
    expect(txAfterFail.status).toBe(200);
    expect(txAfterFail.body.decision).toBe('APPROVE');

    // Session S-422-B succeeds, then RULES_UPDATE fails -> keeps previous ruleset
    await postEvent(
      makeSessionStart('S-422-B', {
        rules: {
          version: 'R-GOOD',
          default: { decision: 'APPROVE', reason: 'NONE' },
          rules: [
            { id: 'R-HOLD', priority: 1, enabled: true, text: 'HOLD_OVER_5000' },
          ],
        },
      }),
    ).expect(200);

    const updFail = {
      session_id: 'S-422-B',
      seq: 2,
      type: 'RULES_UPDATE',
      ts: '2026-12-10T22:01:00+06:00',
      received_at: '2026-12-10T22:01:00+06:00',
      rules: {
        version: 'R-BAD-2',
        default: { decision: 'APPROVE', reason: 'NONE' },
        rules: [{ id: 'R2', priority: 1, enabled: true, text: 'FAIL_COMPILE' }],
      },
    };
    const rUpd = await postEvent(updFail);
    expect(rUpd.status).toBe(422);
    expect(rUpd.body).toEqual({ error: 'COMPILATION_FAILED' });

    // S-422-B still has HOLD_OVER_5000 active and balance 50000 (isolated from S-422-A)
    const txB = await postEvent(
      makeTransfer('S-422-B', 3, '2026-12-10T22:02:00+06:00', 6000),
    );
    expect(txB.status).toBe(200);
    expect(txB.body.decision).toBe('HOLD');
    expect(txB.body.balance_after).toBe(44000);
  });
});
