const BASE_URL = 'http://localhost:3000';
const RUN_ID = Date.now().toString(36);
const UNIQUE_AMOUNT = 10000 + (Date.now() % 80000);

const RULE_TEXT = `If the amount is ${UNIQUE_AMOUNT} Taka or more, hold it for the analysts as mule activity, and keep checking the rest.`;

let passed = 0;
let failed = 0;

function assert(cond, msg) {
  if (!cond) {
    throw new Error(msg);
  }
}

function assertEqual(actual, expected, msg) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(
      `${msg} | Expected: ${JSON.stringify(expected)}, Got: ${JSON.stringify(actual)}`,
    );
  }
}

async function postDecide(payload) {
  const t0 = performance.now();
  const res = await fetch(`${BASE_URL}/decide`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const elapsedMs = performance.now() - t0;
  const body = await res.json();
  return { status: res.status, body, elapsedMs };
}

function makeStart(sessionId, ruleId, priority) {
  return {
    session_id: sessionId,
    seq: 1,
    type: 'SESSION_START',
    ts: '2026-12-10T22:00:00+06:00',
    received_at: '2026-12-10T22:00:00+06:00',
    config: {
      night_start: '2026-12-10T22:00:00+06:00',
      night_end: '2026-12-11T04:00:00+06:00',
      hold_capacity_per_hour: 5,
      gap_timeout_ms: 1500,
      accounts: [{ account_id: 'A-1', customer_id: 'C-1', balance: 500000 }],
      rules: {
        version: `R-${ruleId}`,
        default: { decision: 'APPROVE', reason: 'NONE' },
        rules: [
          {
            id: ruleId,
            priority,
            enabled: true,
            text: RULE_TEXT,
          },
        ],
      },
    },
  };
}

function makeTransfer(sessionId, seq) {
  return {
    session_id: sessionId,
    seq,
    type: 'TRANSFER',
    ts: '2026-12-10T22:05:00+06:00',
    received_at: '2026-12-10T22:05:00+06:00',
    customer: {
      id: 'C-1',
      segment: 'SALARIED',
      age_band: '26-35',
      account_age_days: 365,
      last_active_days: 1,
      avg_monthly_out: 10000,
      home_geo: 'Dhaka',
    },
    account_id: 'A-1',
    amount: UNIQUE_AMOUNT,
    rail: 'NPSB',
    device_id: 'D-1',
    geo: 'Dhaka',
    counterparty: {
      account_id: 'X-1',
      bank: 'City Bank',
      name: 'Payee',
      first_seen: null,
    },
  };
}

async function run() {
  console.log(`🚀 Starting Coalescing & Cache Hit Test (run=${RUN_ID}, threshold=${UNIQUE_AMOUNT})...\n`);

  // Warm up keep-alive TCP connection via /health
  const h = await fetch(`${BASE_URL}/health`);
  assert(h.status === 200, 'Health check must be 200');

  const SA = `S-COA-A-${RUN_ID}`;
  const SB = `S-COA-B-${RUN_ID}`;
  const SC = `S-COA-C-${RUN_ID}`;

  try {
    // 1. Two concurrent SESSION_START requests with identical text, different session_id/rule_id/priority
    const [rA, rB] = await Promise.all([
      postDecide(makeStart(SA, 'R-COA-A', 10)),
      postDecide(makeStart(SB, 'R-COA-B', 20)),
    ]);

    assertEqual(rA.status, 200, 'Session A start status');
    assertEqual(rA.body.decision, 'ACK', 'Session A ACK');
    assertEqual(rB.status, 200, 'Session B start status');
    assertEqual(rB.body.decision, 'ACK', 'Session B ACK');
    console.log(
      `✅ PASS: 1. Concurrent SESSION_STARTs coalesced cleanly (A=${rA.elapsedMs.toFixed(1)}ms, B=${rB.elapsedMs.toFixed(1)}ms)`,
    );
    passed++;

    // 2. Verify each session outputs its own rule id in matched_rules
    const [txA, txB] = await Promise.all([
      postDecide(makeTransfer(SA, 2)),
      postDecide(makeTransfer(SB, 2)),
    ]);

    assertEqual(txA.status, 200, 'Transfer A status');
    assertEqual(txA.body.decision, 'HOLD', 'Transfer A HOLD');
    assertEqual(txA.body.matched_rules, ['R-COA-A'], 'Session A matched_rules');

    assertEqual(txB.status, 200, 'Transfer B status');
    assertEqual(txB.body.decision, 'HOLD', 'Transfer B HOLD');
    assertEqual(txB.body.matched_rules, ['R-COA-B'], 'Session B matched_rules');
    console.log('✅ PASS: 2. Each session preserved its own rule id ("R-COA-A" vs "R-COA-B")');
    passed++;

    // 3. Third sequential SESSION_START -> must hit LRU cache in < 10ms and use R-COA-C
    const rC = await postDecide(makeStart(SC, 'R-COA-C', 30));
    assertEqual(rC.status, 200, 'Session C start status');
    assertEqual(rC.body.decision, 'ACK', 'Session C ACK');
    assert(
      rC.elapsedMs < 10,
      `Expected cache-hit SESSION_START in < 10ms, took ${rC.elapsedMs.toFixed(2)}ms`,
    );

    const txC = await postDecide(makeTransfer(SC, 2));
    assertEqual(txC.status, 200, 'Transfer C status');
    assertEqual(txC.body.decision, 'HOLD', 'Transfer C HOLD');
    assertEqual(txC.body.matched_rules, ['R-COA-C'], 'Session C matched_rules');
    console.log(
      `✅ PASS: 3. Sequential 3rd SESSION_START hit LRU cache in ${rC.elapsedMs.toFixed(2)}ms (<10ms) and matched ["R-COA-C"]`,
    );
    passed++;
  } catch (err) {
    console.error(`❌ FAIL: ${err.message}`);
    failed++;
  }

  console.log('\n===================================');
  console.log(`🎯 COALESCE/CACHE PASSED: ${passed} | ❌ FAILED: ${failed}`);
  console.log('===================================');
  if (failed > 0) {
    process.exitCode = 1;
  }
}

run();
