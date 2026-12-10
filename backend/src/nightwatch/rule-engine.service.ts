import { Injectable } from '@nestjs/common';
import {
  CompiledRule,
  CompiledRuleset,
  Condition,
  Decision,
  FraudReason,
  LeafCondition,
} from './types.js';
import { getEventPath } from './features.service.js';
import { compareCodePoints } from './time.util.js';

export interface RuleEngineResult {
  decision: Decision;
  reason_codes: FraudReason[];
  matched_rules: string[];
  shouldFreeze: boolean;
}

@Injectable()
export class RuleEngineService {
  evaluate(
    event: Record<string, any>,
    ruleset: CompiledRuleset,
    computedFacts: Record<string, unknown>,
  ): RuleEngineResult {
    const enabledRules = ruleset.rules
      .filter((r) => r.enabled)
      .sort((a, b) => {
        if (a.priority !== b.priority) {
          return a.priority - b.priority;
        }
        return compareCodePoints(a.id, b.id);
      });

    const matched: CompiledRule[] = [];

    for (const rule of enabledRules) {
      if (this.evalCondition(rule.when, event, computedFacts)) {
        matched.push(rule);
        if (rule.stop) {
          break;
        }
      }
    }

    if (matched.length === 0) {
      return {
        decision: ruleset.default.decision,
        reason_codes: [ruleset.default.reason],
        matched_rules: [],
        shouldFreeze: false,
      };
    }

    let decision: Decision = 'APPROVE';
    for (const r of matched) {
      if (r.then.decision === 'DECLINE') {
        decision = 'DECLINE';
        break;
      }
      if (r.then.decision === 'HOLD') {
        decision = 'HOLD';
      }
    }

    const matched_rules = matched.map((r) => r.id);

    const seenReasons = new Set<FraudReason>();
    const nonNoneReasons: FraudReason[] = [];
    for (const r of matched) {
      const reason = r.then.reason;
      if (reason !== 'NONE' && !seenReasons.has(reason)) {
        seenReasons.add(reason);
        nonNoneReasons.push(reason);
      }
    }
    const reason_codes: FraudReason[] =
      nonNoneReasons.length > 0 ? nonNoneReasons : ['NONE'];

    const shouldFreeze =
      decision === 'DECLINE' &&
      matched.some((r) => r.then.decision === 'DECLINE' && r.then.freeze);

    return {
      decision,
      reason_codes,
      matched_rules,
      shouldFreeze,
    };
  }

  evalCondition(
    cond: Condition,
    event: Record<string, any>,
    computedFacts: Record<string, unknown>,
  ): boolean {
    if ('all' in cond) {
      return cond.all.every((c) =>
        this.evalCondition(c, event, computedFacts),
      );
    }
    if ('any' in cond) {
      return cond.any.some((c) =>
        this.evalCondition(c, event, computedFacts),
      );
    }
    if ('not' in cond) {
      return !this.evalCondition(cond.not, event, computedFacts);
    }
    return this.evalLeaf(cond, event, computedFacts);
  }

  private evalLeaf(
    leaf: LeafCondition,
    event: Record<string, any>,
    computedFacts: Record<string, unknown>,
  ): boolean {
    const val = this.resolveFact(leaf.fact, event, computedFacts);

    if (leaf.op === 'is_missing') {
      return val === null || val === undefined;
    }

    if (val === null || val === undefined) {
      return false;
    }

    switch (leaf.op) {
      case 'eq':
        return typeof val === typeof leaf.value && val === leaf.value;
      case 'neq':
        return typeof val === typeof leaf.value && val !== leaf.value;
      case 'gt':
        return (
          typeof val === 'number' &&
          Number.isFinite(val) &&
          typeof leaf.value === 'number' &&
          Number.isFinite(leaf.value) &&
          val > leaf.value
        );
      case 'gte':
        return (
          typeof val === 'number' &&
          Number.isFinite(val) &&
          typeof leaf.value === 'number' &&
          Number.isFinite(leaf.value) &&
          val >= leaf.value
        );
      case 'lt':
        return (
          typeof val === 'number' &&
          Number.isFinite(val) &&
          typeof leaf.value === 'number' &&
          Number.isFinite(leaf.value) &&
          val < leaf.value
        );
      case 'lte':
        return (
          typeof val === 'number' &&
          Number.isFinite(val) &&
          typeof leaf.value === 'number' &&
          Number.isFinite(leaf.value) &&
          val <= leaf.value
        );
      case 'in':
        return (
          Array.isArray(leaf.value) &&
          leaf.value.some((el) => typeof el === typeof val && el === val)
        );
      case 'not_in':
        return (
          Array.isArray(leaf.value) &&
          !leaf.value.some((el) => typeof el === typeof val && el === val)
        );
      case 'contains_any': {
        if (
          typeof val !== 'string' ||
          !Array.isArray(leaf.value) ||
          leaf.value.length === 0
        ) {
          return false;
        }
        const normVal = val.normalize('NFC').toLowerCase();
        return leaf.value.some(
          (el) =>
            typeof el === 'string' &&
            normVal.includes(el.normalize('NFC').toLowerCase()),
        );
      }
      default:
        return false;
    }
  }

  private resolveFact(
    fact: string,
    event: Record<string, any>,
    computedFacts: Record<string, unknown>,
  ): unknown {
    if (fact.startsWith('event.')) {
      return getEventPath(event, fact.slice(6));
    }
    if (Object.prototype.hasOwnProperty.call(computedFacts, fact)) {
      return computedFacts[fact];
    }
    return null;
  }
}
