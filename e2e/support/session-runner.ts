import { randomUUID } from 'node:crypto';
import { type APIRequestContext, expect } from '@playwright/test';
import { FakeRunner, type Frame, type PairedHost } from './fake-runner';

/** One entry of a session's log, as the runner reports it on `events.append`. */
export interface ReportedEvent {
  kind: string;
  payload?: Record<string, unknown>;
  /** When it happened; the control plane stores it as sent, so a spec can back-date it. */
  occurredAt: Date;
}

/**
 * A runner on the link that reports sessions' logs (`fake-runner.ts`), so a
 * spec can put a session in any state a real agent would, at any time in the
 * past: the control plane folds what it is sent, as it does a real runner's
 * `events.append`. It answers no command; a session it is asked to start
 * stays starting until the spec reports it started.
 */
export class SessionRunner extends FakeRunner {
  /** The keys are `<run>:<n>`, as a real runner numbers its log. */
  private readonly run = randomUUID();
  private sent = 0;

  private constructor(host: PairedHost) {
    super(host, 'session.image');
  }

  /**
   * Pair a host for the caller's workspace and hold its link. Pairing is
   * throttled per address, so a spec file pairs one.
   */
  static async pair(api: APIRequestContext, name: string): Promise<SessionRunner> {
    const runner = new SessionRunner(await FakeRunner.pairHost(api, name, 'e2e-sessions.local'));
    await runner.dial();
    return runner;
  }

  /** Append `events` to a session's log and wait until the control plane has stored them. */
  async report(sessionId: string, events: readonly ReportedEvent[]): Promise<void> {
    const batchId = randomUUID();
    const from = this.frames.length;
    this.send({
      type: 'events.append',
      batchId,
      sessionId,
      events: events.map((event) => ({
        idempotencyKey: `${this.run}:${++this.sent}`,
        kind: event.kind,
        payload: JSON.stringify(event.payload ?? {}),
        occurredAt: event.occurredAt.toISOString(),
      })),
    });
    let ack: Frame | undefined;
    await expect
      .poll(
        () => {
          ack = this.frames
            .slice(from)
            .find((frame) => frame.type === 'events.ack' && frame.batchId === batchId);
          return ack !== undefined;
        },
        { message: 'events.ack for the batch', timeout: 15_000 },
      )
      .toBe(true);
    expect(ack?.rejected ?? [], 'no event refused').toEqual([]);
    expect((ack?.accepted as string[] | undefined)?.length).toBe(events.length);
  }

  protected afterHello(): void {}

  protected answer(): void {}
}
