import { Injectable, OnModuleDestroy } from '@nestjs/common';
import {
  AccountState,
  HttpResult,
  SessionConfig,
  SessionState,
} from './types.js';
import { ValidationService } from './validation.service.js';
import { PipelineService } from './pipeline.service.js';
import { canonicalJson } from './time.util.js';

@Injectable()
export class SequencerService implements OnModuleDestroy {
  private readonly sessions = new Map<string, SessionState>();

  constructor(
    private readonly validation: ValidationService,
    private readonly pipeline: PipelineService,
  ) {}

  onModuleDestroy(): void {
    for (const session of this.sessions.values()) {
      if (session.gapTimer) {
        clearTimeout(session.gapTimer);
        session.gapTimer = null;
      }
      if (session.cleanupTimer) {
        clearTimeout(session.cleanupTimer);
        session.cleanupTimer = null;
      }
    }
  }

  async handleDecide(parsed: unknown): Promise<HttpResult> {
    const valid = this.validation.validate(parsed, (id) =>
      this.sessions.get(id),
    );
    if (!valid.ok) {
      return { status: 400, body: { error: valid.error } };
    }

    const event = valid.event;
    const sessionId = event.session_id as string;
    const seq = event.seq as number;
    const canonicalPayload = canonicalJson(event);

    let session = this.sessions.get(sessionId);
    if (!session) {
      session = this.createSession(sessionId, event.config as SessionConfig);
      this.sessions.set(sessionId, session);
    }

    const processed = session.processed.get(seq);
    if (processed) {
      if (processed.canonicalPayload === canonicalPayload) {
        return processed.response;
      }
      return { status: 409, body: { error: 'PAYLOAD_MISMATCH' } };
    }

    const inFlight = session.inFlight.get(seq);
    if (inFlight) {
      if (inFlight.canonicalPayload === canonicalPayload) {
        return new Promise<HttpResult>((resolve) => {
          inFlight.waiters.push(resolve);
        });
      }
      return { status: 409, body: { error: 'PAYLOAD_MISMATCH' } };
    }

    const buffered = session.pendingBuffer.get(seq);
    if (buffered) {
      if (buffered.canonicalPayload === canonicalPayload) {
        return new Promise<HttpResult>((resolve) => {
          buffered.waiters.push(resolve);
        });
      }
      return { status: 409, body: { error: 'PAYLOAD_MISMATCH' } };
    }

    if (seq < session.nextExpectedSeq) {
      return { status: 409, body: { error: 'STALE_SEQ' } };
    }

    return new Promise<HttpResult>((resolve) => {
      session.pendingBuffer.set(seq, {
        event,
        canonicalPayload,
        waiters: [resolve],
      });
      this.drainAndSchedule(session);
    });
  }

  private createSession(
    sessionId: string,
    config: SessionConfig,
  ): SessionState {
    const accounts = new Map<string, AccountState>();
    for (const acc of config.accounts) {
      accounts.set(acc.account_id, {
        accountId: acc.account_id,
        customerId: acc.customer_id,
        balance: acc.balance,
        frozen: false,
      });
    }

    return {
      sessionId,
      config,
      accounts,
      liveRuleset: {
        version: config.rules.version,
        default: {
          decision: config.rules.default.decision,
          reason: config.rules.default.reason,
        },
        rules: [],
      },
      history: [],
      eventsBySeq: new Map(),
      openHolds: new Map(),
      holdsByHour: new Map(),
      confirmedFraudPayees: new Set(),
      nextExpectedSeq: 1,
      processed: new Map(),
      inFlight: new Map(),
      skippedSeqs: new Set(),
      pendingBuffer: new Map(),
      gapTimer: null,
      cleanupTimer: null,
      processingChain: Promise.resolve(),
    };
  }

  private drainAndSchedule(session: SessionState): void {
    let drainedAny = false;

    while (session.pendingBuffer.has(session.nextExpectedSeq)) {
      const seq = session.nextExpectedSeq;
      const entry = session.pendingBuffer.get(seq)!;
      session.pendingBuffer.delete(seq);
      session.inFlight.set(seq, {
        canonicalPayload: entry.canonicalPayload,
        waiters: entry.waiters,
      });
      session.nextExpectedSeq += 1;
      drainedAny = true;
      this.enqueueExecution(session, seq, entry.event, entry.canonicalPayload);
    }

    if (session.pendingBuffer.size === 0) {
      if (session.gapTimer) {
        clearTimeout(session.gapTimer);
        session.gapTimer = null;
      }
      return;
    }

    if (drainedAny && session.gapTimer) {
      clearTimeout(session.gapTimer);
      session.gapTimer = null;
    }

    if (!session.gapTimer) {
      session.gapTimer = setTimeout(() => {
        session.gapTimer = null;
        if (session.pendingBuffer.size > 0) {
          session.skippedSeqs.add(session.nextExpectedSeq);
          session.nextExpectedSeq += 1;
          this.drainAndSchedule(session);
        }
      }, session.config.gap_timeout_ms);
    }
  }

  private enqueueExecution(
    session: SessionState,
    seq: number,
    event: Record<string, any>,
    canonicalPayload: string,
  ): void {
    session.processingChain = session.processingChain.then(async () => {
      let response: HttpResult;
      try {
        response = await this.pipeline.executeEvent(session, event);
      } catch {
        response = { status: 500, body: { error: 'INTERNAL_ERROR' } };
      }

      session.processed.set(seq, { canonicalPayload, response });
      const inFlight = session.inFlight.get(seq);
      session.inFlight.delete(seq);
      if (inFlight) {
        for (const resolve of inFlight.waiters) {
          resolve(response);
        }
      }

      if (event.type === 'SESSION_END') {
        this.scheduleSessionCleanup(session);
      }
    });
  }

  private scheduleSessionCleanup(session: SessionState): void {
    if (session.cleanupTimer) {
      clearTimeout(session.cleanupTimer);
    }
    const timer = setTimeout(() => {
      session.cleanupTimer = null;
      if (session.gapTimer) {
        clearTimeout(session.gapTimer);
        session.gapTimer = null;
      }
      this.sessions.delete(session.sessionId);
    }, 15 * 60 * 1000);
    timer.unref();
    session.cleanupTimer = timer;
  }
}
