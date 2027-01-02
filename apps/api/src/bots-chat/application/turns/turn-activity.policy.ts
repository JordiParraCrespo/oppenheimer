import { type BotEngineEvent, LOOP_GUARD_DATA_KEY } from '@oppenheimer/backend-agents';
import {
  BOT_TURN_LOOP_REFUSALS,
  BOT_TURN_NO_PROGRESS_CALLS,
} from '../../domain/turns/bot-turn.entity';

/** What one of the engine's events says about a running turn. */
export interface TurnActivityReading {
  /** The loop guard has refused `BOT_TURN_LOOP_REFUSALS` of its calls: the turn stops as `loop`. */
  looping: boolean;
  /**
   * The turn has made `BOT_TURN_NO_PROGRESS_CALLS` tool calls since it last
   * wrote text to the person or was steered by them: it stops as `adrift`.
   */
  adrift: boolean;
  /**
   * How long beyond the idle limit the model may now stay silent before the
   * turn stalls (a provider retry's delay); null while one of its tools
   * runs, when silence is the tool's and not the model's.
   */
  graceMs: number | null;
}

/**
 * The state the cancel watch reads from a turn's events, kept apart from its
 * timers (`TurnCancelWatchFactory`): how many tools are running, so a tool
 * that takes long is not a silent model, how many calls the engine's loop
 * guard has refused, and how many tool calls the turn has made since its last
 * progress (text to the person, or a steer from them; a compaction is not
 * one, or churn that fills the context would hide itself). A new reason to stop a turn from what its events
 * say is a field here, not another counter in the watch.
 */
export class TurnActivity {
  private toolsRunning = 0;
  private refusals = 0;
  private callsSinceProgress = 0;

  saw(event: BotEngineEvent): TurnActivityReading {
    if (event.type === 'tool.started') this.toolsRunning += 1;
    if (event.type === 'tool.finished') {
      this.toolsRunning = Math.max(0, this.toolsRunning - 1);
      if (event.data?.[LOOP_GUARD_DATA_KEY] === 'refused') this.refusals += 1;
      this.callsSinceProgress += 1;
    }
    if (isProgress(event)) this.callsSinceProgress = 0;
    return {
      looping: this.refusals >= BOT_TURN_LOOP_REFUSALS,
      adrift: this.callsSinceProgress >= BOT_TURN_NO_PROGRESS_CALLS,
      graceMs: this.graceFor(event),
    };
  }

  private graceFor(event: BotEngineEvent): number | null {
    if (this.toolsRunning > 0) return null;
    return event.type === 'retrying' ? (event.delayMs ?? 0) : 0;
  }
}

/** Whether an event moves the turn on for the person: words they can read, or a steer of theirs. */
function isProgress(event: BotEngineEvent): boolean {
  if (event.type === 'steered') return true;
  return (event.type === 'text.delta' || event.type === 'text.done') && event.text.trim() !== '';
}
