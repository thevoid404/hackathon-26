import { vi } from 'vitest';
import { RuleCompilerService } from './rule-compiler.service.js';
import { NightWatchHttpException, RawRuleset } from './types.js';

function makeRuleset(
  version: string,
  id: string,
  priority: number,
  text: string,
): RawRuleset {
  return {
    version,
    default: { decision: 'APPROVE', reason: 'NONE' },
    rules: [{ id, priority, enabled: true, text }],
  };
}

describe('RuleCompilerService — Exact-Text LRU Cache & In-Flight Coalescing', () => {
  const originalApiKey = process.env.OPENROUTER_API_KEY;

  beforeEach(() => {
    process.env.OPENROUTER_API_KEY = 'test-key';
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalApiKey === undefined) {
      delete process.env.OPENROUTER_API_KEY;
    } else {
      process.env.OPENROUTER_API_KEY = originalApiKey;
    }
  });

  it('coalesces concurrent identical rule texts into 1 LLM call while preserving distinct ids/priorities, then serves cache hits in <10ms', async () => {
    const sharedText =
      'If the amount is 25000 Taka or more, hold it for the analysts as mule activity, and keep checking the rest.';

    let fetchCount = 0;
    let releaseFetch!: () => void;
    const fetchGate = new Promise<void>((resolve) => {
      releaseFetch = resolve;
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      fetchCount += 1;
      const body = JSON.parse(String(init?.body)) as {
        messages: Array<{ role: string; content: string }>;
      };
      const userPayload = JSON.parse(
        body.messages[1].content.split('\n')[0],
      ) as {
        rules: Array<{ id: string; text: string }>;
      };

      await fetchGate;

      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  rules: userPayload.rules.map((r) => ({
                    id: r.id,
                    when: { fact: 'event.amount', op: 'gte', value: 25000 },
                    then: {
                      decision: 'HOLD',
                      reason: 'MULE_ACTIVITY',
                      freeze: false,
                    },
                    stop: false,
                  })),
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const compiler = new RuleCompilerService();

    const p1 = compiler.compileRuleset(
      makeRuleset('V1', 'R-A', 10, sharedText),
    );
    const p2 = compiler.compileRuleset(
      makeRuleset('V2', 'R-B', 20, sharedText),
    );

    // Yield one microtask so fetch starts, then release gate
    await Promise.resolve();
    releaseFetch();

    const [res1, res2] = await Promise.all([p1, p2]);
    expect(fetchCount).toBe(1);
    expect(res1.rules[0].id).toBe('R-A');
    expect(res1.rules[0].priority).toBe(10);
    expect(res2.rules[0].id).toBe('R-B');
    expect(res2.rules[0].priority).toBe(20);
    expect(Object.isFrozen(res1.rules[0].when)).toBe(true);
    expect(Object.isFrozen(res1.rules[0].then)).toBe(true);

    // Third sequential call -> cache hit (< 10ms, 0 extra fetch calls)
    const t0 = performance.now();
    const res3 = await compiler.compileRuleset(
      makeRuleset('V3', 'R-C', 30, sharedText),
    );
    const elapsed = performance.now() - t0;

    expect(fetchCount).toBe(1);
    expect(elapsed).toBeLessThan(10);
    expect(res3.rules[0].id).toBe('R-C');
    expect(res3.rules[0].priority).toBe(30);
    expect(res3.rules[0].when).toEqual(res1.rules[0].when);
  });

  it('uses strictly exact case/whitespace cache keys', async () => {
    let fetchCount = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      fetchCount += 1;
      const body = JSON.parse(String(init?.body)) as {
        messages: Array<{ role: string; content: string }>;
      };
      const userPayload = JSON.parse(
        body.messages[1].content.split('\n')[0],
      ) as {
        rules: Array<{ id: string; text: string }>;
      };
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  rules: userPayload.rules.map((r) => ({
                    id: r.id,
                    when: { fact: 'event.amount', op: 'gte', value: 1000 },
                    then: {
                      decision: 'HOLD',
                      reason: 'MULE_ACTIVITY',
                      freeze: false,
                    },
                    stop: false,
                  })),
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const compiler = new RuleCompilerService();
    const baseText =
      'If the amount is 1000 Taka or more, hold it for the analysts as mule activity, and keep checking the rest.';

    await compiler.compileRuleset(makeRuleset('V1', 'R-1', 10, baseText));
    await compiler.compileRuleset(makeRuleset('V2', 'R-2', 10, `${baseText} `));
    await compiler.compileRuleset(
      makeRuleset('V3', 'R-3', 10, baseText.toLowerCase()),
    );

    expect(fetchCount).toBe(3);
  });

  it('never caches 422 failures, rejects all coalesced waiters, and clears inFlight for retry', async () => {
    let fetchCount = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      fetchCount += 1;
      // Fail attempts 1 & 2 (first compile's attempt + retry), succeed on attempt 3
      if (fetchCount <= 2) {
        return new Response('Upstream error', { status: 500 });
      }
      const body = JSON.parse(String(init?.body)) as {
        messages: Array<{ role: string; content: string }>;
      };
      const userPayload = JSON.parse(
        body.messages[1].content.split('\n')[0],
      ) as {
        rules: Array<{ id: string; text: string }>;
      };
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  rules: userPayload.rules.map((r) => ({
                    id: r.id,
                    when: { fact: 'event.amount', op: 'gte', value: 500 },
                    then: {
                      decision: 'HOLD',
                      reason: 'MULE_ACTIVITY',
                      freeze: false,
                    },
                    stop: false,
                  })),
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const compiler = new RuleCompilerService();
    const text =
      'If the amount is 500 Taka or more, hold it for the analysts as mule activity, and keep checking the rest.';

    const p1 = compiler.compileRuleset(makeRuleset('V1', 'R-1', 10, text));
    const p2 = compiler.compileRuleset(makeRuleset('V2', 'R-2', 20, text));

    await expect(p1).rejects.toBeInstanceOf(NightWatchHttpException);
    await expect(p2).rejects.toBeInstanceOf(NightWatchHttpException);
    expect(fetchCount).toBe(2);

    // Retry must succeed because failure was not cached and inFlight was cleared
    const res = await compiler.compileRuleset(makeRuleset('V3', 'R-3', 30, text));
    expect(res.rules[0].id).toBe('R-3');
    expect(fetchCount).toBe(3);
  });

  it('evicts least-recently-used entry past MAX_CACHE_SIZE = 2000 while keeping hot entries', async () => {
    let fetchCount = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      fetchCount += 1;
      const body = JSON.parse(String(init?.body)) as {
        messages: Array<{ role: string; content: string }>;
      };
      const userPayload = JSON.parse(
        body.messages[1].content.split('\n')[0],
      ) as {
        rules: Array<{ id: string; text: string }>;
      };
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  rules: userPayload.rules.map((r) => ({
                    id: r.id,
                    when: { fact: 'event.amount', op: 'gte', value: 100 },
                    then: {
                      decision: 'HOLD',
                      reason: 'MULE_ACTIVITY',
                      freeze: false,
                    },
                    stop: false,
                  })),
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const compiler = new RuleCompilerService();

    // Populate 2000 distinct cached rules in 20 batches of 100 (17 chunks of <=6 per batch = 340 fetches)
    for (let b = 0; b < 20; b++) {
      const rules = Array.from({ length: 100 }, (_, i) => ({
        id: `R-${b}-${i}`,
        priority: i,
        enabled: true,
        text: `Rule text #${b * 100 + i}`,
      }));
      await compiler.compileRuleset({
        version: `V-${b}`,
        default: { decision: 'APPROVE', reason: 'NONE' },
        rules,
      });
    }
    expect(fetchCount).toBe(340);

    // Touch Rule text #0 so it becomes hot, making Rule text #1 the LRU entry
    await compiler.compileRuleset(
      makeRuleset('V-HOT', 'R-HOT', 1, 'Rule text #0'),
    );
    expect(fetchCount).toBe(340);

    // Insert Rule text #2000 -> should evict Rule text #1 (NOT Rule text #0)
    await compiler.compileRuleset(
      makeRuleset('V-NEW', 'R-NEW', 1, 'Rule text #2000'),
    );
    expect(fetchCount).toBe(341);

    // Rule text #0 is still a cache hit
    await compiler.compileRuleset(
      makeRuleset('V-HOT-2', 'R-HOT-2', 1, 'Rule text #0'),
    );
    expect(fetchCount).toBe(341);

    // Rule text #1 was evicted, so it triggers a new fetch
    await compiler.compileRuleset(
      makeRuleset('V-EVICTED', 'R-EVICTED', 1, 'Rule text #1'),
    );
    expect(fetchCount).toBe(342);
  });

  it('splits large rulesets into parallel chunks of 6 and retries only failed chunks', async () => {
    let fetchCount = 0;
    let failedOnce = false;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      fetchCount += 1;
      const body = JSON.parse(String(init?.body)) as {
        messages: Array<{ role: string; content: string }>;
      };
      const userPayload = JSON.parse(
        body.messages[1].content.split('\n')[0],
      ) as {
        rules: Array<{ id: string; text: string }>;
      };

      // Fail only the single-rule tail chunk on its first attempt
      if (userPayload.rules.length === 1 && !failedOnce) {
        failedOnce = true;
        return new Response('Transient error', { status: 503 });
      }

      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  rules: userPayload.rules.map((r) => ({
                    id: r.id,
                    when: { fact: 'event.amount', op: 'gte', value: 100 },
                    then: {
                      decision: 'HOLD',
                      reason: 'MULE_ACTIVITY',
                      freeze: false,
                    },
                    stop: false,
                  })),
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const compiler = new RuleCompilerService();
    const rules = Array.from({ length: 13 }, (_, i) => ({
      id: `R-CHUNK-${i}`,
      priority: i,
      enabled: true,
      text: `Chunked rule #${i}`,
    }));

    const res = await compiler.compileRuleset({
      version: 'V-CHUNK',
      default: { decision: 'APPROVE', reason: 'NONE' },
      rules,
    });

    // 13 rules -> 3 chunks (6, 6, 1) + 1 retry on ONLY the failed chunk = 4 fetch calls
    expect(fetchCount).toBe(4);
    expect(res.rules).toHaveLength(13);
  });
});
