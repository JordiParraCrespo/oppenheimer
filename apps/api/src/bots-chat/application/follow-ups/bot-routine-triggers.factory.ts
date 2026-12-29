import {
  GMAIL_TRIGGER_QUERY_MAX,
  type TriggerInputDto,
  triggerInputSchema,
} from '@oppenheimer/shared';
import {
  CRON_MIN_GAP_MINUTES,
  type GithubEventType,
  type ScheduleFrequency,
} from '@oppenheimer/shared/automations';
import { promptText } from '../../domain/tools/bot-prompt-text.policy';

/** How many days of matching mail a tracking trigger reads once when the call names none. */
export const GMAIL_TRACK_RECONCILE_DAYS_DEFAULT = 3;

/** A schedule as the bot writes it: the frequency and the fields that frequency reads. */
export interface RoutineScheduleInput {
  source: 'schedule';
  frequency: ScheduleFrequency;
  hour: number;
  minute: number;
  days?: number[];
  day_of_month?: number;
  date?: string;
  /** Cron: the five fields. */
  cron?: string;
  timezone?: string;
}

/** A GitHub event as the bot writes it: which, on which repositories, and an optional branch. */
export interface RoutineGithubInput {
  source: 'github';
  event: GithubEventType;
  repositories: number[];
  branch?: string;
}

/** New mail as the bot writes it, once the tool has resolved the account to its connection id. */
export interface RoutineGmailInput {
  source: 'gmail';
  account: string;
  query?: string;
  track?: { key_after: string; states: string[]; reconcile_days?: number };
}

/** New messages in Slack channels as the bot writes it: which channels, maybe one author, maybe replies. */
export interface RoutineSlackInput {
  source: 'slack';
  channels: string[];
  author?: string;
  thread_replies?: boolean;
}

/** A webhook as the bot writes it: just the source. Its URL is issued by the person, on the Routines tab. */
export interface RoutineWebhookInput {
  source: 'webhook';
}

export type RoutineTriggerInput =
  | RoutineScheduleInput
  | RoutineGithubInput
  | RoutineGmailInput
  | RoutineSlackInput
  | RoutineWebhookInput;

/**
 * How `update_routine`'s triggers become the automations' own trigger input: a
 * schedule in the sender's zone unless it names
 * one, a GitHub event filtered by branch or not, new mail on one account
 * filtered by a Gmail search or not, new messages in Slack channels by anyone
 * or one person, replies or not. Checked against the shared
 * schema, so a trigger the editor would refuse is refused here too, in a
 * sentence the model can act on. Pure.
 */
export function routineTriggers(
  inputs: readonly RoutineTriggerInput[],
  timeZone: string,
): { triggers: TriggerInputDto[] } | { refusal: string } {
  const triggers: TriggerInputDto[] = [];
  if (inputs.filter((input) => input.source === 'webhook').length > 1) {
    return { refusal: promptText('routines/tools.webhook-trigger-twice') };
  }
  for (const [index, input] of inputs.entries()) {
    const candidate =
      input.source === 'schedule'
        ? {
            source: 'schedule',
            frequency: input.frequency,
            hour: input.hour,
            minute: input.minute,
            ...(input.frequency === 'weekly' ? { days: input.days } : {}),
            ...(input.frequency === 'monthly' ? { dayOfMonth: input.day_of_month } : {}),
            ...(input.frequency === 'once' ? { date: input.date } : {}),
            ...(input.frequency === 'cron' ? { expression: input.cron } : {}),
            timezone: input.timezone ?? timeZone,
          }
        : input.source === 'webhook'
          ? { source: 'webhook', event: 'webhook_received' }
          : input.source === 'slack'
            ? {
                source: 'slack',
                event: 'channel_message',
                channels: input.channels,
                author: input.author || null,
                threadReplies: input.thread_replies ?? false,
              }
            : input.source === 'github'
              ? {
                  source: 'github',
                  event: input.event,
                  repositories: input.repositories,
                  filter: input.branch ? { op: 'equals', value: input.branch } : { op: 'any' },
                }
              : {
                  source: 'gmail',
                  event: 'mail_received',
                  connectionId: input.account,
                  query: input.query || null,
                  track: input.track
                    ? {
                        keyAfter: input.track.key_after,
                        states: input.track.states,
                        reconcileDays:
                          input.track.reconcile_days ?? GMAIL_TRACK_RECONCILE_DAYS_DEFAULT,
                      }
                    : null,
                };
    const parsed = triggerInputSchema.safeParse(candidate);
    if (!parsed.success) {
      const fields = parsed.error.issues.map((issue) => issue.path.join('.') || 'trigger');
      return {
        refusal: promptText('routines/tools.routine-triggers-refusal', {
          index: String(index + 1),
          value: [...new Set(fields)].join(', '),
          cronGapMinutes: String(CRON_MIN_GAP_MINUTES),
          mailQueryMax: String(GMAIL_TRIGGER_QUERY_MAX),
        }),
      };
    }
    triggers.push(parsed.data);
  }
  return { triggers };
}
