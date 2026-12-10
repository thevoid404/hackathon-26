var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
import { Injectable } from '@nestjs/common';
import { AGE_BANDS, DECISIONS, ENTRY_MODES, FRAUD_REASONS, MONEY_TYPES, RAILS, SEGMENTS, VALID_EVENT_TYPES, VERDICTS, } from './types.js';
import { isPlainObject, parseDateYMD, parseDhakaTimestamp, } from './time.util.js';
const CUSTOMER_FIELDS = [
    'id',
    'segment',
    'age_band',
    'account_age_days',
    'last_active_days',
    'avg_monthly_out',
    'home_geo',
];
const REQUIRED_TOP_FIELDS_BY_TYPE = {
    ANALYST_VERDICT: ['ref_seq', 'verdict'],
    BENEFICIARY_ADD: ['customer', 'beneficiary'],
    BILL_PAY: ['customer', 'account_id', 'amount', 'biller_category'],
    CARD_TXN: [
        'customer',
        'account_id',
        'amount',
        'card_id',
        'merchant',
        'entry_mode',
    ],
    DEVICE_CHANGE: ['customer', 'old_device_id', 'new_device_id'],
    LOGIN: ['customer', 'device_id', 'geo', 'success'],
    MFS_CASHOUT: ['customer', 'account_id', 'amount', 'agent_id', 'geo'],
    PASSWORD_RESET: ['customer', 'device_id', 'method'],
    REMITTANCE_IN: ['customer', 'account_id', 'amount', 'source_country'],
    RULES_UPDATE: ['rules'],
    SALARY_CREDIT: ['customer', 'account_id', 'amount', 'source'],
    SESSION_END: [],
    SESSION_START: ['config'],
    SIM_SWAP: ['customer'],
    TRANSFER: [
        'customer',
        'account_id',
        'amount',
        'rail',
        'device_id',
        'geo',
        'counterparty',
    ],
};
function hasNonNullField(obj, key) {
    return (Object.prototype.hasOwnProperty.call(obj, key) &&
        obj[key] !== null &&
        obj[key] !== undefined);
}
function isStrictInt(v) {
    return typeof v === 'number' && Number.isSafeInteger(v);
}
let ValidationService = class ValidationService {
    validate(parsed, getSession) {
        if (!isPlainObject(parsed)) {
            return { ok: false, error: 'MALFORMED_JSON' };
        }
        const envelopeFields = [
            'session_id',
            'seq',
            'type',
            'ts',
            'received_at',
        ];
        for (const f of envelopeFields) {
            if (!hasNonNullField(parsed, f)) {
                return { ok: false, error: 'MISSING_FIELD' };
            }
        }
        if (typeof parsed.type !== 'string') {
            return { ok: false, error: 'INVALID_FIELD' };
        }
        if (!VALID_EVENT_TYPES.has(parsed.type)) {
            return { ok: false, error: 'UNKNOWN_TYPE' };
        }
        const type = parsed.type;
        const topRequired = REQUIRED_TOP_FIELDS_BY_TYPE[type];
        for (const f of topRequired) {
            if (!hasNonNullField(parsed, f)) {
                return { ok: false, error: 'MISSING_FIELD' };
            }
        }
        const nestedMissing = this.checkNestedMissing(parsed, type);
        if (nestedMissing) {
            return { ok: false, error: nestedMissing };
        }
        if (typeof parsed.session_id !== 'string' || parsed.session_id.length === 0) {
            return { ok: false, error: 'INVALID_FIELD' };
        }
        if (!isStrictInt(parsed.seq) || parsed.seq < 1) {
            return { ok: false, error: 'INVALID_FIELD' };
        }
        if (typeof parsed.ts !== 'string' ||
            parseDhakaTimestamp(parsed.ts) === null) {
            return { ok: false, error: 'INVALID_FIELD' };
        }
        if (typeof parsed.received_at !== 'string' ||
            parseDhakaTimestamp(parsed.received_at) === null) {
            return { ok: false, error: 'INVALID_FIELD' };
        }
        if (!this.validateTypeFields(parsed, type)) {
            return { ok: false, error: 'INVALID_FIELD' };
        }
        if (type !== 'SESSION_START') {
            const session = getSession(parsed.session_id);
            if (!session) {
                return { ok: false, error: 'UNKNOWN_SESSION' };
            }
            if (MONEY_TYPES.has(type)) {
                const accountId = parsed.account_id;
                if (!session.accounts.has(accountId)) {
                    return { ok: false, error: 'UNKNOWN_ACCOUNT' };
                }
                if (type === 'TRANSFER' && parsed.rail === 'INTERNAL') {
                    const cp = parsed.counterparty;
                    const cpAccountId = cp.account_id;
                    if (!session.accounts.has(cpAccountId)) {
                        return { ok: false, error: 'UNKNOWN_ACCOUNT' };
                    }
                }
            }
        }
        return { ok: true, event: parsed };
    }
    checkNestedMissing(parsed, type) {
        if (REQUIRED_TOP_FIELDS_BY_TYPE[type]?.includes('customer') &&
            hasNonNullField(parsed, 'customer') &&
            isPlainObject(parsed.customer)) {
            for (const cf of CUSTOMER_FIELDS) {
                if (!hasNonNullField(parsed.customer, cf)) {
                    return 'MISSING_FIELD';
                }
            }
        }
        if (type === 'TRANSFER' && isPlainObject(parsed.counterparty)) {
            const cp = parsed.counterparty;
            for (const f of ['account_id', 'bank', 'name']) {
                if (!hasNonNullField(cp, f)) {
                    return 'MISSING_FIELD';
                }
            }
            if (!Object.prototype.hasOwnProperty.call(cp, 'first_seen') || cp.first_seen === undefined) {
                return 'MISSING_FIELD';
            }
        }
        if (type === 'BENEFICIARY_ADD' && isPlainObject(parsed.beneficiary)) {
            for (const f of ['account_id', 'bank', 'name']) {
                if (!hasNonNullField(parsed.beneficiary, f)) {
                    return 'MISSING_FIELD';
                }
            }
        }
        if (type === 'CARD_TXN' && isPlainObject(parsed.merchant)) {
            for (const f of ['id', 'category', 'country']) {
                if (!hasNonNullField(parsed.merchant, f)) {
                    return 'MISSING_FIELD';
                }
            }
        }
        if (type === 'RULES_UPDATE' && isPlainObject(parsed.rules)) {
            const missing = this.checkRulesetMissing(parsed.rules);
            if (missing)
                return missing;
        }
        if (type === 'SESSION_START' && isPlainObject(parsed.config)) {
            const cfg = parsed.config;
            for (const f of [
                'night_start',
                'night_end',
                'hold_capacity_per_hour',
                'gap_timeout_ms',
                'accounts',
                'rules',
            ]) {
                if (!hasNonNullField(cfg, f)) {
                    return 'MISSING_FIELD';
                }
            }
            if (Array.isArray(cfg.accounts)) {
                for (const acc of cfg.accounts) {
                    if (isPlainObject(acc)) {
                        for (const af of ['account_id', 'customer_id', 'balance']) {
                            if (!hasNonNullField(acc, af)) {
                                return 'MISSING_FIELD';
                            }
                        }
                    }
                }
            }
            if (isPlainObject(cfg.rules)) {
                const missing = this.checkRulesetMissing(cfg.rules);
                if (missing)
                    return missing;
            }
        }
        return null;
    }
    checkRulesetMissing(ruleset) {
        for (const f of ['version', 'default', 'rules']) {
            if (!hasNonNullField(ruleset, f)) {
                return 'MISSING_FIELD';
            }
        }
        if (isPlainObject(ruleset.default)) {
            for (const df of ['decision', 'reason']) {
                if (!hasNonNullField(ruleset.default, df)) {
                    return 'MISSING_FIELD';
                }
            }
        }
        if (Array.isArray(ruleset.rules)) {
            for (const r of ruleset.rules) {
                if (isPlainObject(r)) {
                    for (const rf of ['id', 'priority', 'enabled', 'text']) {
                        if (!hasNonNullField(r, rf)) {
                            return 'MISSING_FIELD';
                        }
                    }
                }
            }
        }
        return null;
    }
    validateTypeFields(parsed, type) {
        if (REQUIRED_TOP_FIELDS_BY_TYPE[type]?.includes('customer') &&
            Object.prototype.hasOwnProperty.call(parsed, 'customer') &&
            !this.validateCustomer(parsed.customer)) {
            return false;
        }
        if (MONEY_TYPES.has(type)) {
            if (typeof parsed.account_id !== 'string' || parsed.account_id.length === 0) {
                return false;
            }
            if (!isStrictInt(parsed.amount) || parsed.amount <= 0) {
                return false;
            }
        }
        switch (type) {
            case 'SESSION_START':
                return this.validateConfig(parsed.config);
            case 'SESSION_END':
                return true;
            case 'RULES_UPDATE':
                return this.validateRuleset(parsed.rules);
            case 'ANALYST_VERDICT':
                return (isStrictInt(parsed.ref_seq) &&
                    parsed.ref_seq >= 1 &&
                    typeof parsed.verdict === 'string' &&
                    VERDICTS.has(parsed.verdict));
            case 'BENEFICIARY_ADD': {
                if (!isPlainObject(parsed.beneficiary))
                    return false;
                const b = parsed.beneficiary;
                return (typeof b.account_id === 'string' &&
                    b.account_id.length > 0 &&
                    typeof b.bank === 'string' &&
                    typeof b.name === 'string');
            }
            case 'BILL_PAY':
                return typeof parsed.biller_category === 'string';
            case 'CARD_TXN': {
                if (typeof parsed.card_id !== 'string' || parsed.card_id.length === 0) {
                    return false;
                }
                if (typeof parsed.entry_mode !== 'string' ||
                    !ENTRY_MODES.has(parsed.entry_mode)) {
                    return false;
                }
                if (!isPlainObject(parsed.merchant))
                    return false;
                const m = parsed.merchant;
                return (typeof m.id === 'string' &&
                    m.id.length > 0 &&
                    typeof m.category === 'string' &&
                    typeof m.country === 'string');
            }
            case 'DEVICE_CHANGE':
                return (typeof parsed.old_device_id === 'string' &&
                    typeof parsed.new_device_id === 'string');
            case 'LOGIN':
                return (typeof parsed.device_id === 'string' &&
                    typeof parsed.geo === 'string' &&
                    typeof parsed.success === 'boolean');
            case 'MFS_CASHOUT':
                return (typeof parsed.agent_id === 'string' &&
                    parsed.agent_id.length > 0 &&
                    typeof parsed.geo === 'string' &&
                    this.validateOptionalMemo(parsed.memo));
            case 'PASSWORD_RESET':
                return (typeof parsed.device_id === 'string' &&
                    typeof parsed.method === 'string');
            case 'REMITTANCE_IN':
                return typeof parsed.source_country === 'string';
            case 'SALARY_CREDIT':
                return typeof parsed.source === 'string';
            case 'SIM_SWAP':
                return true;
            case 'TRANSFER': {
                if (typeof parsed.rail !== 'string' || !RAILS.has(parsed.rail)) {
                    return false;
                }
                if (typeof parsed.device_id !== 'string' ||
                    typeof parsed.geo !== 'string') {
                    return false;
                }
                if (!this.validateOptionalMemo(parsed.memo)) {
                    return false;
                }
                if (!isPlainObject(parsed.counterparty))
                    return false;
                const cp = parsed.counterparty;
                if (typeof cp.account_id !== 'string' ||
                    cp.account_id.length === 0 ||
                    typeof cp.bank !== 'string' ||
                    typeof cp.name !== 'string') {
                    return false;
                }
                if (cp.first_seen !== null) {
                    if (typeof cp.first_seen !== 'string' ||
                        parseDateYMD(cp.first_seen) === null) {
                        return false;
                    }
                }
                return true;
            }
            default:
                return false;
        }
    }
    validateOptionalMemo(memo) {
        return memo === undefined || memo === null || typeof memo === 'string';
    }
    validateCustomer(c) {
        if (!isPlainObject(c))
            return false;
        if (typeof c.id !== 'string' || c.id.length === 0)
            return false;
        if (typeof c.segment !== 'string' || !SEGMENTS.has(c.segment))
            return false;
        if (typeof c.age_band !== 'string' || !AGE_BANDS.has(c.age_band)) {
            return false;
        }
        if (!isStrictInt(c.account_age_days) || c.account_age_days < 0) {
            return false;
        }
        if (!isStrictInt(c.last_active_days) || c.last_active_days < 0) {
            return false;
        }
        if (!isStrictInt(c.avg_monthly_out) || c.avg_monthly_out < 0) {
            return false;
        }
        if (typeof c.home_geo !== 'string')
            return false;
        return true;
    }
    validateConfig(cfg) {
        if (!isPlainObject(cfg))
            return false;
        if (typeof cfg.night_start !== 'string' ||
            parseDhakaTimestamp(cfg.night_start) === null) {
            return false;
        }
        if (typeof cfg.night_end !== 'string' ||
            parseDhakaTimestamp(cfg.night_end) === null) {
            return false;
        }
        if (!isStrictInt(cfg.hold_capacity_per_hour) ||
            cfg.hold_capacity_per_hour < 0) {
            return false;
        }
        if (!isStrictInt(cfg.gap_timeout_ms) || cfg.gap_timeout_ms <= 0) {
            return false;
        }
        if (!Array.isArray(cfg.accounts))
            return false;
        for (const acc of cfg.accounts) {
            if (!isPlainObject(acc))
                return false;
            if (typeof acc.account_id !== 'string' ||
                acc.account_id.length === 0 ||
                typeof acc.customer_id !== 'string' ||
                acc.customer_id.length === 0 ||
                !isStrictInt(acc.balance) ||
                acc.balance < 0) {
                return false;
            }
        }
        return this.validateRuleset(cfg.rules);
    }
    validateRuleset(ruleset) {
        if (!isPlainObject(ruleset))
            return false;
        if (typeof ruleset.version !== 'string')
            return false;
        if (!isPlainObject(ruleset.default))
            return false;
        if (typeof ruleset.default.decision !== 'string' ||
            !DECISIONS.has(ruleset.default.decision)) {
            return false;
        }
        if (typeof ruleset.default.reason !== 'string' ||
            !FRAUD_REASONS.has(ruleset.default.reason)) {
            return false;
        }
        if (!Array.isArray(ruleset.rules))
            return false;
        for (const r of ruleset.rules) {
            if (!isPlainObject(r))
                return false;
            if (typeof r.id !== 'string' ||
                r.id.length === 0 ||
                !isStrictInt(r.priority) ||
                typeof r.enabled !== 'boolean' ||
                typeof r.text !== 'string') {
                return false;
            }
        }
        return true;
    }
};
ValidationService = __decorate([
    Injectable()
], ValidationService);
export { ValidationService };
//# sourceMappingURL=validation.service.js.map