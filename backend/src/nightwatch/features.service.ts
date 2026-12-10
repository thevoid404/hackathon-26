import { Injectable } from '@nestjs/common';
import {
  CompiledRuleset,
  Condition,
  MONEY_OUT_TYPES,
  SessionState,
} from './types.js';
import {
  FEATURE_DEFS,
  FeatureDef,
  KNOWN_BUILTIN_FACTS,
} from './keyword-table.js';
import {
  calendarDaysBetween,
  parseDateYMD,
  parseDhakaTimestamp,
} from './time.util.js';

export function getEventPath(
  event: Record<string, any>,
  dottedPath: string,
): unknown {
  const parts = dottedPath.split('.');
  let cur: unknown = event;
  for (const part of parts) {
    if (
      cur === null ||
      cur === undefined ||
      typeof cur !== 'object' ||
      Array.isArray(cur)
    ) {
      return null;
    }
    if (!Object.prototype.hasOwnProperty.call(cur, part)) {
      return null;
    }
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur === undefined ? null : cur;
}

@Injectable()
export class FeaturesService {
  collectReferencedFacts(ruleset: CompiledRuleset): string[] {
    const seen = new Set<string>();
    const ordered: string[] = [];

    const visit = (cond: Condition) => {
      if ('all' in cond) {
        for (const child of cond.all) visit(child);
      } else if ('any' in cond) {
        for (const child of cond.any) visit(child);
      } else if ('not' in cond) {
        visit(cond.not);
      } else if ('fact' in cond) {
        const f = cond.fact;
        if (
          (KNOWN_BUILTIN_FACTS.has(f) ||
            Object.prototype.hasOwnProperty.call(FEATURE_DEFS, f)) &&
          !seen.has(f)
        ) {
          seen.add(f);
          ordered.push(f);
        }
      }
    };

    for (const rule of ruleset.rules) {
      if (rule.enabled) {
        visit(rule.when);
      }
    }
    return ordered;
  }

  computeFacts(
    event: Record<string, any>,
    tsMs: number,
    session: SessionState,
    factNames: string[],
  ): Record<string, string | number | boolean | null> {
    const out: Record<string, string | number | boolean | null> = {};
    for (const name of factNames) {
      out[name] = this.computeSingleFact(event, tsMs, session, name);
    }
    return out;
  }

  computeSingleFact(
    event: Record<string, any>,
    tsMs: number,
    session: SessionState,
    name: string,
  ): string | number | boolean | null {
    if (KNOWN_BUILTIN_FACTS.has(name)) {
      return this.computeBuiltinFact(event, tsMs, session, name);
    }
    if (Object.prototype.hasOwnProperty.call(FEATURE_DEFS, name)) {
      return this.computeFeature(event, tsMs, session, FEATURE_DEFS[name]);
    }
    return null;
  }

  private computeBuiltinFact(
    event: Record<string, any>,
    tsMs: number,
    session: SessionState,
    name: string,
  ): string | number | boolean | null {
    const isMoneyOut = MONEY_OUT_TYPES.has(event.type);
    const isTransfer = event.type === 'TRANSFER';

    switch (name) {
      case 'account.balance': {
        if (!isMoneyOut) return null;
        const acc = session.accounts.get(event.account_id);
        return acc ? acc.balance : null;
      }
      case 'txn.hour': {
        if (!isMoneyOut) return null;
        const parsed = parseDhakaTimestamp(event.ts);
        return parsed ? parsed.hour : null;
      }
      case 'txn.geo_is_home': {
        if (
          (event.type !== 'TRANSFER' && event.type !== 'MFS_CASHOUT') ||
          typeof event.geo !== 'string'
        ) {
          return null;
        }
        return event.geo === event.customer?.home_geo;
      }
      case 'txn.amount_pct_of_monthly_avg': {
        if (!isMoneyOut) return null;
        const avg = Math.max(1, event.customer?.avg_monthly_out ?? 0);
        const pct = (BigInt(event.amount) * 100n) / BigInt(avg);
        return Number(pct);
      }
      case 'counterparty.is_new': {
        if (!isTransfer) return null;
        return event.counterparty?.first_seen === null;
      }
      case 'counterparty.first_seen_days': {
        if (!isTransfer || event.counterparty?.first_seen === null) return null;
        const tsParsed = parseDhakaTimestamp(event.ts);
        const fsParsed = parseDateYMD(event.counterparty.first_seen);
        if (!tsParsed || !fsParsed) return null;
        return calendarDaysBetween(tsParsed, fsParsed);
      }
      case 'counterparty.confirmed_fraud': {
        if (!isTransfer) return null;
        return session.confirmedFraudPayees.has(
          event.counterparty?.account_id,
        );
      }
      case 'counterparty.mins_since_beneficiary_add': {
        if (!isTransfer) return null;
        const custId = event.customer?.id;
        const cpAccountId = event.counterparty?.account_id;
        if (!custId || !cpAccountId) return null;
        for (let i = session.history.length - 1; i >= 0; i--) {
          const h = session.history[i];
          if (
            h.event.type === 'BENEFICIARY_ADD' &&
            h.event.customer?.id === custId &&
            h.event.beneficiary?.account_id === cpAccountId
          ) {
            return Math.floor((tsMs - h.tsMs) / 60_000);
          }
        }
        return null;
      }
      default:
        return null;
    }
  }

  private computeFeature(
    event: Record<string, any>,
    tsMs: number,
    session: SessionState,
    def: FeatureDef,
  ): string | number | boolean | null {
    const currentKey = getEventPath(event, def.keyPath);
    if (currentKey === null) {
      return null;
    }

    if (def.agg === 'mins_since' || def.agg === 'last_field') {
      for (let i = session.history.length - 1; i >= 0; i--) {
        const h = session.history[i];
        if (!def.eventTypes.includes(h.event.type)) continue;
        const hKey = getEventPath(h.event, def.keyPath);
        if (hKey === null || hKey !== currentKey) continue;
        if (def.filter && !def.filter(h.event)) continue;

        if (def.agg === 'mins_since') {
          return Math.floor((tsMs - h.tsMs) / 60_000);
        }
        const val = getEventPath(h.event, def.fieldPath!);
        if (
          typeof val === 'string' ||
          typeof val === 'number' ||
          typeof val === 'boolean'
        ) {
          return val;
        }
        return null;
      }
      return null;
    }

    const minTsMs = tsMs - (def.windowMins ?? 0) * 60_000;
    const matchedEvents: Record<string, any>[] = [];

    for (let i = session.history.length - 1; i >= 0; i--) {
      const h = session.history[i];
      if (h.tsMs < minTsMs) break;
      if (h.tsMs > tsMs) continue;
      if (!def.eventTypes.includes(h.event.type)) continue;
      const hKey = getEventPath(h.event, def.keyPath);
      if (hKey === null || hKey !== currentKey) continue;
      if (def.filter && !def.filter(h.event)) continue;
      matchedEvents.push(h.event);
    }

    if (
      def.includeCurrent &&
      def.eventTypes.includes(event.type) &&
      (!def.filter || def.filter(event))
    ) {
      matchedEvents.push(event);
    }

    if (matchedEvents.length === 0) {
      return def.emptyVal;
    }

    switch (def.agg) {
      case 'count':
        return matchedEvents.length;
      case 'sum': {
        let sum = 0n;
        for (const e of matchedEvents) {
          const v = getEventPath(e, def.fieldPath!);
          if (typeof v === 'number' && Number.isInteger(v)) {
            sum += BigInt(v);
          }
        }
        return Number(sum);
      }
      case 'max': {
        let maxVal: number | null = null;
        for (const e of matchedEvents) {
          const v = getEventPath(e, def.fieldPath!);
          if (typeof v === 'number') {
            if (maxVal === null || v > maxVal) {
              maxVal = v;
            }
          }
        }
        return maxVal;
      }
      case 'distinct_count': {
        const distinct = new Set<string>();
        for (const e of matchedEvents) {
          const v = getEventPath(e, def.fieldPath!);
          if (v !== null) {
            distinct.add(`${typeof v}:${JSON.stringify(v)}`);
          }
        }
        return distinct.size;
      }
    }
  }
}
