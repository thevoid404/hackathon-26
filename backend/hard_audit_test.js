const BASE_URL = 'http://localhost:3000';
const RUN_ID = Date.now().toString(36);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let passed = 0;
let failed = 0;

function makeCustomer(id = 'C-1', overrides = {}) {
  return {
    id,
    segment: 'SALARIED',
    age_band: '26-35',
    account_age_days: 365,
    last_active_days: 1,
    avg_monthly_out: 10000,
    home_geo: 'Dhaka',
    ...overrides,
  };
}

async function postRaw(rawBody) {
  const res = await fetch(`${BASE_URL}/decide`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: rawBody,
  });
  const body = await res.json();
  return { status: res.status, body };
}

async function postEvent(ev) {
  return postRaw(JSON.stringify(ev));
}

function assertEqual(actual, expected, msg) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(
      `${msg} | Expected: ${JSON.stringify(expected)}, Got: ${JSON.stringify(actual)}`,
    );
  }
}

function assert(cond, msg) {
  if (!cond) {
    throw new Error(msg);
  }
}

async function check(name, fn) {
  try {
    await fn();
    console.log(`✅ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.log(`❌ FAIL: ${name}\n   -> ${err.message}`);
    failed++;
  }
}

async function runHardAudit() {
  console.log(`🚀 Starting Hard Audit Suite (run=${RUN_ID})...\n`);

  // 1. Raw MALFORMED_JSON
  await check('1. Malformed JSON, empty body, [], null, "str", 123, true -> 400 MALFORMED_JSON', async () => {
    for (const raw of ['{bad', '', '   ', '[]', 'null', '"str"', '123', 'true']) {
      const r = await postRaw(raw);
      assertEqual(r.status, 400, `Status for ${raw}`);
      assertEqual(r.body, { error: 'MALFORMED_JSON' }, `Body for ${raw}`);
    }
  });

  // Setup session S-VAL
  const S_VAL = `S-AUD-VAL-${RUN_ID}`;
  await check('Setup S-VAL session', async () => {
    const r = await postEvent({
      session_id: S_VAL,
      seq: 1,
      type: 'SESSION_START',
      ts: '2026-12-10T22:00:00+06:00',
      received_at: '2026-12-10T22:00:00+06:00',
      config: {
        night_start: '2026-12-10T22:00:00+06:00',
        night_end: '2026-12-11T04:00:00+06:00',
        hold_capacity_per_hour: 5,
        gap_timeout_ms: 1500,
        accounts: [
          { account_id: 'A-1', customer_id: 'C-1', balance: 100000 },
          { account_id: 'A-2', customer_id: 'C-2', balance: 50000 },
        ],
        rules: {
          version: 'R-VAL',
          default: { decision: 'APPROVE', reason: 'NONE' },
          rules: [],
        },
      },
    });
    assertEqual(r.status, 200, 'SESSION_START status');
    assertEqual(r.body.decision, 'ACK', 'SESSION_START ACK');
  });

  // 2. Strict 400 INVALID_FIELD
  await check('2. Fake date, amount 0/float/string, memo number, fake first_seen -> 400 INVALID_FIELD', async () => {
    const baseTx = {
      session_id: S_VAL,
      seq: 2,
      type: 'TRANSFER',
      ts: '2026-12-10T22:01:00+06:00',
      received_at: '2026-12-10T22:01:00+06:00',
      customer: makeCustomer('C-1'),
      account_id: 'A-1',
      amount: 100,
      rail: 'NPSB',
      device_id: 'D-1',
      geo: 'Dhaka',
      counterparty: {
        account_id: 'X-1',
        bank: 'City',
        name: 'Payee',
        first_seen: null,
      },
    };

    const badPayloads = [
      { ...baseTx, ts: '2026-02-30T10:00:00+06:00' },
      { ...baseTx, received_at: '2026-12-10T25:00:00+06:00' },
      { ...baseTx, amount: 0 },
      { ...baseTx, amount: 10.5 },
      { ...baseTx, amount: '100' },
      { ...baseTx, memo: 123 },
      {
        ...baseTx,
        counterparty: { ...baseTx.counterparty, first_seen: '2026-02-30' },
      },
    ];

    for (const bad of badPayloads) {
      const r = await postEvent(bad);
      assertEqual(r.status, 400, 'Should be 400');
      assertEqual(r.body, { error: 'INVALID_FIELD' }, 'Should be INVALID_FIELD');
    }
  });

  // 3. first_seen omitted -> MISSING_FIELD, while falsy/nullable & extra fields -> 200
  await check('3. first_seen omitted -> MISSING_FIELD; first_seen null, avg_monthly_out 0, memo "", success false, extra fields -> 200', async () => {
    const missingFs = {
      session_id: S_VAL,
      seq: 2,
      type: 'TRANSFER',
      ts: '2026-12-10T22:01:00+06:00',
      received_at: '2026-12-10T22:01:00+06:00',
      customer: makeCustomer('C-1'),
      account_id: 'A-1',
      amount: 100,
      rail: 'NPSB',
      device_id: 'D-1',
      geo: 'Dhaka',
      counterparty: { account_id: 'X-1', bank: 'City', name: 'Payee' },
    };
    const rMiss = await postEvent(missingFs);
    assertEqual(rMiss.status, 400, 'Omitted first_seen status');
    assertEqual(rMiss.body, { error: 'MISSING_FIELD' }, 'Omitted first_seen error');

    // INTERNAL transfer to unknown counterparty -> 400 UNKNOWN_ACCOUNT (must not consume seq 2)
    const badInternal = await postEvent({
      ...missingFs,
      rail: 'INTERNAL',
      counterparty: {
        account_id: 'A-DOES-NOT-EXIST',
        bank: 'Byte City',
        name: 'Ghost',
        first_seen: null,
      },
    });
    assertEqual(badInternal.status, 400, 'Bad INTERNAL status');
    assertEqual(badInternal.body, { error: 'UNKNOWN_ACCOUNT' }, 'Bad INTERNAL code');

    // Valid LOGIN with success: false, avg_monthly_out: 0, account_age_days: 0, last_active_days: 0, extra field -> 200 on seq 2!
    const validFalsyLogin = await postEvent({
      session_id: S_VAL,
      seq: 2,
      type: 'LOGIN',
      ts: '2026-12-10T22:01:00+06:00',
      received_at: '2026-12-10T22:01:00+06:00',
      customer: makeCustomer('C-1', {
        avg_monthly_out: 0,
        account_age_days: 0,
        last_active_days: 0,
      }),
      device_id: 'D-1',
      geo: 'Dhaka',
      success: false,
      extra_undocumented: { nested: true },
    });
    assertEqual(validFalsyLogin.status, 200, 'Falsy login status (seq 2 still free)');
    assertEqual(validFalsyLogin.body.decision, 'ACK', 'Falsy login ACK');

    // Valid TRANSFER with memo: "", first_seen: null, extra field -> 200 on seq 3
    const validEmptyMemoTx = await postEvent({
      session_id: S_VAL,
      seq: 3,
      type: 'TRANSFER',
      ts: '2026-12-10T22:02:00+06:00',
      received_at: '2026-12-10T22:02:00+06:00',
      customer: makeCustomer('C-1', {
        avg_monthly_out: 0,
        account_age_days: 0,
        last_active_days: 0,
      }),
      account_id: 'A-1',
      amount: 500,
      rail: 'NPSB',
      device_id: 'D-1',
      geo: 'Dhaka',
      counterparty: {
        account_id: 'X-1',
        bank: 'City',
        name: 'Payee',
        first_seen: null,
      },
      memo: '',
      unknown_extra_tag: 'ignored',
    });
    assertEqual(validEmptyMemoTx.status, 200, 'Empty memo tx status');
    assertEqual(validEmptyMemoTx.body.decision, 'APPROVE', 'Empty memo tx APPROVE');

    // Extra undocumented customer field on ANALYST_VERDICT must be ignored -> 200
    const extraCustVerdict = await postEvent({
      session_id: S_VAL,
      seq: 4,
      type: 'ANALYST_VERDICT',
      ts: '2026-12-10T22:03:00+06:00',
      received_at: '2026-12-10T22:03:00+06:00',
      ref_seq: 3,
      verdict: 'LEGIT',
      customer: { unexpected: true },
    });
    assertEqual(extraCustVerdict.status, 200, 'Extra customer on ANALYST_VERDICT ignored');
  });

  // 4 & 5. Real LLM Strict Type Mismatches, Unicode/Bangla contains_any, empty-string "", stop:true facts completeness
  const S_LLM_TYPES = `S-AUD-TYPES-${RUN_ID}`;
  await check('4. Real LLM strict type mismatches (is_new == 1, is_new != 1, missing not_in [], wrapped not)', async () => {
    const startRes = await postEvent({
      session_id: S_LLM_TYPES,
      seq: 1,
      type: 'SESSION_START',
      ts: '2026-12-10T22:00:00+06:00',
      received_at: '2026-12-10T22:00:00+06:00',
      config: {
        night_start: '2026-12-10T22:00:00+06:00',
        night_end: '2026-12-11T04:00:00+06:00',
        hold_capacity_per_hour: 5,
        gap_timeout_ms: 1500,
        accounts: [{ account_id: 'A-1', customer_id: 'C-1', balance: 100000 }],
        rules: {
          version: 'R-TYPES-1',
          default: { decision: 'APPROVE', reason: 'NONE' },
          rules: [
            {
              id: 'R-EQ-1',
              priority: 10,
              enabled: true,
              text: 'If whether the payee is new equals the number 1, decline it as mule activity, and keep checking the rest.',
            },
            {
              id: 'R-NEQ-1',
              priority: 20,
              enabled: true,
              text: 'If whether the payee is new is not equal to the number 1, decline it as mule activity, and keep checking the rest.',
            },
            {
              id: 'R-NOTIN-EMPTY',
              priority: 30,
              enabled: true,
              text: "If the customer's memo is none of an empty list of values, which is never true when missing, decline it as social engineering scam, and keep checking the rest.",
            },
            {
              id: 'R-NOT-WRAP',
              priority: 40,
              enabled: true,
              text: "If it is not the case that the customer's memo is none of an empty list of values, hold it for the analysts as a social engineering scam, and keep checking the rest.",
            },
          ],
        },
      },
    });
    assertEqual(startRes.status, 200, 'Strict type SESSION_START');

    // Transfer with first_seen: null and memo: null -> R-EQ-1 false, R-NEQ-1 false, R-NOTIN-EMPTY false, R-NOT-WRAP true -> HOLD!
    const txRes = await postEvent({
      session_id: S_LLM_TYPES,
      seq: 2,
      type: 'TRANSFER',
      ts: '2026-12-10T22:05:00+06:00',
      received_at: '2026-12-10T22:05:00+06:00',
      customer: makeCustomer('C-1'),
      account_id: 'A-1',
      amount: 1000,
      rail: 'NPSB',
      device_id: 'D-1',
      geo: 'Dhaka',
      counterparty: {
        account_id: 'X-1',
        bank: 'City',
        name: 'Payee',
        first_seen: null,
      },
      memo: null,
    });
    assertEqual(txRes.status, 200, 'tx status');
    assertEqual(txRes.body.matched_rules, ['R-NOT-WRAP'], 'Only R-NOT-WRAP should match');
    assertEqual(txRes.body.decision, 'HOLD', 'Decision must be HOLD');
    assertEqual(txRes.body.reason_codes, ['SOCIAL_ENGINEERING_SCAM'], 'Reason');
  });

  await check('5. Real LLM Bangla/NFC contains_any, empty string "", stop:true returns all enabled facts, omits disabled & event.*', async () => {
    const updRes = await postEvent({
      session_id: S_LLM_TYPES,
      seq: 3,
      type: 'RULES_UPDATE',
      ts: '2026-12-10T22:10:00+06:00',
      received_at: '2026-12-10T22:10:00+06:00',
      rules: {
        version: 'R-UNI-2',
        default: { decision: 'APPROVE', reason: 'NONE' },
        rules: [
          {
            id: 'R-BANGLA-STOP',
            priority: 10,
            enabled: true,
            text: 'If the memo contains any of these, ignoring case: "জরুরি", "café", decline it as a social engineering scam, and don\'t check any further rules.',
          },
          {
            id: 'R-EMPTY-SUBSTR',
            priority: 20,
            enabled: true,
            text: 'If the memo contains any of these, ignoring case: "", hold it for the analysts as mule activity, and keep checking the rest.',
          },
          {
            id: 'R-AFTER-STOP',
            priority: 30,
            enabled: true,
            text: 'If minutes since the latest SIM swap is 60 or less, decline it as an account takeover, and keep checking the rest.',
          },
          {
            id: 'R-DISABLED-FACT',
            priority: 5,
            enabled: false,
            text: 'If minutes since the latest password reset is 30 or less, decline it as an account takeover, and keep checking the rest.',
          },
        ],
      },
    });
    assertEqual(updRes.status, 200, 'RULES_UPDATE status');

    // seq 4: NFD cafe\u0301 + Bangla matches R-BANGLA-STOP (stop: true), MUST STILL include f.mins_since_sim_swap in facts!
    const rNfc = await postEvent({
      session_id: S_LLM_TYPES,
      seq: 4,
      type: 'TRANSFER',
      ts: '2026-12-10T22:11:00+06:00',
      received_at: '2026-12-10T22:11:00+06:00',
      customer: makeCustomer('C-1'),
      account_id: 'A-1',
      amount: 500,
      rail: 'NPSB',
      device_id: 'D-1',
      geo: 'Dhaka',
      counterparty: {
        account_id: 'X-1',
        bank: 'City',
        name: 'Payee',
        first_seen: null,
      },
      memo: 'pay at cafe\u0301 জরুরি',
    });
    assertEqual(rNfc.status, 200, 'NFC Bangla tx status');
    assertEqual(rNfc.body.decision, 'DECLINE', 'Decision DECLINE');
    assertEqual(rNfc.body.matched_rules, ['R-BANGLA-STOP'], 'Matched R-BANGLA-STOP only');
    assert(
      'f.mins_since_sim_swap' in rNfc.body.facts,
      'f.mins_since_sim_swap must still be in facts after stop:true!',
    );
    assertEqual(rNfc.body.facts['f.mins_since_sim_swap'], null, 'No SIM swap yet -> null');
    assert(
      !('f.mins_since_reset' in rNfc.body.facts),
      'Disabled rule fact must be omitted!',
    );
    assert(!('event.memo' in rNfc.body.facts), 'event.memo must NOT be in facts!');

    // seq 5: memo: "" matches R-EMPTY-SUBSTR -> HOLD, while memo: null does not!
    const rEmptyStr = await postEvent({
      session_id: S_LLM_TYPES,
      seq: 5,
      type: 'TRANSFER',
      ts: '2026-12-10T22:12:00+06:00',
      received_at: '2026-12-10T22:12:00+06:00',
      customer: makeCustomer('C-1'),
      account_id: 'A-1',
      amount: 500,
      rail: 'NPSB',
      device_id: 'D-1',
      geo: 'Dhaka',
      counterparty: {
        account_id: 'X-1',
        bank: 'City',
        name: 'Payee',
        first_seen: null,
      },
      memo: '',
    });
    assertEqual(rEmptyStr.body.matched_rules, ['R-EMPTY-SUBSTR'], 'Empty string memo matches ""');
    assertEqual(rEmptyStr.body.decision, 'HOLD', 'Empty string memo -> HOLD');
  });

  // 6. Dhaka Midnight Rollover & Feature Edge Cases
  const S_FEAT = `S-AUD-FEAT-${RUN_ID}`;
  await check('6. Dhaka midnight rollover (txn.hour, first_seen_days, hold capacity), missing grouping keys=null, payers_60m vs senders_to_cp_60m, last_memo=null', async () => {
    const startRes = await postEvent({
      session_id: S_FEAT,
      seq: 1,
      type: 'SESSION_START',
      ts: '2026-12-10T23:50:00+06:00',
      received_at: '2026-12-10T23:50:00+06:00',
      config: {
        night_start: '2026-12-10T23:50:00+06:00',
        night_end: '2026-12-11T04:00:00+06:00',
        hold_capacity_per_hour: 1,
        gap_timeout_ms: 1500,
        accounts: [
          { account_id: 'A-1', customer_id: 'C-1', balance: 100000 },
          { account_id: 'A-2', customer_id: 'C-2', balance: 100000 },
        ],
        rules: {
          version: 'R-FEAT-1',
          default: { decision: 'APPROVE', reason: 'NONE' },
          rules: [
            {
              id: 'R-HOLD-ALL',
              priority: 10,
              enabled: true,
              text: 'If the amount is 1000 Taka or more, hold it for the analysts as mule activity, and keep checking the rest.',
            },
            {
              id: 'R-PROBE-FACTS',
              priority: 20,
              enabled: true,
              text: 'If the Dhaka hour of the transaction is 99, or the days since the customer first paid the payee is 999, or the number of earlier card payments of the same card in the 30 minutes before this event is 99, or the number of earlier failed logins of the same device in the 30 minutes before this event is 99, or the number of distinct senders to the same payee account in the 30 minutes before this event (including this event) is 99, or the number of earlier distinct payers to the same payee account in the 60 minutes before this event (excluding this event) is 99, or the number of distinct senders to the same payee account in the 60 minutes before this event (including this event) is 99, or the memo of the latest earlier transfer of the same account contains any of these, ignoring case: "magic", or whether the transaction location is the customer home location is false, decline it as card testing, and keep checking the rest.',
            },
          ],
        },
      },
    });
    assertEqual(startRes.status, 200, 'S_FEAT start');

    // seq 2: 23:55+06:00 A-1 -> X-PAYEE with memo "older memo", first_seen "2026-12-09" -> HOLD (hour 23 capacity=1 used)
    const r2 = await postEvent({
      session_id: S_FEAT,
      seq: 2,
      type: 'TRANSFER',
      ts: '2026-12-10T23:55:00+06:00',
      received_at: '2026-12-10T23:55:00+06:00',
      customer: makeCustomer('C-1'),
      account_id: 'A-1',
      amount: 1000,
      rail: 'NPSB',
      device_id: 'D-1',
      geo: 'Dhaka',
      counterparty: {
        account_id: 'X-PAYEE',
        bank: 'City',
        name: 'Payee',
        first_seen: '2026-12-09',
      },
      memo: 'older memo',
    });
    assertEqual(r2.body.decision, 'HOLD', '23:55 -> HOLD');
    assertEqual(r2.body.facts['txn.hour'], 23, 'Dhaka hour 23');
    assertEqual(r2.body.facts['counterparty.first_seen_days'], 1, 'Dec 10 - Dec 09 = 1');
    assertEqual(r2.body.facts['f.card_30m'], null, 'Missing card_id -> f.card_30m must be null!');
    assertEqual(r2.body.facts['f.payers_60m'], 0, 'First transfer -> payers_60m = 0');
    assertEqual(r2.body.facts['f.senders_to_cp_60m'], 1, 'First transfer -> senders_to_cp_60m = 1');
    assertEqual(r2.body.facts['f.last_memo'], null, 'No prior transfer -> last_memo null');

    // seq 3: 23:58+06:00 A-1 -> X-PAYEE WITHOUT memo -> hits HOLD_CAPACITY_EXCEEDED in hour 23
    const r3 = await postEvent({
      session_id: S_FEAT,
      seq: 3,
      type: 'TRANSFER',
      ts: '2026-12-10T23:58:00+06:00',
      received_at: '2026-12-10T23:58:00+06:00',
      customer: makeCustomer('C-1'),
      account_id: 'A-1',
      amount: 1000,
      rail: 'NPSB',
      device_id: 'D-1',
      geo: 'Dhaka',
      counterparty: {
        account_id: 'X-PAYEE',
        bank: 'City',
        name: 'Payee',
        first_seen: '2026-12-09',
      },
      memo: null,
    });
    assertEqual(r3.body.decision, 'APPROVE', '23:58 capacity exceeded -> APPROVE');
    assertEqual(r3.body.reason_codes, ['HOLD_CAPACITY_EXCEEDED'], 'HOLD_CAPACITY_EXCEEDED');
    assertEqual(r3.body.facts['f.last_memo'], 'older memo', 'Latest earlier transfer seq 2 had older memo');

    // seq 4: 00:05+06:00 on Dec 11 -> A-2 -> X-PAYEE: txn.hour=0, first_seen_days=2, hold capacity resets -> HOLD!
    const r4 = await postEvent({
      session_id: S_FEAT,
      seq: 4,
      type: 'TRANSFER',
      ts: '2026-12-11T00:05:00+06:00',
      received_at: '2026-12-11T00:05:00+06:00',
      customer: makeCustomer('C-2'),
      account_id: 'A-2',
      amount: 1000,
      rail: 'NPSB',
      device_id: 'D-2',
      geo: 'Dhaka',
      counterparty: {
        account_id: 'X-PAYEE',
        bank: 'City',
        name: 'Payee',
        first_seen: '2026-12-09',
      },
      memo: 'from A-2',
    });
    assertEqual(r4.body.decision, 'HOLD', '00:05 capacity reset -> HOLD');
    assertEqual(r4.body.facts['txn.hour'], 0, 'Dhaka midnight hour 0');
    assertEqual(r4.body.facts['counterparty.first_seen_days'], 2, 'Dec 11 - Dec 09 = 2');
    assertEqual(r4.body.facts['f.payers_60m'], 1, 'A-1 paid X-PAYEE earlier -> payers_60m = 1');
    assertEqual(r4.body.facts['f.senders_to_cp_60m'], 2, 'A-1 + A-2 -> senders_to_cp_60m = 2');

    // seq 5: A-1 again -> f.last_memo MUST be null (latest transfer of A-1 was seq 3 with memo: null, NOT seq 2!)
    const r5 = await postEvent({
      session_id: S_FEAT,
      seq: 5,
      type: 'TRANSFER',
      ts: '2026-12-11T00:06:00+06:00',
      received_at: '2026-12-11T00:06:00+06:00',
      customer: makeCustomer('C-1'),
      account_id: 'A-1',
      amount: 500,
      rail: 'NPSB',
      device_id: 'D-1',
      geo: 'Dhaka',
      counterparty: {
        account_id: 'X-PAYEE',
        bank: 'City',
        name: 'Payee',
        first_seen: '2026-12-09',
      },
    });
    assertEqual(r5.body.facts['f.last_memo'], null, 'Latest transfer of A-1 (seq 3) had no memo -> null');

    // seq 6: BILL_PAY with undocumented extra geo -> f.dev_fail_30m = null, f.cp_senders_30m = null, txn.geo_is_home = null!
    const r6 = await postEvent({
      session_id: S_FEAT,
      seq: 6,
      type: 'BILL_PAY',
      ts: '2026-12-11T00:07:00+06:00',
      received_at: '2026-12-11T00:07:00+06:00',
      customer: makeCustomer('C-1'),
      account_id: 'A-1',
      amount: 200,
      biller_category: 'ELECTRICITY',
      geo: 'Chattogram', // undocumented on BILL_PAY!
    });
    assertEqual(r6.body.facts['f.dev_fail_30m'], null, 'Missing device_id -> null');
    assertEqual(r6.body.facts['f.cp_senders_30m'], null, 'Missing counterparty -> null');
    assertEqual(r6.body.facts['txn.geo_is_home'], null, 'BILL_PAY has no spec geo -> txn.geo_is_home = null');
  });

  // 7. Cascading OOO gaps + in-flight duplicate + key-reordered duplicate
  const S_OOO = `S-AUD-OOO-${RUN_ID}`;
  await check('7. Cascading OOO gaps (seq 2 & 5 missing while 3, 4, 6 concurrent <8s) + buffered duplicate + key-reordered duplicate', async () => {
    await postEvent({
      session_id: S_OOO,
      seq: 1,
      type: 'SESSION_START',
      ts: '2026-12-10T22:00:00+06:00',
      received_at: '2026-12-10T22:00:00+06:00',
      config: {
        night_start: '2026-12-10T22:00:00+06:00',
        night_end: '2026-12-11T04:00:00+06:00',
        hold_capacity_per_hour: 5,
        gap_timeout_ms: 1500,
        accounts: [{ account_id: 'A-1', customer_id: 'C-1', balance: 50000 }],
        rules: {
          version: 'R-OOO',
          default: { decision: 'APPROVE', reason: 'NONE' },
          rules: [],
        },
      },
    });

    const t0 = Date.now();
    const ev3 = {
      session_id: S_OOO,
      seq: 3,
      type: 'SIM_SWAP',
      ts: '2026-12-10T22:02:00+06:00',
      received_at: '2026-12-10T22:02:00+06:00',
      customer: makeCustomer('C-1'),
    };
    const ev4 = {
      session_id: S_OOO,
      seq: 4,
      type: 'SIM_SWAP',
      ts: '2026-12-10T22:03:00+06:00',
      received_at: '2026-12-10T22:03:00+06:00',
      customer: makeCustomer('C-1'),
    };
    const ev6 = {
      session_id: S_OOO,
      seq: 6,
      type: 'TRANSFER',
      ts: '2026-12-10T22:05:00+06:00',
      received_at: '2026-12-10T22:05:00+06:00',
      customer: makeCustomer('C-1'),
      account_id: 'A-1',
      amount: 1000,
      rail: 'NPSB',
      device_id: 'D-1',
      geo: 'Dhaka',
      counterparty: {
        account_id: 'X-1',
        bank: 'City',
        name: 'Payee',
        first_seen: null,
      },
    };

    // Send 3, 4, 6 concurrently + duplicate of buffered 6 concurrently!
    const p3 = postEvent(ev3);
    await sleep(30);
    const p4 = postEvent(ev4);
    await sleep(30);
    const p6a = postEvent(ev6);
    await sleep(30);
    const p6b = postEvent({
      amount: 1000,
      seq: 6,
      session_id: S_OOO,
      type: 'TRANSFER',
      ts: '2026-12-10T22:05:00+06:00',
      received_at: '2026-12-10T22:05:00+06:00',
      account_id: 'A-1',
      rail: 'NPSB',
      device_id: 'D-1',
      geo: 'Dhaka',
      customer: makeCustomer('C-1'),
      counterparty: {
        first_seen: null,
        name: 'Payee',
        bank: 'City',
        account_id: 'X-1',
      },
    });

    const [r3, r4, r6a, r6b] = await Promise.all([p3, p4, p6a, p6b]);
    const elapsed = Date.now() - t0;
    assert(elapsed < 7000, `Cascading gaps took ${elapsed}ms (must be < 7000ms)`);
    assertEqual(r3.status, 200, 'seq 3 status');
    assertEqual(r4.status, 200, 'seq 4 status');
    assertEqual(r6a.status, 200, 'seq 6a status');
    assertEqual(r6b.status, 200, 'seq 6b buffered duplicate status');
    assertEqual(r6b.body, r6a.body, 'Buffered duplicate must return identical body');

    // Dropped seq 2 and seq 5 arriving late -> 409 STALE_SEQ
    const late2 = await postEvent({ ...ev3, seq: 2, ts: '2026-12-10T22:01:00+06:00' });
    const late5 = await postEvent({ ...ev3, seq: 5, ts: '2026-12-10T22:04:00+06:00' });
    assertEqual(late2.status, 409, 'late seq 2 status');
    assertEqual(late2.body, { error: 'STALE_SEQ' }, 'late seq 2 STALE_SEQ');
    assertEqual(late5.status, 409, 'late seq 5 status');
    assertEqual(late5.body, { error: 'STALE_SEQ' }, 'late seq 5 STALE_SEQ');

    // Key-reordered duplicate of processed seq 6 -> 200 identical
    const reordered6 = await postEvent({
      counterparty: { account_id: 'X-1', first_seen: null, name: 'Payee', bank: 'City' },
      geo: 'Dhaka',
      device_id: 'D-1',
      rail: 'NPSB',
      amount: 1000,
      account_id: 'A-1',
      customer: makeCustomer('C-1'),
      type: 'TRANSFER',
      received_at: '2026-12-10T22:05:00+06:00',
      ts: '2026-12-10T22:05:00+06:00',
      seq: 6,
      session_id: S_OOO,
    });
    assertEqual(reordered6.status, 200, 'Key-reordered processed duplicate -> 200');
    assertEqual(reordered6.body, r6a.body, 'Must match original seq 6 response');
  });

  // 8. Multi-session isolation
  await check('8. Multi-session isolation (2 concurrent sessions sharing A-1, C-1, X-999)', async () => {
    const SA = `S-AUD-ISO-A-${RUN_ID}`;
    const SB = `S-AUD-ISO-B-${RUN_ID}`;

    const mkStart = (sid) => ({
      session_id: sid,
      seq: 1,
      type: 'SESSION_START',
      ts: '2026-12-10T22:00:00+06:00',
      received_at: '2026-12-10T22:00:00+06:00',
      config: {
        night_start: '2026-12-10T22:00:00+06:00',
        night_end: '2026-12-11T04:00:00+06:00',
        hold_capacity_per_hour: 5,
        gap_timeout_ms: 1500,
        accounts: [{ account_id: 'A-1', customer_id: 'C-1', balance: 50000 }],
        rules: {
          version: 'R-ISO',
          default: { decision: 'APPROVE', reason: 'NONE' },
          rules: [
            {
              id: 'R-FRAUD-FREEZE',
              priority: 10,
              enabled: true,
              text: 'If the payee is confirmed as a fraudster, decline it as mule activity, freeze the account, and don\'t check any further rules.',
            },
          ],
        },
      },
    });

    await Promise.all([postEvent(mkStart(SA)), postEvent(mkStart(SB))]);

    const txA = await postEvent({
      session_id: SA,
      seq: 2,
      type: 'TRANSFER',
      ts: '2026-12-10T22:01:00+06:00',
      received_at: '2026-12-10T22:01:00+06:00',
      customer: makeCustomer('C-1'),
      account_id: 'A-1',
      amount: 1000,
      rail: 'NPSB',
      device_id: 'D-1',
      geo: 'Dhaka',
      counterparty: { account_id: 'X-999', bank: 'City', name: 'Mule', first_seen: null },
    });
    assertEqual(txA.body.decision, 'APPROVE', 'SA seq 2 approved');

    // Mark X-999 as FRAUD in SA only
    await postEvent({
      session_id: SA,
      seq: 3,
      type: 'ANALYST_VERDICT',
      ts: '2026-12-10T22:02:00+06:00',
      received_at: '2026-12-10T22:02:00+06:00',
      ref_seq: 2,
      verdict: 'FRAUD',
    });

    // SA seq 4 freezes A-1 in SA
    const txA4 = await postEvent({
      session_id: SA,
      seq: 4,
      type: 'TRANSFER',
      ts: '2026-12-10T22:03:00+06:00',
      received_at: '2026-12-10T22:03:00+06:00',
      customer: makeCustomer('C-1'),
      account_id: 'A-1',
      amount: 1000,
      rail: 'NPSB',
      device_id: 'D-1',
      geo: 'Dhaka',
      counterparty: { account_id: 'X-999', bank: 'City', name: 'Mule', first_seen: null },
    });
    assertEqual(txA4.body.decision, 'DECLINE', 'SA seq 4 declined');
    assertEqual(txA4.body.actions, [{ type: 'FREEZE', account_id: 'A-1' }], 'SA frozen');

    // SB seq 2 to X-999 from A-1 must STILL be APPROVE with balance 49000!
    const txB = await postEvent({
      session_id: SB,
      seq: 2,
      type: 'TRANSFER',
      ts: '2026-12-10T22:04:00+06:00',
      received_at: '2026-12-10T22:04:00+06:00',
      customer: makeCustomer('C-1'),
      account_id: 'A-1',
      amount: 1000,
      rail: 'NPSB',
      device_id: 'D-1',
      geo: 'Dhaka',
      counterparty: { account_id: 'X-999', bank: 'City', name: 'Mule', first_seen: null },
    });
    assertEqual(txB.body.decision, 'APPROVE', 'SB must be isolated from SA');
    assertEqual(txB.body.balance_after, 49000, 'SB balance unaffected by SA');
    assertEqual(txB.body.facts['counterparty.confirmed_fraud'], false, 'SB confirmed_fraud is false');
  });

  // 9. 12+ Adversarial Natural-Language Rules compiled via real OpenRouter LLM
  const S_ADV = `S-AUD-ADV-${RUN_ID}`;
  await check('9. 12+ adversarial natural-language rules compiled via real OpenRouter LLM & verified for decisions + facts', async () => {
    const startRes = await postEvent({
      session_id: S_ADV,
      seq: 1,
      type: 'SESSION_START',
      ts: '2026-12-10T22:00:00+06:00',
      received_at: '2026-12-10T22:00:00+06:00',
      config: {
        night_start: '2026-12-10T22:00:00+06:00',
        night_end: '2026-12-11T04:00:00+06:00',
        hold_capacity_per_hour: 10,
        gap_timeout_ms: 1500,
        accounts: [
          { account_id: 'A-1', customer_id: 'C-1', balance: 200000 },
          { account_id: 'A-2', customer_id: 'C-2', balance: 200000 },
        ],
        rules: {
          version: 'R-ADV-12',
          default: { decision: 'APPROVE', reason: 'NONE' },
          rules: [
            {
              id: 'ADV-01',
              priority: 10,
              enabled: true,
              text: 'Hold it for the analysts as an account takeover when all of these are true: the customer has failed to log in 2 or more times in the 25 minutes before this event, and either the number of outgoing payments (transfers, MFS cash-outs, card payments or bill payments) from the same account in the 60 minutes before this event is at least 1 or the customer is aged 60 or more. Keep checking the rest.',
            },
            {
              id: 'ADV-02',
              priority: 20,
              enabled: true,
              text: 'If the number of earlier card payments of the same card in the 15 minutes before this event is 2 or more, and the number of earlier small card payments (100 Taka or less) of the same card in the 10 minutes before this event is at least 1, and it is not the case that the number of earlier card payments of the same card in the 5 minutes before this event is 0, then decline it as card testing, and keep checking the rest.',
            },
            {
              id: 'ADV-03',
              priority: 30,
              enabled: true,
              text: 'Decline it as mule activity when both the number of earlier MFS cash-outs of the same customer in the 60 minutes before this event is 2 or more and the number of earlier MFS cash-outs of the same account in the 10 minutes before this event is 1 or more. Keep checking the rest.',
            },
            {
              id: 'ADV-04',
              priority: 40,
              enabled: true,
              text: 'If the sum of outgoing payments (transfers, MFS cash-outs, card payments or bill payments) from the same account in the 30 minutes before this event (excluding this event) is 1000 Taka or more, and the sum of outgoing payments (transfers, MFS cash-outs, card payments or bill payments) from the same account in the 30 minutes before this event (including this event) is 5000 Taka or more, hold it for the analysts as dormant reactivation, and keep checking the rest.',
            },
            {
              id: 'ADV-05',
              priority: 50,
              enabled: true,
              text: 'If the number of earlier distinct payers to the same payee account in the 60 minutes before this event (excluding this event) is 1 or more, and the number of distinct senders to the same payee account in the 60 minutes before this event (including this event) is 2 or more, decline it as mule activity, and keep checking the rest.',
            },
            {
              id: 'ADV-06',
              priority: 60,
              enabled: true,
              text: 'If the number of earlier failed logins of the same device in the 30 minutes before this event is 1 or more, hold it for the analysts as an account takeover, and keep checking the rest.',
            },
            {
              id: 'ADV-07',
              priority: 70,
              enabled: true,
              text: 'If the memo of the latest earlier transfer or MFS cash-out of the same account contains any of these, ignoring case: "otp", "pin", hold it for the analysts as a social engineering scam, and keep checking the rest.',
            },
            {
              id: 'ADV-08',
              priority: 80,
              enabled: true,
              text: 'If the number of earlier bill payments of the same account in the 20 minutes before this event is 1 or more, approve it with no fraud reason, and keep checking the rest.',
            },
            {
              id: 'ADV-09',
              priority: 90,
              enabled: true,
              text: 'If the number of distinct MFS agents used by the same account in the 90 minutes before this event (including this event) is 2 or more, hold it for the analysts as mule activity, and keep checking the rest.',
            },
            {
              id: 'ADV-10',
              priority: 100,
              enabled: true,
              text: 'If the largest card payment of the same card in the 120 minutes before this event (including this event) is 5000 Taka or more, and the largest card payment of the same card in the 30 minutes before this event (excluding this event) is less than 2000 Taka, hold it for the analysts as card testing, and keep checking the rest.',
            },
            {
              id: 'ADV-11',
              priority: 110,
              enabled: true,
              text: 'If the customer has been inactive for 90 or more days before tonight, and either the rail is sent by RTGS or the amount is 20000 Taka or more, decline it as dormant reactivation, and keep checking the rest.',
            },
            {
              id: 'ADV-12',
              priority: 120,
              enabled: true,
              text: "If the customer's external credit risk score is 80 or more, decline it as an account takeover, and keep checking the rest.",
            },
          ],
        },
      },
    });
    assertEqual(startRes.status, 200, `Adversarial SESSION_START failed: ${JSON.stringify(startRes.body)}`);

    // Seed history:
    // seq 2, 3: 2 failed logins for C-1 on D-1 at 22:01, 22:02
    await postEvent({
      session_id: S_ADV,
      seq: 2,
      type: 'LOGIN',
      ts: '2026-12-10T22:01:00+06:00',
      received_at: '2026-12-10T22:01:00+06:00',
      customer: makeCustomer('C-1'),
      device_id: 'D-1',
      geo: 'Dhaka',
      success: false,
    });
    await postEvent({
      session_id: S_ADV,
      seq: 3,
      type: 'LOGIN',
      ts: '2026-12-10T22:02:00+06:00',
      received_at: '2026-12-10T22:02:00+06:00',
      customer: makeCustomer('C-1'),
      device_id: 'D-1',
      geo: 'Dhaka',
      success: false,
    });

    // seq 4: A-2 sends 1500 to X-MULE (memo "OTP help") at 22:03
    await postEvent({
      session_id: S_ADV,
      seq: 4,
      type: 'TRANSFER',
      ts: '2026-12-10T22:03:00+06:00',
      received_at: '2026-12-10T22:03:00+06:00',
      customer: makeCustomer('C-2'),
      account_id: 'A-2',
      amount: 1500,
      rail: 'NPSB',
      device_id: 'D-2',
      geo: 'Dhaka',
      counterparty: { account_id: 'X-MULE', bank: 'City', name: 'Mule', first_seen: null },
      memo: 'OTP help',
    });

    // seq 5: A-1 sends MFS_CASHOUT 1500 at 22:04 with memo "send otp"
    await postEvent({
      session_id: S_ADV,
      seq: 5,
      type: 'MFS_CASHOUT',
      ts: '2026-12-10T22:04:00+06:00',
      received_at: '2026-12-10T22:04:00+06:00',
      customer: makeCustomer('C-1'),
      account_id: 'A-1',
      amount: 1500,
      agent_id: 'AG-1',
      geo: 'Dhaka',
      memo: 'send otp',
    });

    // seq 6: A-1 sends TRANSFER 4000 to X-MULE on D-1 -> triggers ADV-01, ADV-04, ADV-05, ADV-06, ADV-07!
    // Must NOT trigger ADV-12 (undefined credit risk score), and unknown.* must NOT appear in facts!
    const probeTx = await postEvent({
      session_id: S_ADV,
      seq: 6,
      type: 'TRANSFER',
      ts: '2026-12-10T22:05:00+06:00',
      received_at: '2026-12-10T22:05:00+06:00',
      customer: makeCustomer('C-1'),
      account_id: 'A-1',
      amount: 4000,
      rail: 'NPSB',
      device_id: 'D-1',
      geo: 'Dhaka',
      counterparty: { account_id: 'X-MULE', bank: 'City', name: 'Mule', first_seen: null },
    });

    assertEqual(probeTx.status, 200, 'Probe transfer status');
    assertEqual(probeTx.body.decision, 'DECLINE', 'Probe transfer decision DECLINE (via ADV-05)');
    assertEqual(
      probeTx.body.matched_rules,
      ['ADV-01', 'ADV-04', 'ADV-05', 'ADV-06', 'ADV-07'],
      'Exact matched adversarial rules on probe transfer',
    );
    assertEqual(
      probeTx.body.facts['f.failed_25m'],
      2,
      'f.failed_25m must be 2',
    );
    assertEqual(
      probeTx.body.facts['f.out_cnt_60m'],
      1,
      'f.out_cnt_60m must be 1',
    );
    assertEqual(
      probeTx.body.facts['f.out_sum_30m'],
      1500,
      'f.out_sum_30m must be 1500',
    );
    assertEqual(
      probeTx.body.facts['f.out_sum_30m_inc'],
      5500,
      'f.out_sum_30m_inc must be 5500',
    );
    assertEqual(
      probeTx.body.facts['f.payers_60m'],
      1,
      'f.payers_60m must be 1',
    );
    assertEqual(
      probeTx.body.facts['f.senders_to_cp_60m'],
      2,
      'f.senders_to_cp_60m must be 2',
    );
    assertEqual(
      probeTx.body.facts['f.dev_fail_30m'],
      2,
      'f.dev_fail_30m must be 2',
    );
    assertEqual(
      probeTx.body.facts['f.last_out_memo'],
      'send otp',
      'f.last_out_memo must be "send otp"',
    );
    for (const k of Object.keys(probeTx.body.facts)) {
      assert(!k.startsWith('unknown.'), `Unknown keyword "${k}" leaked into facts!`);
    }

    // seq 7 & 8: 2 small card txns (<= 100) on CARD-1 at 22:06, 22:07
    await postEvent({
      session_id: S_ADV,
      seq: 7,
      type: 'CARD_TXN',
      ts: '2026-12-10T22:06:00+06:00',
      received_at: '2026-12-10T22:06:00+06:00',
      customer: makeCustomer('C-1'),
      account_id: 'A-1',
      amount: 50,
      card_id: 'CARD-1',
      merchant: { id: 'M-1', category: 'GROCERY', country: 'BD' },
      entry_mode: 'ONLINE',
    });
    await postEvent({
      session_id: S_ADV,
      seq: 8,
      type: 'CARD_TXN',
      ts: '2026-12-10T22:07:00+06:00',
      received_at: '2026-12-10T22:07:00+06:00',
      customer: makeCustomer('C-1'),
      account_id: 'A-1',
      amount: 80,
      card_id: 'CARD-1',
      merchant: { id: 'M-1', category: 'GROCERY', country: 'BD' },
      entry_mode: 'ONLINE',
    });

    // seq 9: CARD_TXN 6000 on CARD-1 at 22:08 -> triggers ADV-01, ADV-02, ADV-04, ADV-10!
    // (ADV-07 does NOT match because latest TRANSFER/MFS_CASHOUT seq 6 had no memo -> f.last_out_memo is null)
    const probeCard = await postEvent({
      session_id: S_ADV,
      seq: 9,
      type: 'CARD_TXN',
      ts: '2026-12-10T22:08:00+06:00',
      received_at: '2026-12-10T22:08:00+06:00',
      customer: makeCustomer('C-1'),
      account_id: 'A-1',
      amount: 6000,
      card_id: 'CARD-1',
      merchant: { id: 'M-1', category: 'GROCERY', country: 'BD' },
      entry_mode: 'ONLINE',
    });
    assertEqual(probeCard.status, 200, 'Probe card status');
    assertEqual(
      probeCard.body.matched_rules,
      ['ADV-01', 'ADV-02', 'ADV-04', 'ADV-10'],
      'Exact matched adversarial rules on card txn',
    );
    assertEqual(probeCard.body.facts['f.last_out_memo'], null, 'f.last_out_memo is null after seq 6 without memo');
    assertEqual(probeCard.body.facts['f.card_txn_15m'], 2, 'f.card_txn_15m');
    assertEqual(probeCard.body.facts['f.card_cnt_5m'], 2, 'f.card_cnt_5m');
    assertEqual(probeCard.body.facts['f.small_card_10m'], 2, 'f.small_card_10m');
    assertEqual(probeCard.body.facts['f.card_max_120m'], 6000, 'f.card_max_120m (inclusive)');
    assertEqual(probeCard.body.facts['f.card_max_30m'], 80, 'f.card_max_30m (exclusive)');
    assertEqual(probeCard.body.facts['f.cash_count_60m'], 1, 'f.cash_count_60m');
  });

  console.log('\n===================================');
  console.log(`🎯 HARD AUDIT PASSED: ${passed} | ❌ FAILED: ${failed}`);
  console.log('===================================');
  process.exit(failed > 0 ? 1 : 0);
}

runHardAudit().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
