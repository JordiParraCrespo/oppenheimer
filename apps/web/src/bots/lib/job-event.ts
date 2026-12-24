import type { BotJobEvent } from '@oppenheimer/shared/schemas/bot';
import type { TFunction } from 'i18next';

/**
 * How a job's end reads, the one wording the chat line and the activity feed
 * share: "Job build finished in 2m 14s", "Job build failed (exit 1) after 7s".
 * The duration comes in already written, in the reader's locale.
 */
export function jobEventText(event: BotJobEvent, duration: string, t: TFunction): string {
  const values = { name: event.name, duration };
  if (event.state === 'failed' && event.exitCode === null) {
    return t('bots.chat.event.job.failedNoCode', values);
  }
  return t(`bots.chat.event.job.${event.state}`, { ...values, code: event.exitCode });
}

/** Whether the job ended in a way the reader should look at. */
export function isJobFailure(event: BotJobEvent): boolean {
  return event.state !== 'succeeded';
}
