import { createHash } from 'node:crypto';
import type { AutomationId, BotId, BotRoutineActivity, OrganizationId } from '@oppenheimer/shared';
import type { AutomationRunOutcome, AutomationSkipReason } from '@oppenheimer/shared/automations';
import { Duration } from '@oppenheimer/shared/time';
import { BotMessageEntity } from '../messages/bot-message.entity';
import { promptText } from '../tools/bot-prompt-text.policy';
import { repeatedBlockerAsk } from '../turns/bot-recovery.policy';
import { BotTurnEntity } from '../turns/bot-turn.entity';

/**
 * When a bot speaks without being asked (2026-11-15, after OpenAI's dots:
 * "reaches out with results or decisions that need you"). One statement,
 * read by \`notify\` and by a routine's run, so the two cannot drift.
 */
export const WORTH_SAYING = promptText('core/wake-worth-saying');

/** What fired, as a routine's turn opens with it. */
export interface RoutineFiring {
  automationId: AutomationId;
  runId: string;
  name: string;
  /**
   * The routine's prompt, with the event that fired it appended as untrusted
   * data when an event did (automations' `composeRunPrompt`).
   */
  instructions: string;
}

/**
 * The key that makes a routine's run one turn: a run dispatched twice finds
 * the turn the first dispatch queued. It names the routine first, so the
 * routine's live turns are found by prefix.
 */
export function routineSourceKey(automationId: AutomationId, runId: string): string {
  return `${routinePrefix(automationId)}${runId}`;
}

/** What a bot can do to its routines through `update_routine`. */
export const ROUTINE_ACTIONS = [
  'list',
  'create',
  'update',
  'pause',
  'resume',
  'delete',
  'run_now',
] as const;
export type RoutineAction = (typeof ROUTINE_ACTIONS)[number];

/**
 * Whether the owner has to consent to the bot doing this to a routine: only
 * what spends nothing and can be undone runs
 * without a card, which is reading the list and pausing. A run the bot starts
 * is spend nobody clicked for, so `run_now` asks like a save does. The one
 * exception is the turn of the person's own `/schedule`:
 * their command is the consent to the routine it asks for, so a `create` in
 * that turn runs; changing or deleting one still asks.
 */
export function routineCallAsks(action: RoutineAction, ranSchedule = false): boolean {
  if (action === 'create' && ranSchedule) return false;
  return action !== 'list' && action !== 'pause';
}

/**
 * The turn's message when the person runs `/schedule <request>`: save the
 * routine it asks for now, on a schedule in their time zone, and say what was
 * saved. A schedule runs at most once a day at a time of day; a request for
 * minutes is a `/loop`, and one with no time is asked about, never guessed.
 */
export function scheduleSetPrompt(request: string): string {
  return promptText('core/turn-slash-command.schedule', { request });
}

/** How a routine's run stays silent about a blocker the person already knows. */
export const ROUTINE_QUIET = promptText('routines/wake.quiet');

/** Every turn of one routine's runs begins with this. */
export function routinePrefix(automationId: AutomationId): string {
  return `automation-run:${automationId}:`;
}

/**
 * The words the bot reads when a routine fires: which one, how to come back
 * to the chat, then what it says to do. The chat shows no line for the run, so
 * what the bot writes is all the person sees of it: it has
 * to read as the bot dropping by, never as a job's output.
 */
export function routineOpening(firing: RoutineFiring): string {
  return promptText('routines/wake.opening', {
    name: firing.name,
    worthSaying: WORTH_SAYING,
    repeatedBlocker: repeatedBlockerAsk(ROUTINE_QUIET),
    instructions: firing.instructions,
  });
}

/**
 * A routine's turn: queued in the background lane, on the bot's provider,
 * model and effort as they are now, opened by an event that names the
 * routine for the bot (the chat draws no line for it), keyed so the run
 * queues it once.
 */
export function routineTurn(
  props: Omit<Parameters<typeof BotTurnEntity.queue>[0], 'origin' | 'sourceKey'>,
  firing: RoutineFiring,
): { turn: BotTurnEntity; opening: BotMessageEntity } {
  const turn = BotTurnEntity.queue({
    ...props,
    origin: 'routine',
    // Work nobody waits on: after your messages and other bots'.
    lane: 'background',
    sourceKey: routineSourceKey(firing.automationId, firing.runId),
  });
  const opening = BotMessageEntity.createNew({
    organizationId: props.organizationId,
    botId: props.botId,
    turnId: turn.id,
    role: 'event',
    content: routineOpening(firing),
    event: {
      kind: 'routine',
      activity: 'ran',
      automationId: firing.automationId,
      runId: firing.runId,
      name: firing.name,
      reason: null,
    },
    steps: [],
    position: 0,
  });
  return { turn, opening };
}

/** Something that became of a routine outside any turn, keyed by what reported it. */
export interface RoutineActivity {
  /** The domain event's id, so a delivery made twice is one line. */
  id: string;
  organizationId: OrganizationId;
  botId: BotId;
  automationId: AutomationId;
  runId: string | null;
  name: string;
  activity: Exclude<BotRoutineActivity, 'ran'>;
  /** A pause's reason, or a failed run's skip reason or `expired`; null otherwise. */
  reason: string | null;
  /** When it happened: the event's own time, never when it was delivered. */
  at: Date;
}

/**
 * The skip reasons a bot's chat reports as a failed run. A run skipped because
 * the routine is paused, deleted, still busy with its last run or fired by our
 * own event did what the owner asked; one skipped because it could not start
 * is followed by the pause that says why (`bot_provider_missing`).
 */
const FAILED_SKIPS: readonly AutomationSkipReason[] = [
  'automation_rate_limited',
  'workspace_rate_limited',
  'missed',
  'agent_unavailable',
];

/**
 * Whether a run's new outcome is a failure the chat reports, and why:
 * `expired`, or the skip reason; null when there is nothing to say.
 */
export function routineFailureOf(
  outcome: AutomationRunOutcome,
  skipReason: AutomationSkipReason | null,
): string | null {
  if (outcome === 'expired') return 'expired';
  if (outcome === 'skipped' && skipReason && FAILED_SKIPS.includes(skipReason)) return skipReason;
  return null;
}

const HOUR_MS = Duration.hours(1).toMilliseconds();

/** The skips that come in bursts: one line an hour says the cap was reached. */
const RATE_LIMITED_SKIPS: readonly string[] = ['automation_rate_limited', 'workspace_rate_limited'];

/**
 * The id of the line a failed run is told by. Each failure is its own line,
 * keyed by its event, except a rate limit: every run of the routine refused
 * by the same cap in the same clock hour is one line, keyed by the routine,
 * the reason and the hour, so a burst of events past the cap says so once
 * instead of once a run.
 */
export function routineFailureLineId(
  eventId: string,
  automationId: AutomationId,
  reason: string,
  at: Date,
): string {
  if (!RATE_LIMITED_SKIPS.includes(reason)) return eventId;
  const hour = Math.floor(at.getTime() / HOUR_MS);
  return uuidV5(`${automationId}:${reason}:${hour}`, ROUTINE_FAILURE_NAMESPACE);
}

/** The RFC 4122 namespace of the coalesced failure lines' names. `bot_message.id` is a uuid. */
const ROUTINE_FAILURE_NAMESPACE = '6f1c2b8e-3d4a-4f5e-9a7b-1c2d3e4f5a6b';

/** RFC 4122 §4.3 name-based UUID, version 5 (SHA-1): the same name, the same id. */
export function uuidV5(name: string, namespace: string): string {
  const bytes = createHash('sha1')
    .update(Buffer.from(namespace.replaceAll('-', ''), 'hex'))
    .update(name, 'utf8')
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** What the bot reads when its history reaches the line: the same news, in words. */
export function routineActivityText(activity: RoutineActivity): string {
  const { name } = activity;
  switch (activity.activity) {
    case 'saved':
      return promptText('routines/wake.saved', { name });
    case 'changed':
      return promptText('routines/wake.changed', { name });
    case 'paused':
      if (activity.reason === 'bot_provider_missing') {
        return promptText('routines/wake.paused-no-provider', { name });
      }
      return activity.reason === 'slack_access_lost'
        ? promptText('routines/wake.paused-no-slack', { name })
        : promptText('routines/wake.paused', { name });
    case 'resumed':
      return promptText('routines/wake.resumed', { name });
    case 'deleted':
      return promptText('routines/wake.deleted', { name });
    case 'failed':
      return promptText('routines/wake.run-did-not-start', {
        name,
        reason: activity.reason ?? promptText('routines/wake.reason-unknown'),
      });
  }
}

/**
 * A routine's activity as a line of its bot's chat: an event outside any turn,
 * at the moment it happened,
 * however late the outbox delivers it.
 */
export function routineActivityLine(activity: RoutineActivity): BotMessageEntity {
  const line = BotMessageEntity.create({
    id: activity.id,
    createdAt: activity.at,
    updatedAt: activity.at,
    props: {
      organizationId: activity.organizationId,
      botId: activity.botId,
      turnId: null,
      role: 'event',
      content: routineActivityText(activity),
      event: {
        kind: 'routine',
        activity: activity.activity,
        automationId: activity.automationId,
        runId: activity.runId,
        name: activity.name,
        reason: activity.reason,
      },
      steps: [],
      position: 0,
    },
  });
  line.validate();
  return line;
}

/** The tool that ends a turn nobody is waiting on with nothing to say. */
export const QUIET_TOOL = 'nothing_to_report';

/**
 * Set on the data of any other call that ends the turn as `nothing_to_report`
 * does: a follow-up's check whose outcome the person does not hear.
 */
export const QUIET_DATA_KEY = 'quiet';

/**
 * What `nothing_to_report` answers:
 * the turn ends here, with the call as its one activity line and no message,
 * so a heartbeat that found nothing is one collapsed line in the chat.
 */
export function quietTurnAnswer(): string {
  return promptText('core/tools-notice.quiet-turn-answer');
}

/**
 * What a turn keeps of the bot's words, told what happens in order. From a
 * `nothing_to_report` call that
 * went through, what the bot writes is not kept, because a model told to
 * write nothing still writes (2026-11-12: a routine's blocker, said again
 * around the call on every run); a turn that ends quiet also takes back
 * the words it kept before, so a quiet turn is its activity lines and no
 * message. Another call ending after it lifts the silence: the bot went on
 * to do something, and what it says about that is kept. So does a message
 * the person steers in, which is theirs to have answered. `Word` is
 * whatever the caller keeps of a block of text: the stored message, or the
 * text itself.
 */
export class QuietTurn<Word> {
  private quiet = false;
  private kept: Word[] = [];

  /** A call ended; `quiet` when its answer said it ends the turn quiet (`QUIET_DATA_KEY`). */
  finished(tool: string, isError: boolean, quiet = false): void {
    this.quiet = (tool === QUIET_TOOL || quiet) && !isError;
  }

  /** The person wrote to the bot mid-turn. */
  steered(): void {
    this.quiet = false;
  }

  /** Whether what the bot writes now is dropped. */
  get silent(): boolean {
    return this.quiet;
  }

  /** The bot finished a block of text: `word()` is made and kept unless the turn is silent. */
  said(word: () => Word): Word | null {
    if (this.quiet) return null;
    const made = word();
    this.kept.push(made);
    return made;
  }

  /** The turn ended: the words it takes back, which are all it kept when it ends quiet. */
  ended(): Word[] {
    if (!this.quiet) return [];
    const back = this.kept;
    this.kept = [];
    return back;
  }

  /** The words the turn keeps so far. */
  get words(): readonly Word[] {
    return this.kept;
  }
}
