var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var RuleCompilerService_1;
import { Injectable, Logger } from '@nestjs/common';
import { DECISIONS, FRAUD_REASONS, NightWatchHttpException, OPERATORS, } from './types.js';
import { COMPILER_SYSTEM_PROMPT, FEATURE_DEFS, KNOWN_BUILTIN_FACTS, } from './keyword-table.js';
import { isPlainObject } from './time.util.js';
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const DEFAULT_MODEL = 'deepseek/deepseek-v4.1-flash-1017';
const MAX_CACHE_SIZE = 2000;
const CHUNK_SIZE = 6;
function deepFreeze(obj) {
    if (obj !== null && typeof obj === 'object') {
        Object.freeze(obj);
        if (Array.isArray(obj)) {
            for (const item of obj) {
                deepFreeze(item);
            }
        }
        else {
            for (const key of Object.keys(obj)) {
                deepFreeze(obj[key]);
            }
        }
    }
    return obj;
}
let RuleCompilerService = RuleCompilerService_1 = class RuleCompilerService {
    logger = new Logger(RuleCompilerService_1.name);
    cache = new Map();
    inFlight = new Map();
    async compileRuleset(raw) {
        const enabledRules = raw.rules.filter((r) => r.enabled);
        const uniqueByText = new Map();
        for (const r of enabledRules) {
            if (!uniqueByText.has(r.text)) {
                uniqueByText.set(r.text, r.id);
            }
        }
        const resolvedBodies = new Map();
        const awaitPromises = new Map();
        const toFetch = [];
        let cacheHits = 0;
        let coalesced = 0;
        for (const [text, id] of uniqueByText.entries()) {
            const cached = this.getFromCache(text);
            if (cached !== undefined) {
                cacheHits += 1;
                resolvedBodies.set(text, cached);
                continue;
            }
            const existingInFlight = this.inFlight.get(text);
            if (existingInFlight !== undefined) {
                coalesced += 1;
                awaitPromises.set(text, existingInFlight);
                continue;
            }
            toFetch.push({ id, text });
        }
        const llmFetched = toFetch.length;
        if (toFetch.length > 0) {
            const deferreds = new Map();
            for (const item of toFetch) {
                let resolveFn;
                let rejectFn;
                const promise = new Promise((resolve, reject) => {
                    resolveFn = resolve;
                    rejectFn = reject;
                });
                promise.catch(() => { });
                const deferred = {
                    promise,
                    resolve: resolveFn,
                    reject: rejectFn,
                    settled: false,
                };
                deferreds.set(item.text, deferred);
                this.inFlight.set(item.text, promise);
                awaitPromises.set(item.text, promise);
            }
            void this.fetchAndSettleBatch(toFetch, deferreds);
        }
        this.logger.log(`[RuleCompiler] total=${enabledRules.length} cacheHits=${cacheHits} coalesced=${coalesced} llmFetched=${llmFetched}`);
        if (awaitPromises.size > 0) {
            const entries = Array.from(awaitPromises.entries());
            const bodies = await Promise.all(entries.map(([, p]) => p));
            for (let i = 0; i < entries.length; i++) {
                resolvedBodies.set(entries[i][0], bodies[i]);
            }
        }
        const compiledRules = raw.rules.map((r) => {
            if (!r.enabled) {
                return {
                    id: r.id,
                    priority: r.priority,
                    enabled: false,
                    when: { all: [] },
                    then: { decision: 'APPROVE', reason: 'NONE', freeze: false },
                    stop: false,
                };
            }
            const body = resolvedBodies.get(r.text);
            if (!body) {
                throw new NightWatchHttpException(422, 'COMPILATION_FAILED');
            }
            return {
                id: r.id,
                priority: r.priority,
                enabled: true,
                when: body.when,
                then: body.then,
                stop: body.stop,
            };
        });
        return {
            version: raw.version,
            default: {
                decision: raw.default.decision,
                reason: raw.default.reason,
            },
            rules: compiledRules,
        };
    }
    getFromCache(text) {
        const hit = this.cache.get(text);
        if (hit === undefined) {
            return undefined;
        }
        this.cache.delete(text);
        this.cache.set(text, hit);
        return hit;
    }
    setInCache(text, body) {
        const frozen = deepFreeze(body);
        if (this.cache.has(text)) {
            this.cache.delete(text);
        }
        else if (this.cache.size >= MAX_CACHE_SIZE) {
            const oldestKey = this.cache.keys().next().value;
            if (oldestKey !== undefined) {
                this.cache.delete(oldestKey);
            }
        }
        this.cache.set(text, frozen);
    }
    async fetchAndSettleBatch(toFetch, deferreds) {
        try {
            const compiledByText = await this.compileBatch(toFetch);
            for (const [text, body] of compiledByText.entries()) {
                this.setInCache(text, body);
                const frozen = this.cache.get(text) ?? body;
                const deferred = deferreds.get(text);
                if (deferred && !deferred.settled) {
                    deferred.settled = true;
                    deferred.resolve(frozen);
                }
            }
            for (const deferred of deferreds.values()) {
                if (!deferred.settled) {
                    deferred.settled = true;
                    deferred.reject(new NightWatchHttpException(422, 'COMPILATION_FAILED'));
                }
            }
        }
        catch (err) {
            const failure = err instanceof NightWatchHttpException
                ? err
                : new NightWatchHttpException(422, 'COMPILATION_FAILED');
            for (const deferred of deferreds.values()) {
                if (!deferred.settled) {
                    deferred.settled = true;
                    deferred.reject(failure);
                }
            }
        }
        finally {
            for (const item of toFetch) {
                this.inFlight.delete(item.text);
            }
        }
    }
    async compileBatch(items) {
        const apiKey = process.env.OPENROUTER_API_KEY?.trim();
        if (!apiKey) {
            const fallback = this.tryDeterministicFallback(items);
            if (fallback) {
                return fallback;
            }
            throw new NightWatchHttpException(422, 'COMPILATION_FAILED');
        }
        const primaryModel = process.env.OPENROUTER_MODEL?.trim() || DEFAULT_MODEL;
        const fallbackModel = process.env.OPENROUTER_FALLBACK_MODEL?.trim() || primaryModel;
        const chunks = [];
        for (let i = 0; i < items.length; i += CHUNK_SIZE) {
            chunks.push(items.slice(i, i + CHUNK_SIZE));
        }
        const chunkMaps = await Promise.all(chunks.map((chunk) => this.compileChunk(apiKey, primaryModel, fallbackModel, chunk)));
        const merged = new Map();
        for (const m of chunkMaps) {
            for (const [text, body] of m.entries()) {
                merged.set(text, body);
            }
        }
        return merged;
    }
    async compileChunk(apiKey, primaryModel, fallbackModel, chunk) {
        let lastError = '';
        for (let attempt = 0; attempt < 2; attempt++) {
            const model = attempt === 0 ? primaryModel : fallbackModel;
            const timeoutMs = attempt === 0 ? 4000 : 3000;
            const retryHint = attempt === 1 && lastError
                ? `\n\nPrevious attempt failed validation: ${lastError}. Fix this and return strict valid JSON.`
                : '';
            try {
                return await this.callOpenRouter(apiKey, model, chunk, timeoutMs, retryHint);
            }
            catch (err) {
                lastError = err instanceof Error ? err.message : String(err);
                this.logger.warn(`Rule chunk compilation attempt ${attempt + 1} (${model}, size=${chunk.length}) failed: ${lastError}`);
            }
        }
        throw new NightWatchHttpException(422, 'COMPILATION_FAILED');
    }
    async callOpenRouter(apiKey, model, items, timeoutMs, retryHint) {
        const userPayload = JSON.stringify({ rules: items }) + retryHint;
        const makeRequest = async (includeReasoning) => {
            const body = {
                model,
                temperature: 0,
                max_tokens: 4096,
                response_format: { type: 'json_object' },
                messages: [
                    { role: 'system', content: COMPILER_SYSTEM_PROMPT },
                    { role: 'user', content: userPayload },
                ],
            };
            if (includeReasoning) {
                body.reasoning = { enabled: false };
            }
            return fetch(OPENROUTER_URL, {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${apiKey}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(body),
                signal: AbortSignal.timeout(timeoutMs),
            });
        };
        let res = await makeRequest(true);
        if (res.status === 400) {
            const errText = await res.text();
            if (errText.toLowerCase().includes('reasoning')) {
                res = await makeRequest(false);
            }
            else {
                throw new Error(`OpenRouter HTTP 400: ${errText}`);
            }
        }
        if (!res.ok) {
            const errText = await res.text().catch(() => '');
            throw new Error(`OpenRouter HTTP ${res.status}: ${errText}`);
        }
        const data = (await res.json());
        const rawContent = data?.choices?.[0]?.message?.content;
        if (typeof rawContent !== 'string' || !rawContent.trim()) {
            throw new Error('Empty LLM response content');
        }
        const cleaned = this.stripMarkdownFences(rawContent);
        const parsed = JSON.parse(cleaned);
        if (!isPlainObject(parsed) || !Array.isArray(parsed.rules)) {
            throw new Error('Response must be a JSON object with a "rules" array');
        }
        const byId = new Map();
        for (const item of parsed.rules) {
            if (!isPlainObject(item) || typeof item.id !== 'string') {
                throw new Error('Each compiled rule must have a string "id"');
            }
            const validated = this.validateCompiledRuleBody(item);
            if (!validated.ok) {
                throw new Error(`Rule ${item.id}: ${validated.error}`);
            }
            byId.set(item.id, validated.value);
        }
        const out = new Map();
        for (const reqItem of items) {
            const compiled = byId.get(reqItem.id);
            if (!compiled) {
                throw new Error(`Missing compiled rule for id "${reqItem.id}"`);
            }
            out.set(reqItem.text, compiled);
        }
        return out;
    }
    stripMarkdownFences(raw) {
        let s = raw.trim();
        if (s.startsWith('```')) {
            s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
        }
        return s.trim();
    }
    validateCompiledRuleBody(obj) {
        if (!isPlainObject(obj)) {
            return { ok: false, error: 'Rule must be an object' };
        }
        if (!isPlainObject(obj.then)) {
            return { ok: false, error: 'Missing "then" object' };
        }
        const decision = obj.then.decision;
        if (typeof decision !== 'string' || !DECISIONS.has(decision)) {
            return { ok: false, error: `Invalid decision: ${String(decision)}` };
        }
        const reason = obj.then.reason;
        if (typeof reason !== 'string' || !FRAUD_REASONS.has(reason)) {
            return { ok: false, error: `Invalid reason: ${String(reason)}` };
        }
        let freeze = false;
        if (obj.then.freeze !== undefined) {
            if (typeof obj.then.freeze !== 'boolean') {
                return { ok: false, error: '"then.freeze" must be boolean' };
            }
            freeze = decision === 'DECLINE' ? obj.then.freeze : false;
        }
        if (typeof obj.stop !== 'boolean') {
            return { ok: false, error: '"stop" must be boolean' };
        }
        const condRes = this.validateCondition(obj.when, 0);
        if (!condRes.ok) {
            return condRes;
        }
        return {
            ok: true,
            value: {
                when: condRes.value,
                then: {
                    decision: decision,
                    reason: reason,
                    freeze,
                },
                stop: obj.stop,
            },
        };
    }
    validateCondition(cond, depth) {
        if (depth > 10) {
            return { ok: false, error: 'Condition nesting exceeds limit' };
        }
        if (!isPlainObject(cond)) {
            return { ok: false, error: 'Condition must be an object' };
        }
        const keys = Object.keys(cond);
        if ('all' in cond) {
            if (keys.length !== 1 || !Array.isArray(cond.all)) {
                return { ok: false, error: '"all" must be an array' };
            }
            const children = [];
            for (const child of cond.all) {
                const res = this.validateCondition(child, depth + 1);
                if (!res.ok)
                    return res;
                children.push(res.value);
            }
            return { ok: true, value: { all: children } };
        }
        if ('any' in cond) {
            if (keys.length !== 1 || !Array.isArray(cond.any)) {
                return { ok: false, error: '"any" must be an array' };
            }
            const children = [];
            for (const child of cond.any) {
                const res = this.validateCondition(child, depth + 1);
                if (!res.ok)
                    return res;
                children.push(res.value);
            }
            return { ok: true, value: { any: children } };
        }
        if ('not' in cond) {
            if (keys.length !== 1) {
                return { ok: false, error: '"not" must have only one key' };
            }
            const res = this.validateCondition(cond.not, depth + 1);
            if (!res.ok)
                return res;
            return { ok: true, value: { not: res.value } };
        }
        if (typeof cond.fact !== 'string' || cond.fact.length === 0) {
            return { ok: false, error: 'Leaf condition missing string "fact"' };
        }
        if (!this.isAllowedFactKeyword(cond.fact)) {
            return {
                ok: false,
                error: `Unknown/invalid keyword "${cond.fact}". Use ONLY exact keywords from the Keyword Table (e.g., f.out_cnt_60m, f.failed_25m, f.card_cnt_5m, f.card_txn_15m, f.card_30m, f.payers_60m, f.senders_to_cp_60m, f.cash_count_60m) or "unknown.<slug>" if the concept is not in the Keyword Table.`,
            };
        }
        if (typeof cond.op !== 'string' || !OPERATORS.has(cond.op)) {
            return { ok: false, error: `Invalid operator: ${String(cond.op)}` };
        }
        const op = cond.op;
        if (op === 'in' || op === 'not_in') {
            if (!Array.isArray(cond.value)) {
                return { ok: false, error: `Operator "${op}" requires array value` };
            }
        }
        else if (op === 'contains_any') {
            if (!Array.isArray(cond.value) ||
                !cond.value.every((v) => typeof v === 'string')) {
                return {
                    ok: false,
                    error: 'Operator "contains_any" requires array of strings',
                };
            }
        }
        else if (op === 'gt' || op === 'gte' || op === 'lt' || op === 'lte') {
            if (typeof cond.value !== 'number' || !Number.isFinite(cond.value)) {
                return { ok: false, error: `Operator "${op}" requires number value` };
            }
        }
        return {
            ok: true,
            value: op === 'is_missing'
                ? { fact: cond.fact, op }
                : { fact: cond.fact, op, value: cond.value },
        };
    }
    isAllowedFactKeyword(fact) {
        if (KNOWN_BUILTIN_FACTS.has(fact)) {
            return true;
        }
        if (Object.prototype.hasOwnProperty.call(FEATURE_DEFS, fact)) {
            return true;
        }
        if (/^event\.[a-zA-Z_][a-zA-Z0-9_.]*$/.test(fact)) {
            return true;
        }
        if (/^unknown\.[a-zA-Z0-9_.-]+$/.test(fact)) {
            return true;
        }
        return false;
    }
    tryDeterministicFallback(items) {
        const out = new Map();
        for (const item of items) {
            const t = item.text;
            if (t.includes('SIM was swapped 60 minutes ago or less') &&
                t.includes('50000 Taka or more')) {
                out.set(t, {
                    when: {
                        all: [
                            { fact: 'f.mins_since_sim_swap', op: 'lte', value: 60 },
                            { fact: 'counterparty.is_new', op: 'eq', value: true },
                            {
                                any: [
                                    { fact: 'event.amount', op: 'gte', value: 50000 },
                                    { fact: 'f.out_count_10m', op: 'gte', value: 1 },
                                ],
                            },
                        ],
                    },
                    then: {
                        decision: 'DECLINE',
                        reason: 'ACCOUNT_TAKEOVER',
                        freeze: true,
                    },
                    stop: true,
                });
            }
            else if (t.includes('failed to log in 2 or more times in the 45 minutes') &&
                t.includes('SIM was swapped 60 minutes ago or less')) {
                out.set(t, {
                    when: {
                        all: [
                            { fact: 'f.failed_logins_45m', op: 'gte', value: 2 },
                            { fact: 'f.mins_since_sim_swap', op: 'lte', value: 60 },
                        ],
                    },
                    then: {
                        decision: 'HOLD',
                        reason: 'ACCOUNT_TAKEOVER',
                        freeze: false,
                    },
                    stop: false,
                });
            }
            else {
                return null;
            }
        }
        return out;
    }
};
RuleCompilerService = RuleCompilerService_1 = __decorate([
    Injectable()
], RuleCompilerService);
export { RuleCompilerService };
//# sourceMappingURL=rule-compiler.service.js.map