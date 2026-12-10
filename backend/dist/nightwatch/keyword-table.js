export const KNOWN_BUILTIN_FACTS = new Set([
    'account.balance',
    'txn.hour',
    'txn.geo_is_home',
    'txn.amount_pct_of_monthly_avg',
    'counterparty.is_new',
    'counterparty.first_seen_days',
    'counterparty.confirmed_fraud',
    'counterparty.mins_since_beneficiary_add',
]);
const OUTGOING_TYPES = [
    'TRANSFER',
    'MFS_CASHOUT',
    'CARD_TXN',
    'BILL_PAY',
];
export const FEATURE_DEFS = {
    'f.agents_90m': {
        keyPath: 'account_id',
        eventTypes: ['MFS_CASHOUT'],
        windowMins: 90,
        includeCurrent: true,
        agg: 'distinct_count',
        fieldPath: 'agent_id',
        emptyVal: 0,
    },
    'f.bills_20m': {
        keyPath: 'account_id',
        eventTypes: ['BILL_PAY'],
        windowMins: 20,
        includeCurrent: false,
        agg: 'count',
        emptyVal: 0,
    },
    'f.card_30m': {
        keyPath: 'card_id',
        eventTypes: ['CARD_TXN'],
        windowMins: 30,
        includeCurrent: false,
        agg: 'count',
        emptyVal: 0,
    },
    'f.card_cnt_5m': {
        keyPath: 'card_id',
        eventTypes: ['CARD_TXN'],
        windowMins: 5,
        includeCurrent: false,
        agg: 'count',
        emptyVal: 0,
    },
    'f.card_count_10m': {
        keyPath: 'card_id',
        eventTypes: ['CARD_TXN'],
        windowMins: 10,
        includeCurrent: false,
        agg: 'count',
        emptyVal: 0,
    },
    'f.card_max_120m': {
        keyPath: 'card_id',
        eventTypes: ['CARD_TXN'],
        windowMins: 120,
        includeCurrent: true,
        agg: 'max',
        fieldPath: 'amount',
        emptyVal: null,
    },
    'f.card_max_30m': {
        keyPath: 'card_id',
        eventTypes: ['CARD_TXN'],
        windowMins: 30,
        includeCurrent: false,
        agg: 'max',
        fieldPath: 'amount',
        emptyVal: null,
    },
    'f.card_txn_15m': {
        keyPath: 'card_id',
        eventTypes: ['CARD_TXN'],
        windowMins: 15,
        includeCurrent: false,
        agg: 'count',
        emptyVal: 0,
    },
    'f.cash_count_60m': {
        keyPath: 'customer.id',
        eventTypes: ['MFS_CASHOUT'],
        windowMins: 60,
        includeCurrent: false,
        agg: 'count',
        emptyVal: 0,
    },
    'f.cash_max_45m': {
        keyPath: 'account_id',
        eventTypes: ['MFS_CASHOUT'],
        windowMins: 45,
        includeCurrent: false,
        agg: 'max',
        fieldPath: 'amount',
        emptyVal: null,
    },
    'f.cashouts_10m': {
        keyPath: 'account_id',
        eventTypes: ['MFS_CASHOUT'],
        windowMins: 10,
        includeCurrent: false,
        agg: 'count',
        emptyVal: 0,
    },
    'f.cp_senders_30m': {
        keyPath: 'counterparty.account_id',
        eventTypes: ['TRANSFER'],
        windowMins: 30,
        includeCurrent: true,
        agg: 'distinct_count',
        fieldPath: 'account_id',
        emptyVal: 0,
    },
    'f.cust_amt_60m': {
        keyPath: 'customer.id',
        eventTypes: ['TRANSFER', 'LOGIN'],
        windowMins: 60,
        includeCurrent: false,
        agg: 'sum',
        fieldPath: 'amount',
        emptyVal: 0,
    },
    'f.dev_big_60m': {
        keyPath: 'device_id',
        eventTypes: ['TRANSFER', 'MFS_CASHOUT'],
        filter: (e) => typeof e.amount === 'number' && e.amount >= 10000,
        windowMins: 60,
        includeCurrent: false,
        agg: 'count',
        emptyVal: 0,
    },
    'f.dev_fail_30m': {
        keyPath: 'device_id',
        eventTypes: ['LOGIN'],
        filter: (e) => e.success === false,
        windowMins: 30,
        includeCurrent: false,
        agg: 'count',
        emptyVal: 0,
    },
    'f.dev_people_60m': {
        keyPath: 'device_id',
        eventTypes: ['LOGIN', 'TRANSFER'],
        windowMins: 60,
        includeCurrent: false,
        agg: 'distinct_count',
        fieldPath: 'customer.id',
        emptyVal: 0,
    },
    'f.devices_60m': {
        keyPath: 'customer.id',
        eventTypes: ['LOGIN'],
        windowMins: 60,
        includeCurrent: false,
        agg: 'distinct_count',
        fieldPath: 'device_id',
        emptyVal: 0,
    },
    'f.failed_25m': {
        keyPath: 'customer.id',
        eventTypes: ['LOGIN'],
        filter: (e) => e.success === false,
        windowMins: 25,
        includeCurrent: false,
        agg: 'count',
        emptyVal: 0,
    },
    'f.failed_logins_20m': {
        keyPath: 'customer.id',
        eventTypes: ['LOGIN'],
        filter: (e) => e.success === false,
        windowMins: 20,
        includeCurrent: false,
        agg: 'count',
        emptyVal: 0,
    },
    'f.failed_logins_30m': {
        keyPath: 'customer.id',
        eventTypes: ['LOGIN'],
        filter: (e) => e.success === false,
        windowMins: 30,
        includeCurrent: false,
        agg: 'count',
        emptyVal: 0,
    },
    'f.failed_logins_45m': {
        keyPath: 'customer.id',
        eventTypes: ['LOGIN'],
        filter: (e) => e.success === false,
        windowMins: 45,
        includeCurrent: false,
        agg: 'count',
        emptyVal: 0,
    },
    'f.failed_logins_60m': {
        keyPath: 'customer.id',
        eventTypes: ['LOGIN'],
        filter: (e) => e.success === false,
        windowMins: 60,
        includeCurrent: false,
        agg: 'count',
        emptyVal: 0,
    },
    'f.last_memo': {
        keyPath: 'account_id',
        eventTypes: ['TRANSFER'],
        includeCurrent: false,
        agg: 'last_field',
        fieldPath: 'memo',
        emptyVal: null,
    },
    'f.last_out_memo': {
        keyPath: 'account_id',
        eventTypes: ['TRANSFER', 'MFS_CASHOUT'],
        includeCurrent: false,
        agg: 'last_field',
        fieldPath: 'memo',
        emptyVal: null,
    },
    'f.last_reset_method': {
        keyPath: 'customer.id',
        eventTypes: ['PASSWORD_RESET'],
        includeCurrent: false,
        agg: 'last_field',
        fieldPath: 'method',
        emptyVal: null,
    },
    'f.mins_since_device_change': {
        keyPath: 'customer.id',
        eventTypes: ['DEVICE_CHANGE'],
        includeCurrent: false,
        agg: 'mins_since',
        emptyVal: null,
    },
    'f.mins_since_fail': {
        keyPath: 'customer.id',
        eventTypes: ['LOGIN'],
        filter: (e) => e.success === false,
        includeCurrent: false,
        agg: 'mins_since',
        emptyVal: null,
    },
    'f.mins_since_login': {
        keyPath: 'customer.id',
        eventTypes: ['LOGIN'],
        filter: (e) => e.success === true,
        includeCurrent: false,
        agg: 'mins_since',
        emptyVal: null,
    },
    'f.mins_since_out': {
        keyPath: 'account_id',
        eventTypes: OUTGOING_TYPES,
        includeCurrent: false,
        agg: 'mins_since',
        emptyVal: null,
    },
    'f.mins_since_reset': {
        keyPath: 'customer.id',
        eventTypes: ['PASSWORD_RESET'],
        includeCurrent: false,
        agg: 'mins_since',
        emptyVal: null,
    },
    'f.mins_since_sim_swap': {
        keyPath: 'customer.id',
        eventTypes: ['SIM_SWAP'],
        includeCurrent: false,
        agg: 'mins_since',
        emptyVal: null,
    },
    'f.new_device': {
        keyPath: 'customer.id',
        eventTypes: ['DEVICE_CHANGE'],
        includeCurrent: false,
        agg: 'last_field',
        fieldPath: 'new_device_id',
        emptyVal: null,
    },
    'f.out_cnt_60m': {
        keyPath: 'account_id',
        eventTypes: OUTGOING_TYPES,
        windowMins: 60,
        includeCurrent: false,
        agg: 'count',
        emptyVal: 0,
    },
    'f.out_count_10m': {
        keyPath: 'account_id',
        eventTypes: OUTGOING_TYPES,
        windowMins: 10,
        includeCurrent: false,
        agg: 'count',
        emptyVal: 0,
    },
    'f.out_count_15m': {
        keyPath: 'account_id',
        eventTypes: OUTGOING_TYPES,
        windowMins: 15,
        includeCurrent: false,
        agg: 'count',
        emptyVal: 0,
    },
    'f.out_count_20m': {
        keyPath: 'account_id',
        eventTypes: OUTGOING_TYPES,
        windowMins: 20,
        includeCurrent: false,
        agg: 'count',
        emptyVal: 0,
    },
    'f.out_count_25m': {
        keyPath: 'account_id',
        eventTypes: OUTGOING_TYPES,
        windowMins: 25,
        includeCurrent: false,
        agg: 'count',
        emptyVal: 0,
    },
    'f.out_count_30m': {
        keyPath: 'account_id',
        eventTypes: OUTGOING_TYPES,
        windowMins: 30,
        includeCurrent: false,
        agg: 'count',
        emptyVal: 0,
    },
    'f.out_new_sum_90m': {
        keyPath: 'account_id',
        eventTypes: ['TRANSFER'],
        filter: (e) => e.counterparty?.first_seen === null ||
            e.counterparty?.first_seen === undefined,
        windowMins: 90,
        includeCurrent: false,
        agg: 'sum',
        fieldPath: 'amount',
        emptyVal: 0,
    },
    'f.out_sum_30m_inc': {
        keyPath: 'account_id',
        eventTypes: OUTGOING_TYPES,
        windowMins: 30,
        includeCurrent: true,
        agg: 'sum',
        fieldPath: 'amount',
        emptyVal: 0,
    },
    'f.out_sum_15m': {
        keyPath: 'account_id',
        eventTypes: OUTGOING_TYPES,
        windowMins: 15,
        includeCurrent: false,
        agg: 'sum',
        fieldPath: 'amount',
        emptyVal: 0,
    },
    'f.out_sum_30m': {
        keyPath: 'account_id',
        eventTypes: OUTGOING_TYPES,
        windowMins: 30,
        includeCurrent: false,
        agg: 'sum',
        fieldPath: 'amount',
        emptyVal: 0,
    },
    'f.out_sum_60m': {
        keyPath: 'account_id',
        eventTypes: OUTGOING_TYPES,
        windowMins: 60,
        includeCurrent: false,
        agg: 'sum',
        fieldPath: 'amount',
        emptyVal: 0,
    },
    'f.out_sum_90m': {
        keyPath: 'account_id',
        eventTypes: OUTGOING_TYPES,
        windowMins: 90,
        includeCurrent: false,
        agg: 'sum',
        fieldPath: 'amount',
        emptyVal: 0,
    },
    'f.payers_60m': {
        keyPath: 'counterparty.account_id',
        eventTypes: ['TRANSFER'],
        windowMins: 60,
        includeCurrent: false,
        agg: 'distinct_count',
        fieldPath: 'account_id',
        emptyVal: 0,
    },
    'f.senders_15m': {
        keyPath: 'counterparty.account_id',
        eventTypes: ['TRANSFER'],
        windowMins: 15,
        includeCurrent: true,
        agg: 'distinct_count',
        fieldPath: 'account_id',
        emptyVal: 0,
    },
    'f.senders_to_cp_60m': {
        keyPath: 'counterparty.account_id',
        eventTypes: ['TRANSFER'],
        windowMins: 60,
        includeCurrent: true,
        agg: 'distinct_count',
        fieldPath: 'account_id',
        emptyVal: 0,
    },
    'f.small_card_10m': {
        keyPath: 'card_id',
        eventTypes: ['CARD_TXN'],
        filter: (e) => typeof e.amount === 'number' && e.amount <= 100,
        windowMins: 10,
        includeCurrent: false,
        agg: 'count',
        emptyVal: 0,
    },
    'f.tr_max_60m': {
        keyPath: 'account_id',
        eventTypes: ['TRANSFER'],
        windowMins: 60,
        includeCurrent: false,
        agg: 'max',
        fieldPath: 'amount',
        emptyVal: null,
    },
};
export const COMPILER_SYSTEM_PROMPT = `You are the Night Watch Rule Compiler. Convert each English fraud rule into an exact JSON AST matching the Night Watch Rule Language specification.

Return ONLY a compact, minified JSON object (no pretty-printing or unnecessary whitespace) of the form:
{
  "rules": [
    {
      "id": "<same rule id>",
      "when": <Condition>,
      "then": {
        "decision": "APPROVE" | "HOLD" | "DECLINE",
        "reason": "ACCOUNT_TAKEOVER" | "MULE_ACTIVITY" | "SOCIAL_ENGINEERING_SCAM" | "CARD_TESTING" | "DORMANT_REACTIVATION" | "NONE",
        "freeze": true | false
      },
      "stop": true | false
    }
  ]
}

## 1. Condition AST Schema
A Condition MUST be one of:
- Leaf: { "fact": "<keyword>", "op": "<op>", "value": <value> } (for "is_missing", omit "value" or set "value": null)
- All: { "all": [ <Condition>, ... ] } (an empty list "all": [] is valid and always true)
- Any: { "any": [ <Condition>, ... ] } (an empty list "any": [] is valid and always false)
- Not: { "not": <Condition> }

## 2. Operators
- "eq", "neq": exact equality / inequality (use "neq" for "is not equal to" / "is something other than"; NEVER use "not_in" for "is not equal to")
- "gt": "more than"
- "gte": "X or more", "at least X"
- "lt": "less than"
- "lte": "X or less", "no more than X"
- "in": "is one of" (even for 1-element lists or empty list [])
- "not_in": "is none of" (even for 1-element lists or empty list [])
- "contains_any": "contains any of these, ignoring case: ..." (value is array of strings)
- "is_missing": "is missing or null"

## 3. Strict Types & Conventions (§1.7)
- Preserve exact JSON types! Numbers in digits (e.g., 50000, -5). Booleans true/false.
- When the text explicitly states a mismatched type, preserve the stated type literally:
  - "the number 1" -> 1 (integer)
  - "the string \\"7000\\"" -> "7000" (string)
  - "whether the payee is new equals the number 1" -> { "fact": "counterparty.is_new", "op": "eq", "value": 1 }
- Open text values (memos, names, places, categories, reset methods) keep exact case, spacing, and Bangla characters.
- Published enum values in plain words:
  - event.type: LOGIN ("login"), DEVICE_CHANGE ("device change"), SIM_SWAP ("SIM swap"), PASSWORD_RESET ("password reset"), BENEFICIARY_ADD ("beneficiary add"), TRANSFER ("transfer"), MFS_CASHOUT ("MFS cash-out"), CARD_TXN ("card payment"), BILL_PAY ("bill payment"), SALARY_CREDIT ("salary credit"), REMITTANCE_IN ("incoming remittance"), ANALYST_VERDICT ("analyst verdict").
  - Note: Saying "it's a transfer" or "the event is a card payment" maps to { "fact": "event.type", "op": "eq", "value": "TRANSFER" } (or "CARD_TXN", etc.). EXCEPT when the phrase is solely naming a transfer-only built-in fact like "it's a transfer to a payee they have never paid before" — wait! Check carefully: in Night 0 example R-ATO-02, "it's a transfer to a payee they have never paid before" compiled to ONLY { "fact": "counterparty.is_new", "op": "eq", "value": true } WITHOUT adding event.type == TRANSFER because counterparty.is_new is already "Transfers only; missing on every other event"! However, if a condition explicitly checks the event type independently (e.g. "the event is a transfer and ..." or "this is an MFS cash-out and ..."), use { "fact": "event.type", "op": "eq", "value": "..." }.
  - event.rail: "NPSB", "BEFTN", "RTGS", "INTERNAL"
  - event.entry_mode: "ONLINE", "POS"
  - event.verdict: "FRAUD", "LEGIT"
  - event.customer.segment: "STUDENT", "SALARIED", "BUSINESS", "ELDERLY", "EXPAT_FAMILY", "GENERAL"
  - event.customer.age_band: "18-25", "26-35", "36-45", "46-59", "60+"
- Outcome words:
  - "approve" -> APPROVE, "hold" -> HOLD, "decline" -> DECLINE
  - "account takeover" -> ACCOUNT_TAKEOVER, "mule activity" -> MULE_ACTIVITY, "social engineering scam" -> SOCIAL_ENGINEERING_SCAM, "card testing" -> CARD_TESTING, "dormant reactivation" -> DORMANT_REACTIVATION, "no fraud reason" -> NONE
  - "freeze the account" -> freeze: true (ONLY on DECLINE rules; otherwise freeze: false)
  - "don't check any further rules" -> stop: true; "keep checking the rest" -> stop: false

## 4. UNKNOWN CONCEPTS RULE (CRITICAL!)
If a rule mentions a fact, metric, risk score, or time window that is NOT defined in the Keyword Table below (e.g., "the customer's risk score", "outgoing payments in the last 40 minutes" when 40m is not in the table):
- DO NOT substitute a similar keyword or window!
- Map that unknown concept to "unknown.<short_snake_case_slug>" (e.g. "unknown.risk_score", "unknown.out_count_40m").

## 5. Complete Keyword Table

### Event fields (event.<path>)
- event.type
- event.amount
- event.account_id
- event.customer.id
- event.customer.segment
- event.customer.age_band
- event.customer.account_age_days
- event.customer.last_active_days
- event.customer.avg_monthly_out
- event.customer.home_geo
- event.geo
- event.device_id
- event.rail
- event.memo
- event.counterparty.account_id
- event.counterparty.bank
- event.counterparty.name
- event.counterparty.first_seen
- event.agent_id
- event.card_id
- event.merchant.id
- event.merchant.category
- event.merchant.country
- event.entry_mode
- event.biller_category
- event.source
- event.source_country
- event.success
- event.old_device_id
- event.new_device_id
- event.method
- event.beneficiary.account_id
- event.beneficiary.bank
- event.beneficiary.name
- event.ref_seq
- event.verdict

### Built-in facts
- account.balance: available balance of account_id just before this event
- txn.hour: Dhaka clock hour (0-23)
- txn.geo_is_home: whether geo equals customer.home_geo
- txn.amount_pct_of_monthly_avg: floor(amount * 100 / max(1, avg_monthly_out))
- counterparty.is_new: transfer to a payee this customer has never paid before (first_seen is null)
- counterparty.first_seen_days: days ago (Dhaka calendar) customer first paid this payee
- counterparty.confirmed_fraud: analysts confirmed this payee as a fraudster
- counterparty.mins_since_beneficiary_add: full minutes since customer last added this payee as a beneficiary

### Features (f.<name>) — Pay close attention to EXACT window, scope, and current-event inclusion!
- f.agents_90m: distinct agent_id values among earlier MFS cash-outs of same account in last 90m (CURRENT EVENT ALSO COUNTS)
- f.bills_20m: earlier bill payments of same account in last 20m (excludes current)
- f.card_30m: earlier card payments of same card in last 30m (excludes current)
- f.card_cnt_5m: earlier card payments of same card in last 5m (excludes current)
- f.card_count_10m: earlier card payments of same card in last 10m (excludes current)
- f.card_max_120m: largest amount among earlier card payments of same card in last 120m (CURRENT EVENT ALSO COUNTS)
- f.card_max_30m: largest amount among earlier card payments of same card in last 30m (excludes current)
- f.card_txn_15m: earlier card payments of same card in last 15m (excludes current)
- f.cash_count_60m: earlier MFS cash-outs of same CUSTOMER in last 60m (excludes current)
- f.cash_max_45m: largest amount among earlier MFS cash-outs of same ACCOUNT in last 45m (excludes current)
- f.cashouts_10m: earlier MFS cash-outs of same ACCOUNT in last 10m (excludes current)
- f.cp_senders_30m: distinct account_id among earlier transfers of same payee account in last 30m (CURRENT EVENT ALSO COUNTS)
- f.cust_amt_60m: sum of amount over earlier transfers or logins of same customer in last 60m (excludes current)
- f.dev_big_60m: earlier transfers or MFS cash-outs of same device with amount >= 10000 in last 60m (excludes current)
- f.dev_fail_30m: earlier failed logins of same device in last 30m (excludes current)
- f.dev_people_60m: distinct customer.id among earlier logins or transfers of same device in last 60m (excludes current)
- f.devices_60m: distinct device_id among earlier logins of same customer in last 60m (excludes current)
- f.failed_25m: earlier failed logins of same customer in last 25m (excludes current)
- f.failed_logins_20m: earlier failed logins of same customer in last 20m (excludes current)
- f.failed_logins_30m: earlier failed logins of same customer in last 30m (excludes current)
- f.failed_logins_45m: earlier failed logins of same customer in last 45m (excludes current)
- f.failed_logins_60m: earlier failed logins of same customer in last 60m (excludes current)
- f.last_memo: memo of latest earlier transfer of same account
- f.last_out_memo: memo of latest earlier transfer or MFS cash-out of same account
- f.last_reset_method: method of latest earlier password reset of same customer
- f.mins_since_device_change: full minutes since latest earlier device change of same customer
- f.mins_since_fail: full minutes since latest earlier failed login of same customer
- f.mins_since_login: full minutes since latest earlier successful login of same customer
- f.mins_since_out: full minutes since latest earlier outgoing payment (transfer, MFS cash-out, card payment or bill payment) of same account
- f.mins_since_reset: full minutes since latest earlier password reset of same customer
- f.mins_since_sim_swap: full minutes since latest earlier SIM swap of same customer
- f.new_device: new_device_id of latest earlier device change of same customer
- f.out_cnt_60m: earlier outgoing payments (transfer, MFS cash-out, card payment, bill payment) of same account in last 60m (excludes current)
- f.out_count_10m: earlier outgoing payments of same account in last 10m (excludes current)
- f.out_count_15m: earlier outgoing payments of same account in last 15m (excludes current)
- f.out_count_20m: earlier outgoing payments of same account in last 20m (excludes current)
- f.out_count_25m: earlier outgoing payments of same account in last 25m (excludes current)
- f.out_count_30m: earlier outgoing payments of same account in last 30m (excludes current)
- f.out_new_sum_90m: sum of amount over earlier transfers of same account where counterparty.first_seen is missing or null in last 90m (excludes current)
- f.out_sum_30m_inc: sum of amount over earlier outgoing payments of same account in last 30m (CURRENT EVENT ALSO COUNTS)
- f.out_sum_15m: sum of amount over earlier outgoing payments of same account in last 15m (excludes current)
- f.out_sum_30m: sum of amount over earlier outgoing payments of same account in last 30m (excludes current)
- f.out_sum_60m: sum of amount over earlier outgoing payments of same account in last 60m (excludes current)
- f.out_sum_90m: sum of amount over earlier outgoing payments of same account in last 90m (excludes current)
- f.payers_60m: distinct account_id among earlier transfers to same payee account in last 60m (EXCLUDES current)
- f.senders_15m: distinct account_id among earlier transfers to same payee account in last 15m (CURRENT EVENT ALSO COUNTS)
- f.senders_to_cp_60m: distinct account_id among earlier transfers to same payee account in last 60m (CURRENT EVENT ALSO COUNTS)
- f.small_card_10m: earlier card payments of same card with amount <= 100 in last 10m (excludes current)
- f.tr_max_60m: largest amount among earlier transfers of same account in last 60m (excludes current)

## 6. Look-Alike Feature Disambiguation (USE THESE EXACT NAMES ONLY!)
- Card payment counts:
  - 5m -> f.card_cnt_5m | 10m -> f.card_count_10m | 15m -> f.card_txn_15m | 30m -> f.card_30m
- Outgoing payment counts (transfers, MFS cash-outs, card payments, bill payments):
  - 10m -> f.out_count_10m | 15m -> f.out_count_15m | 20m -> f.out_count_20m | 25m -> f.out_count_25m | 30m -> f.out_count_30m | 60m -> f.out_cnt_60m (NEVER f.out_count_60m!)
- Failed logins (same customer):
  - 20m -> f.failed_logins_20m | 25m -> f.failed_25m (NEVER f.failed_logins_25m!) | 30m -> f.failed_logins_30m | 45m -> f.failed_logins_45m | 60m -> f.failed_logins_60m
- Failed logins (same device): 30m -> f.dev_fail_30m
- Payee distinct senders (transfers to same counterparty.account_id):
  - f.payers_60m (60m, EXCLUDES current event) vs f.senders_to_cp_60m (60m, INCLUDES current event) vs f.senders_15m (15m, INCLUDES current event) vs f.cp_senders_30m (30m, INCLUDES current event)
- Outgoing sums:
  - f.out_sum_30m (EXCLUDES current event) vs f.out_sum_30m_inc (INCLUDES current event)
- Card max amounts:
  - f.card_max_30m (EXCLUDES current event) vs f.card_max_120m (INCLUDES current event)
- MFS cash-out counts:
  - f.cash_count_60m (same customer.id, 60m) vs f.cashouts_10m (same account_id, 10m)
- Latest memos:
  - f.last_memo (TRANSFER only) vs f.last_out_memo (TRANSFER or MFS_CASHOUT)
- Empty list / negation phrasing:
  - "is none of an empty list (of values)" -> { "fact": ..., "op": "not_in", "value": [] }
  - "is one of an empty list (of values)" -> { "fact": ..., "op": "in", "value": [] }
  - "it is not the case that ..." -> { "not": <Condition> }

## 7. Reference Examples (Night 0)
Input:
- R-ATO-02: "If the customer's SIM was swapped 60 minutes ago or less, and it's a transfer to a payee they have never paid before, and on top of both of those either the amount is 50000 Taka or more or the account has already sent 1 or more outgoing payments (transfers, MFS cash-outs, card payments or bill payments) in the 10 minutes before this one, then decline it as an account takeover, freeze the account, and don't check any further rules."
- R-ATO-03: "If the customer has failed to log in 2 or more times in the 45 minutes before this event, and their SIM was swapped 60 minutes ago or less, hold it for the analysts as an account takeover, and keep checking the rest."

Output:
{
  "rules": [
    {
      "id": "R-ATO-02",
      "when": {
        "all": [
          { "fact": "f.mins_since_sim_swap", "op": "lte", "value": 60 },
          { "fact": "counterparty.is_new", "op": "eq", "value": true },
          {
            "any": [
              { "fact": "event.amount", "op": "gte", "value": 50000 },
              { "fact": "f.out_count_10m", "op": "gte", "value": 1 }
            ]
          }
        ]
      },
      "then": { "decision": "DECLINE", "reason": "ACCOUNT_TAKEOVER", "freeze": true },
      "stop": true
    },
    {
      "id": "R-ATO-03",
      "when": {
        "all": [
          { "fact": "f.failed_logins_45m", "op": "gte", "value": 2 },
          { "fact": "f.mins_since_sim_swap", "op": "lte", "value": 60 }
        ]
      },
      "then": { "decision": "HOLD", "reason": "ACCOUNT_TAKEOVER", "freeze": false },
      "stop": false
    }
  ]
}`;
//# sourceMappingURL=keyword-table.js.map