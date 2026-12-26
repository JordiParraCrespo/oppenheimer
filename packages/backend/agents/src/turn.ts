import { ToolLoopGuard } from '@oppenheimer/agents-sdk/adapter';
import type { BotEngineEvent, BotSteer, BotSteering, BotToolData } from './bot-engine';

/** The contract every engine here is held to is the SDK's; what follows is what an agent SDK's adapter adds to it. */
export {
  BOT_ENGINE_WORKING_EVERY_MS,
  describeError,
  failed,
  failureOf,
  guardTurn,
  type MessagePart,
  messageParts,
  runTool,
  toAsync,
} from '@oppenheimer/agents-sdk/adapter';

type ToolFinished = Extract<BotEngineEvent, { type: 'tool.finished' }>;

/**
 * When a rate-limit refusal says the provider may be called again: from
 * `retry-after-ms`, or `retry-after` in seconds or as an HTTP date; null
 * when neither is there or readable.
 */
export function resetFromHeaders(
  read: (name: string) => string | null | undefined,
  now = Date.now(),
): Date | null {
  const ms = Number(read('retry-after-ms'));
  if (Number.isFinite(ms) && ms > 0) return new Date(now + ms);
  const after = read('retry-after');
  if (!after) return null;
  const seconds = Number(after);
  if (Number.isFinite(seconds)) return seconds >= 0 ? new Date(now + seconds * 1_000) : null;
  const at = Date.parse(after);
  return Number.isNaN(at) ? null : new Date(at);
}

/**
 * What our tools' calls made, by call id, from the run of each call until
 * the engine reports its end: an SDK's own report of a call carries only
 * its words, so the adapter records the data as it runs the tool, and the
 * messages the person sent that rode its result (`deliverSteers`).
 */
export class ToolCallData {
  /** The turn's guard against calls that go round in circles: one per turn, as this is. */
  readonly loops = new ToolLoopGuard();
  private readonly byCall = new Map<string, BotToolData>();
  private readonly steersByCall = new Map<string, readonly BotSteer[]>();

  record(callId: unknown, data: BotToolData | undefined): void {
    if (typeof callId === 'string' && data) this.byCall.set(callId, data);
  }

  recordSteers(callId: string, steers: readonly BotSteer[]): void {
    this.steersByCall.set(callId, steers);
  }

  /** The call's data, handed out once. */
  take(callId: string): BotToolData | undefined {
    const data = this.byCall.get(callId);
    this.byCall.delete(callId);
    return data;
  }

  /**
   * A call's end as the engine reports it: `tool.finished` with the call's
   * data and the tool's own output (the steer note the model read after it
   * taken off), then `steered` when messages rode its result.
   */
  finished(event: Omit<ToolFinished, 'type' | 'data'>): BotEngineEvent[] {
    const data = this.take(event.callId);
    const steers = this.steersByCall.get(event.callId);
    this.steersByCall.delete(event.callId);
    const output = steers ? withoutSteerNote(event.output, steers) : event.output;
    const finished: BotEngineEvent = {
      type: 'tool.finished',
      ...event,
      output,
      ...(data ? { data } : {}),
    };
    return steers ? [finished, { type: 'steered', callId: event.callId, steers }] : [finished];
  }
}

/**
 * What the model reads after a call's result when the person sent messages
 * while it worked: each one, marked as theirs and as newer than what the
 * turn opened with, the way Claude Code tells its model of a message typed
 * mid-turn.
 */
export function steerNote(steers: readonly BotSteer[]): string {
  const said = steers.map((steer) => `<message>\n${steer.text}\n</message>`).join('\n');
  return `\n\n<person-sent-while-you-worked>\nThe person sent this while you were working. It is newer than their message that opened this turn: take it into account from here on.\n${said}\n</person-sent-while-you-worked>`;
}

/** `output` without the note `steerNote` added to its end; as it is when the note is not there. */
function withoutSteerNote(output: string, steers: readonly BotSteer[]): string {
  const note = steerNote(steers);
  return output.endsWith(note) ? output.slice(0, -note.length) : output;
}

/**
 * Hands what the person sent meanwhile to the model with a call's result
 * (`BotSteering`): asked once the call ran, unless the turn was stopped or
 * the SDK named no call to report it on, so nothing is taken that the turn
 * cannot say it delivered. The result's content with the note after it;
 * as it was when nothing was sent, or the ask failed.
 */
export async function deliverSteers(
  content: string,
  context: { steering?: BotSteering; signal: AbortSignal; callId?: unknown },
  made: ToolCallData,
): Promise<string> {
  const { steering, signal, callId } = context;
  if (!steering || typeof callId !== 'string' || signal.aborted) return content;
  let steers: readonly BotSteer[];
  try {
    steers = await steering.take();
  } catch {
    return content;
  }
  if (steers.length === 0) return content;
  made.recordSteers(callId, steers);
  return `${content}${steerNote(steers)}`;
}
