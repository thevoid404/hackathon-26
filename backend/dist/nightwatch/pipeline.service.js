var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
import { Injectable } from '@nestjs/common';
import { ACK_RESPONSE, MONEY_IN_TYPES, MONEY_TYPES, NightWatchHttpException, } from './types.js';
import { RuleCompilerService } from './rule-compiler.service.js';
import { FeaturesService } from './features.service.js';
import { RuleEngineService } from './rule-engine.service.js';
import { parseDhakaTimestamp } from './time.util.js';
let PipelineService = class PipelineService {
    compiler;
    features;
    ruleEngine;
    constructor(compiler, features, ruleEngine) {
        this.compiler = compiler;
        this.features = features;
        this.ruleEngine = ruleEngine;
    }
    async executeEvent(session, event) {
        const tsParsed = parseDhakaTimestamp(event.ts);
        const tsMs = tsParsed.ms;
        const type = event.type;
        if (!MONEY_TYPES.has(type)) {
            return this.executeNonMoneyEvent(session, event, tsMs, type);
        }
        return this.executeMoneyEvent(session, event, tsMs, tsParsed.hourKey, type);
    }
    async executeNonMoneyEvent(session, event, tsMs, type) {
        if (type === 'SESSION_START') {
            try {
                session.liveRuleset = await this.compiler.compileRuleset(event.config.rules);
            }
            catch (err) {
                if (err instanceof NightWatchHttpException && err.status === 422) {
                    session.liveRuleset = {
                        version: event.config.rules.version,
                        default: {
                            decision: event.config.rules.default.decision,
                            reason: event.config.rules.default.reason,
                        },
                        rules: [],
                    };
                    this.recordHistory(session, event, tsMs);
                    return { status: 422, body: { error: 'COMPILATION_FAILED' } };
                }
                throw err;
            }
            this.recordHistory(session, event, tsMs);
            return { status: 200, body: { ...ACK_RESPONSE } };
        }
        if (type === 'RULES_UPDATE') {
            try {
                session.liveRuleset = await this.compiler.compileRuleset(event.rules);
            }
            catch (err) {
                if (err instanceof NightWatchHttpException && err.status === 422) {
                    this.recordHistory(session, event, tsMs);
                    return { status: 422, body: { error: 'COMPILATION_FAILED' } };
                }
                throw err;
            }
            this.recordHistory(session, event, tsMs);
            return { status: 200, body: { ...ACK_RESPONSE } };
        }
        if (type === 'ANALYST_VERDICT') {
            const refSeq = event.ref_seq;
            const verdict = event.verdict;
            const refEvent = session.eventsBySeq.get(refSeq);
            const openHold = session.openHolds.get(refSeq);
            if (openHold) {
                session.openHolds.delete(refSeq);
                if (verdict === 'FRAUD') {
                    const sender = session.accounts.get(openHold.accountId);
                    if (sender) {
                        sender.balance += openHold.amount;
                    }
                }
                else if (verdict === 'LEGIT' &&
                    openHold.isInternal &&
                    openHold.receiverAccountId) {
                    const receiver = session.accounts.get(openHold.receiverAccountId);
                    if (receiver) {
                        receiver.balance += openHold.amount;
                    }
                }
            }
            if (refEvent && refEvent.type === 'TRANSFER' && verdict === 'FRAUD') {
                session.confirmedFraudPayees.add(refEvent.counterparty.account_id);
            }
            this.recordHistory(session, event, tsMs);
            return { status: 200, body: { ...ACK_RESPONSE } };
        }
        this.recordHistory(session, event, tsMs);
        return { status: 200, body: { ...ACK_RESPONSE } };
    }
    executeMoneyEvent(session, event, tsMs, hourKey, type) {
        const account = session.accounts.get(event.account_id);
        const amount = event.amount;
        if (MONEY_IN_TYPES.has(type)) {
            account.balance += amount;
            this.recordHistory(session, event, tsMs);
            return {
                status: 200,
                body: {
                    decision: 'APPROVE',
                    reason_codes: ['NONE'],
                    matched_rules: [],
                    actions: [],
                    balance_after: account.balance,
                    explanation: `APPROVE ${type} credit of ${amount} to ${account.accountId}.`,
                },
            };
        }
        if (account.frozen) {
            this.recordHistory(session, event, tsMs);
            return {
                status: 200,
                body: {
                    decision: 'DECLINE',
                    reason_codes: ['ACCOUNT_FROZEN'],
                    matched_rules: [],
                    actions: [],
                    balance_after: account.balance,
                    explanation: `DECLINE ${type} from ${account.accountId}: account is frozen (ACCOUNT_FROZEN).`,
                },
            };
        }
        if (account.balance < amount) {
            this.recordHistory(session, event, tsMs);
            return {
                status: 200,
                body: {
                    decision: 'DECLINE',
                    reason_codes: ['INSUFFICIENT_FUNDS'],
                    matched_rules: [],
                    actions: [],
                    balance_after: account.balance,
                    explanation: `DECLINE ${type} from ${account.accountId}: available balance ${account.balance} is below ${amount} (INSUFFICIENT_FUNDS).`,
                },
            };
        }
        const requiredFacts = this.features.collectReferencedFacts(session.liveRuleset);
        const facts = this.features.computeFacts(event, tsMs, session, requiredFacts);
        const evalRes = this.ruleEngine.evaluate(event, session.liveRuleset, facts);
        let decision = evalRes.decision;
        let reason_codes = evalRes.reason_codes;
        const matched_rules = evalRes.matched_rules;
        if (decision === 'HOLD') {
            const used = session.holdsByHour.get(hourKey) ?? 0;
            if (used >= session.config.hold_capacity_per_hour) {
                decision = 'APPROVE';
                reason_codes = ['HOLD_CAPACITY_EXCEEDED'];
            }
            else {
                session.holdsByHour.set(hourKey, used + 1);
            }
        }
        const actions = [];
        if (decision === 'DECLINE' && evalRes.shouldFreeze) {
            account.frozen = true;
            actions.push({ type: 'FREEZE', account_id: account.accountId });
        }
        const isInternalTransfer = type === 'TRANSFER' && event.rail === 'INTERNAL';
        if (decision === 'APPROVE') {
            account.balance -= amount;
            if (isInternalTransfer) {
                const receiver = session.accounts.get(event.counterparty.account_id);
                if (receiver) {
                    receiver.balance += amount;
                }
            }
        }
        else if (decision === 'HOLD') {
            account.balance -= amount;
            session.openHolds.set(event.seq, {
                seq: event.seq,
                accountId: account.accountId,
                amount,
                isInternal: isInternalTransfer,
                receiverAccountId: isInternalTransfer
                    ? event.counterparty.account_id
                    : undefined,
            });
        }
        this.recordHistory(session, event, tsMs);
        const factsSummary = Object.entries(facts)
            .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
            .join(', ');
        const matchedSummary = matched_rules.length > 0 ? matched_rules.join(', ') : 'default';
        const explanation = `${decision} by ${matchedSummary} (${reason_codes.join(', ')}); facts: ${factsSummary || 'none'}.`;
        return {
            status: 200,
            body: {
                decision,
                reason_codes,
                matched_rules,
                actions,
                balance_after: account.balance,
                facts,
                explanation,
            },
        };
    }
    recordHistory(session, event, tsMs) {
        session.history.push({ event, tsMs, seq: event.seq });
        session.eventsBySeq.set(event.seq, event);
    }
};
PipelineService = __decorate([
    Injectable(),
    __metadata("design:paramtypes", [RuleCompilerService,
        FeaturesService,
        RuleEngineService])
], PipelineService);
export { PipelineService };
//# sourceMappingURL=pipeline.service.js.map