const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';

let passed = 0;
let failed = 0;
let maxLatencyMs = 0;

const mkCustomer = (id, geo = 'Dhaka') => ({
    id,
    segment: 'SALARIED',
    age_band: '26-35',
    account_age_days: 700,
    last_active_days: 2,
    avg_monthly_out: 30000,
    home_geo: geo,
});

async function callDecide(label, event, expectedStatus, checkFn) {
    const start = Date.now();
    try {
        const res = await fetch(`${BASE_URL}/decide`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(event),
        });
        const elapsed = Date.now() - start;
        if (elapsed > maxLatencyMs) maxLatencyMs = elapsed;

        const body = await res.json();
        if (elapsed > 8000) {
            throw new Error(`TIMEOUT BREACH: took ${elapsed}ms (>8000ms limit)!`);
        }
        if (res.status !== expectedStatus) {
            throw new Error(`Expected HTTP ${expectedStatus}, got ${res.status}. Body: ${JSON.stringify(body)}`);
        }
        if (checkFn) checkFn(body);
        console.log(`✅ PASS [${elapsed}ms]: ${label}`);
        passed++;
        return body;
    } catch (err) {
        const elapsed = Date.now() - start;
        console.log(`❌ FAIL [${elapsed}ms]: ${label}\n   -> ${err.message}`);
        failed++;
        return null;
    }
}

function assertEqual(actual, expected, msg) {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        throw new Error(`${msg} | Expected: ${JSON.stringify(expected)}, Got: ${JSON.stringify(actual)}`);
    }
}

// ============================================================================
// NIGHT 1: CARD_TXN (f.small_card_10m + inclusive f.card_max_120m + unknown keyword + empty `in`)
// ============================================================================
async function runNight1() {
    const sid = 'S-PAR-CARD-1';
    const cust = mkCustomer('C-P1');

    await callDecide('N1.1 SESSION_START (Card Testing + Unknown Fact + Empty in)', {
        session_id: sid, seq: 1, type: 'SESSION_START',
        ts: '2026-12-10T22:00:00+06:00', received_at: '2026-12-10T22:00:00+06:00',
        config: {
            night_start: '2026-12-10T22:00:00+06:00', night_end: '2026-12-11T04:00:00+06:00',
            hold_capacity_per_hour: 5, gap_timeout_ms: 1500,
            accounts: [{ account_id: 'A-P1', customer_id: 'C-P1', balance: 50000 }],
            rules: {
                version: 'R-CARD-1', default: { decision: 'APPROVE', reason: 'NONE' },
                rules: [
                    {
                        id: 'R-UNKNOWN-FACT', priority: 5, enabled: true,
                        text: "If the customer's external credit risk score is 50 or more, decline it as card testing, and don't check any further rules.",
                    },
                    {
                        id: 'R-EMPTY-IN', priority: 6, enabled: true,
                        text: "If the merchant's country is one of an empty list of values, which is never true, decline it as card testing, and don't check any further rules.",
                    },
                    {
                        id: 'R-CARD-TEST', priority: 10, enabled: true,
                        text: "Decline it as card testing and don't check any further rules when both of these hold: the number of earlier card payments of the same card whose amount is 100 Taka or less in the 10 minutes before this event is 2 or more, and the largest amount among card payments of the same card in the 120 minutes before this event (including this event) is 5000 Taka or more.",
                    },
                ],
            },
        },
    }, 200);

    const cardBase = (seq, min, amount) => ({
        session_id: sid, seq, type: 'CARD_TXN',
        ts: `2026-12-10T22:${min}:00+06:00`, received_at: `2026-12-10T22:${min}:01+06:00`,
        customer: cust, account_id: 'A-P1', amount, card_id: 'CARD-99',
        merchant: { id: 'M-1', category: 'ELECTRONICS', country: 'BD' }, entry_mode: 'ONLINE',
    });

    await callDecide('N1.2 Small card txn #1 (50 Taka -> APPROVE)', cardBase(2, '01', 50), 200, (b) => {
        assertEqual(b.decision, 'APPROVE', '1st small txn approves');
        assertEqual(b.facts['f.small_card_10m'], 0, 'f.small_card_10m should be 0');
        assertEqual(b.facts['f.card_max_120m'], 50, 'f.card_max_120m includes current 50');
    });

    await callDecide('N1.3 Small card txn #2 (100 Taka -> APPROVE)', cardBase(3, '03', 100), 200, (b) => {
        assertEqual(b.decision, 'APPROVE', '2nd small txn approves');
        assertEqual(b.facts['f.small_card_10m'], 1, 'f.small_card_10m should be 1');
        assertEqual(b.facts['f.card_max_120m'], 100, 'f.card_max_120m should be 100');
    });

    await callDecide('N1.4 Large card txn (6000 Taka -> DECLINE CARD_TESTING)', cardBase(4, '05', 6000), 200, (b) => {
        assertEqual(b.decision, 'DECLINE', 'Must decline as card testing');
        assertEqual(b.reason_codes, ['CARD_TESTING'], 'Reason CARD_TESTING');
        assertEqual(b.matched_rules, ['R-CARD-TEST'], 'Matched R-CARD-TEST');
        assertEqual(b.facts['f.small_card_10m'], 2, '2 earlier small txns');
        assertEqual(b.facts['f.card_max_120m'], 6000, 'Inclusive max must be 6000');
    });
}

// ============================================================================
// NIGHT 2: MFS_CASHOUT (inclusive f.agents_90m + string type override `"2000"`)
// ============================================================================
async function runNight2() {
    const sid = 'S-PAR-MFS-2';
    const cust = mkCustomer('C-P2');

    await callDecide('N2.1 SESSION_START (MFS Agents + String Type Override)', {
        session_id: sid, seq: 1, type: 'SESSION_START',
        ts: '2026-12-10T22:00:00+06:00', received_at: '2026-12-10T22:00:00+06:00',
        config: {
            night_start: '2026-12-10T22:00:00+06:00', night_end: '2026-12-11T04:00:00+06:00',
            hold_capacity_per_hour: 5, gap_timeout_ms: 1500,
            accounts: [{ account_id: 'A-P2', customer_id: 'C-P2', balance: 50000 }],
            rules: {
                version: 'R-MFS-1', default: { decision: 'APPROVE', reason: 'NONE' },
                rules: [
                    {
                        id: 'R-STR-TRAP', priority: 5, enabled: true,
                        text: 'If the amount equals the string "2000", decline it as mule activity, and don\'t check any further rules.',
                    },
                    {
                        id: 'R-AGENTS', priority: 10, enabled: true,
                        text: 'If the number of different MFS agents among the earlier MFS cash-outs of the same account in the 90 minutes before this event (including this event) is 2 or more, hold it for the analysts as mule activity, and keep checking the rest.',
                    },
                ],
            },
        },
    }, 200);

    await callDecide('N2.2 MFS Cashout Agent 1 (amount 2000 -> string trap fails -> APPROVE)', {
        session_id: sid, seq: 2, type: 'MFS_CASHOUT',
        ts: '2026-12-10T22:10:00+06:00', received_at: '2026-12-10T22:10:01+06:00',
        customer: cust, account_id: 'A-P2', amount: 2000, agent_id: 'AG-01', geo: 'Dhaka',
    }, 200, (b) => {
        assertEqual(b.decision, 'APPROVE', 'String "2000" must not match number 2000');
        assertEqual(b.facts['f.agents_90m'], 1, 'Inclusive distinct agents = 1');
    });

    await callDecide('N2.3 MFS Cashout Agent 2 -> HOLD MULE_ACTIVITY', {
        session_id: sid, seq: 3, type: 'MFS_CASHOUT',
        ts: '2026-12-10T22:20:00+06:00', received_at: '2026-12-10T22:20:01+06:00',
        customer: cust, account_id: 'A-P2', amount: 2000, agent_id: 'AG-02', geo: 'Dhaka',
    }, 200, (b) => {
        assertEqual(b.decision, 'HOLD', '2 distinct agents -> HOLD');
        assertEqual(b.reason_codes, ['MULE_ACTIVITY'], 'Reason MULE_ACTIVITY');
        assertEqual(b.facts['f.agents_90m'], 2, 'Inclusive distinct agents = 2');
    });
}

// ============================================================================
// NIGHT 3: PASSWORD_RESET + DEVICE_CHANGE + BENEFICIARY_ADD + mid-night RULES_UPDATE
// ============================================================================
async function runNight3() {
    const sid = 'S-PAR-ATO-3';
    const cust = mkCustomer('C-P3');

    await callDecide('N3.1 SESSION_START (Empty rules initially)', {
        session_id: sid, seq: 1, type: 'SESSION_START',
        ts: '2026-12-10T22:00:00+06:00', received_at: '2026-12-10T22:00:00+06:00',
        config: {
            night_start: '2026-12-10T22:00:00+06:00', night_end: '2026-12-11T04:00:00+06:00',
            hold_capacity_per_hour: 5, gap_timeout_ms: 1500,
            accounts: [{ account_id: 'A-P3', customer_id: 'C-P3', balance: 50000 }],
            rules: { version: 'R-EMPTY', default: { decision: 'APPROVE', reason: 'NONE' }, rules: [] },
        },
    }, 200);

    await callDecide('N3.2 PASSWORD_RESET (CALL_CENTER)', {
        session_id: sid, seq: 2, type: 'PASSWORD_RESET',
        ts: '2026-12-10T22:02:00+06:00', received_at: '2026-12-10T22:02:01+06:00',
        customer: cust, device_id: 'D-NEW', method: 'CALL_CENTER',
    }, 200);

    await callDecide('N3.3 DEVICE_CHANGE (D-OLD -> D-NEW)', {
        session_id: sid, seq: 3, type: 'DEVICE_CHANGE',
        ts: '2026-12-10T22:04:00+06:00', received_at: '2026-12-10T22:04:01+06:00',
        customer: cust, old_device_id: 'D-OLD', new_device_id: 'D-NEW',
    }, 200);

    await callDecide('N3.4 BENEFICIARY_ADD (X-777)', {
        session_id: sid, seq: 4, type: 'BENEFICIARY_ADD',
        ts: '2026-12-10T22:05:00+06:00', received_at: '2026-12-10T22:05:01+06:00',
        customer: cust, beneficiary: { account_id: 'X-777', bank: 'City', name: 'Mule' },
    }, 200);

    await callDecide('N3.5 RULES_UPDATE reading history from BEFORE update', {
        session_id: sid, seq: 5, type: 'RULES_UPDATE',
        ts: '2026-12-10T22:10:00+06:00', received_at: '2026-12-10T22:10:00+06:00',
        rules: {
            version: 'R-ATO-LIVE', default: { decision: 'APPROVE', reason: 'NONE' },
            rules: [
                {
                    id: 'R-ATO-CHAIN', priority: 10, enabled: true,
                    text: 'If all of these hold: the method of the customer\'s latest earlier password reset equals "CALL_CENTER", the new device of the customer\'s latest earlier device change equals "D-NEW", and full minutes since this customer last added this payee as a beneficiary is 15 or less, then decline it as an account takeover, freeze the account, and don\'t check any further rules.',
                },
            ],
        },
    }, 200);

    await callDecide('N3.6 TRANSFER to X-777 at 22:15 (10 mins after ben add -> DECLINE + FREEZE)', {
        session_id: sid, seq: 6, type: 'TRANSFER',
        ts: '2026-12-10T22:15:00+06:00', received_at: '2026-12-10T22:15:01+06:00',
        customer: cust, account_id: 'A-P3', amount: 8000, rail: 'NPSB',
        device_id: 'D-NEW', geo: 'Dhaka',
        counterparty: { account_id: 'X-777', bank: 'City', name: 'Mule', first_seen: null },
    }, 200, (b) => {
        assertEqual(b.decision, 'DECLINE', 'Must decline ATO chain');
        assertEqual(b.actions, [{ type: 'FREEZE', account_id: 'A-P3' }], 'Must freeze A-P3');
        assertEqual(b.facts['f.last_reset_method'], 'CALL_CENTER', 'f.last_reset_method');
        assertEqual(b.facts['f.new_device'], 'D-NEW', 'f.new_device');
        assertEqual(b.facts['counterparty.mins_since_beneficiary_add'], 10, 'mins_since_beneficiary_add = 10');
    });
}

// ============================================================================
// NIGHT 4: Empty `all` (always true) overriding default DECLINE + BILL_PAY (txn.geo_is_home = null)
// ============================================================================
async function runNight4() {
    const sid = 'S-PAR-EMPTY-4';
    const cust = mkCustomer('C-P4');

    await callDecide('N4.1 SESSION_START (Empty all: [] + BILL_PAY geo_is_home null)', {
        session_id: sid, seq: 1, type: 'SESSION_START',
        ts: '2026-12-10T22:00:00+06:00', received_at: '2026-12-10T22:00:00+06:00',
        config: {
            night_start: '2026-12-10T22:00:00+06:00', night_end: '2026-12-11T04:00:00+06:00',
            hold_capacity_per_hour: 5, gap_timeout_ms: 1500,
            accounts: [{ account_id: 'A-P4', customer_id: 'C-P4', balance: 50000 }],
            rules: {
                version: 'R-EMPTY-ALL', default: { decision: 'DECLINE', reason: 'ACCOUNT_TAKEOVER' },
                rules: [
                    {
                        id: 'R-ALWAYS-OK', priority: 10, enabled: true,
                        text: 'If all of an empty list of conditions are met, which is always true, approve it with no fraud reason, and keep checking the rest.',
                    },
                    {
                        id: 'R-GEO-CHECK', priority: 20, enabled: true,
                        text: "If whether the transaction location is the customer's home location equals false, decline it as dormant reactivation, and don't check any further rules.",
                    },
                ],
            },
        },
    }, 200);

    await callDecide('N4.2 BILL_PAY (no geo -> txn.geo_is_home is null, R-ALWAYS-OK approves)', {
        session_id: sid, seq: 2, type: 'BILL_PAY',
        ts: '2026-12-10T22:05:00+06:00', received_at: '2026-12-10T22:05:01+06:00',
        customer: cust, account_id: 'A-P4', amount: 1500, biller_category: 'ELECTRICITY',
    }, 200, (b) => {
        assertEqual(b.decision, 'APPROVE', 'Empty all must match and approve');
        assertEqual(b.reason_codes, ['NONE'], 'Reason must be NONE');
        assertEqual(b.matched_rules, ['R-ALWAYS-OK'], 'Only R-ALWAYS-OK matches');
        assertEqual(b.facts['txn.geo_is_home'], null, 'BILL_PAY has no geo so txn.geo_is_home must be null');
    });
}

// ============================================================================
// NIGHT 5 & NIGHT 6: Parallel LLM Compilation Load Check (Complex Multi-branch Rules)
// ============================================================================
async function runParallelLoadNight(idx) {
    const sid = `S-PAR-LOAD-${idx}`;
    const cust = mkCustomer(`C-L${idx}`, 'Chattogram');

    await callDecide(`N${idx}.1 Parallel SESSION_START (Nested all/any/not + Enum wording)`, {
        session_id: sid, seq: 1, type: 'SESSION_START',
        ts: '2026-12-10T23:00:00+06:00', received_at: '2026-12-10T23:00:00+06:00',
        config: {
            night_start: '2026-12-10T23:00:00+06:00', night_end: '2026-12-11T04:00:00+06:00',
            hold_capacity_per_hour: 5, gap_timeout_ms: 1500,
            accounts: [{ account_id: `A-L${idx}`, customer_id: `C-L${idx}`, balance: 100000 }],
            rules: {
                version: `R-LOAD-${idx}`, default: { decision: 'APPROVE', reason: 'NONE' },
                rules: [
                    {
                        id: 'R-NESTED', priority: 10, enabled: true,
                        text: 'Hold it for the analysts as a dormant reactivation and keep checking the rest when all of these hold: the transfer was sent by RTGS, the hour of the transaction in Dhaka is 23 or more, and it is not the case that either the customer is in the elderly segment or the customer is aged 60 or more.',
                    },
                ],
            },
        },
    }, 200);

    await callDecide(`N${idx}.2 RTGS Transfer at 23:10 -> HOLD DORMANT_REACTIVATION`, {
        session_id: sid, seq: 2, type: 'TRANSFER',
        ts: '2026-12-10T23:10:00+06:00', received_at: '2026-12-10T23:10:01+06:00',
        customer: cust, account_id: `A-L${idx}`, amount: 25000, rail: 'RTGS',
        device_id: 'D1', geo: 'Dhaka',
        counterparty: { account_id: 'X-RTGS', bank: 'Prime', name: 'Corp', first_seen: '2025-01-01' },
    }, 200, (b) => {
        assertEqual(b.decision, 'HOLD', 'Nested rule must HOLD');
        assertEqual(b.reason_codes, ['DORMANT_REACTIVATION'], 'Reason DORMANT_REACTIVATION');
        assertEqual(b.facts['txn.hour'], 23, 'Dhaka hour must be 23');
    });
}

async function main() {
    console.log(`🚀 Firing 6 PARALLEL NIGHTS against ${BASE_URL}...\n`);
    const t0 = Date.now();

    await Promise.all([
        runNight1(),
        runNight2(),
        runNight3(),
        runNight4(),
        runParallelLoadNight(5),
        runParallelLoadNight(6),
    ]);

    console.log('\n=================================================');
    console.log(`🎯 PASSED: ${passed} | ❌ FAILED: ${failed}`);
    console.log(`⏱️  Max Single-Request Latency: ${maxLatencyMs}ms (Limit: 8000ms)`);
    console.log(`⏱️  Total Wall Time for 6 Parallel Nights: ${Date.now() - t0}ms`);
    console.log('=================================================');
}

main();