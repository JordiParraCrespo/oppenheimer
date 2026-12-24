import type { BotJobEvent } from '@oppenheimer/shared';
import type { BotJobEndedMessage } from '@oppenheimer/shared/protocol';
import { eventNote } from '../messages/bot-history.policy';
import { BotMessageEntity } from '../messages/bot-message.entity';
import { promptText } from '../tools/bot-prompt-text.policy';
import { BotTurnEntity } from './bot-turn.entity';

/**
 * A job a bot started on its host ended (`bot.job.ended`), as rules: the
 * turn it wakes the bot with and the line that opens it. Pure. The key `job:<id>` is the same however often the runner sends
 * the end (it sends again after a reconnect), so it queues one turn.
 */

/** What the runner says of a job that ended. */
export type EndedJob = BotJobEndedMessage['job'];

/** Where a job's wake's turn key begins. */
export const JOB_WAKE_KEY_PREFIX = 'job:';

/**
 * The turn a job's end queues and the event line that opens it: in the
 * background lane, as a subscription's wake is, in the conversation and with
 * the scopes and zone of the turn that started the job.
 */
export function jobWakeTurn(
  props: Omit<Parameters<typeof BotTurnEntity.queue>[0], 'origin' | 'sourceKey' | 'lane'>,
  job: EndedJob,
): { turn: BotTurnEntity; opening: BotMessageEntity } {
  const turn = BotTurnEntity.queue({
    ...props,
    origin: 'subscription',
    lane: 'background',
    sourceKey: `${JOB_WAKE_KEY_PREFIX}${job.id}`,
  });
  const event: BotJobEvent = {
    kind: 'job',
    jobId: job.id,
    name: job.name,
    command: job.command,
    state: job.state,
    exitCode: job.exitCode,
    durationMs: job.durationMs,
    published: job.published,
  };
  const opening = BotMessageEntity.createNew({
    organizationId: props.organizationId,
    botId: props.botId,
    turnId: turn.id,
    conversationId: turn.conversationId,
    role: 'event',
    content: jobWakeText(job),
    event,
    steps: [],
    position: 0,
  });
  return { turn, opening };
}

/** What the opening line tells the bot: the job, how it ended, what it published and printed. */
export function jobWakeText(job: EndedJob): string {
  return promptText('core/wake-job.opening', {
    name: job.name,
    jobId: job.id,
    state: job.state,
    exit:
      job.exitCode === null ? '' : promptText('core/wake-job.exit', { code: String(job.exitCode) }),
    duration: durationText(job.durationMs),
    command: job.command,
    reason: job.reason ? `${promptText('core/wake-job.reason', { reason: job.reason })}\n` : '',
    published:
      job.published.length > 0
        ? promptText('core/wake-job.published', { paths: job.published.join(', ') })
        : promptText('core/wake-job.published-none'),
    log: job.logTail.trim() === '' ? promptText('core/wake-job.no-log') : job.logTail,
  });
}

/** What a job's wake asks of the turn it opens, after its line. */
export function jobWakePrompt(event: BotJobEvent, content: string): string {
  const ask =
    event.state === 'succeeded'
      ? promptText('core/wake-job.ask-succeeded')
      : promptText('core/wake-job.ask-failed', { jobId: event.jobId });
  return `${eventNote(content)}\n\n${ask}`;
}

/** A duration as a person says it: `45s`, `12m 5s`, `3h 2m`. */
export function durationText(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}
