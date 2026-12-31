import { randomUUID } from 'node:crypto';
import { ArgumentInvalidException } from '@oppenheimer/backend-ddd/domain';
import type { TriggerInputDto } from '@oppenheimer/shared';
import {
  externalEventDefinition,
  nextScheduleOccurrence,
  type ScheduleRule,
  slackSubjectRef,
} from '@oppenheimer/shared/automations';
import type { AutomationTriggerProps } from '../automation.types';

/**
 * Triggers from the editor's words to what is stored, and a schedule trigger's
 * next slot. Pure: the catalog and the schedule arithmetic are shared with the
 * console, so the API and the editor's "Next run" agree by construction.
 */

/**
 * The stored trigger for one editor card. `position` is the card's order. A
 * Slack card is stored against `slackAccountId`, the routine's bot's app, which
 * the save resolved; without one it cannot be stored.
 */
export function triggerFromInput(
  input: TriggerInputDto,
  position: number,
  slackAccountId: string | null = null,
): AutomationTriggerProps {
  if (input.source === 'schedule') {
    const { source: _source, timezone, ...config } = input;
    return {
      id: randomUUID(),
      position,
      source: 'schedule',
      eventType: 'schedule',
      config,
      timezone,
      nextFireAt: null,
    };
  }
  if (input.source === 'webhook') {
    return {
      id: randomUUID(),
      position,
      source: 'webhook',
      eventType: 'webhook_received',
      config: {},
      timezone: null,
      nextFireAt: null,
    };
  }
  if (input.source === 'gmail') {
    return {
      id: randomUUID(),
      position,
      source: 'gmail',
      eventType: input.event,
      config: {
        // An id may be typed in capitals; the mail read names it as Postgres prints it.
        connectionId: input.connectionId.toLowerCase(),
        filter: input.query ? { op: 'equals', value: input.query } : { op: 'any' },
        track: input.track,
      },
      timezone: null,
      nextFireAt: null,
    };
  }
  if (input.source === 'slack') {
    if (!slackAccountId) {
      throw new ArgumentInvalidException(
        'A Slack message starts a bot routine, through its Slack app',
      );
    }
    return {
      id: randomUUID(),
      position,
      source: 'slack',
      eventType: input.event,
      config: {
        accountId: slackAccountId,
        channels: [...input.channels],
        filter: input.author ? { op: 'equals', value: input.author } : { op: 'any' },
        threadReplies: input.threadReplies,
      },
      timezone: null,
      nextFireAt: null,
    };
  }
  const definition = externalEventDefinition(input.source, input.event);
  return {
    id: randomUUID(),
    position,
    source: input.source,
    eventType: input.event,
    config: {
      repositories: input.repositories.map(String),
      // An event with nothing to narrow on matches everything, whatever was sent.
      filter: definition?.filterField ? input.filter : { op: 'any' },
    },
    timezone: null,
    nextFireAt: null,
  };
}

/** The rule a schedule trigger fires by, zone included. */
export function scheduleRuleOf(
  trigger: Extract<AutomationTriggerProps, { source: 'schedule' }>,
): ScheduleRule {
  return { ...trigger.config, timezone: trigger.timezone };
}

/** The first slot strictly after `after`, or null when the trigger never fires again. */
export function nextFireOf(trigger: AutomationTriggerProps, after: Date): Date | null {
  if (trigger.source !== 'schedule') return null;
  return nextScheduleOccurrence(scheduleRuleOf(trigger), after);
}

/**
 * A trigger that can never fire: a `once` already past, or a rule with nothing
 * to fire on. Refused at save rather than stored as a trigger that silently
 * does nothing.
 */
export function neverFires(trigger: AutomationTriggerProps, now: Date): boolean {
  return trigger.source === 'schedule' && nextFireOf(trigger, now) === null;
}

/** Every channel a routine's Slack triggers watch, once each. */
export function slackChannelsOf(triggers: readonly AutomationTriggerProps[]): string[] {
  return [
    ...new Set(
      triggers.flatMap((trigger) => (trigger.source === 'slack' ? trigger.config.channels : [])),
    ),
  ];
}

/** The Slack app a trigger is stored against; undefined for a trigger that is not Slack's. */
export function slackAccountOf(trigger: AutomationTriggerProps): string | undefined {
  return trigger.source === 'slack' ? trigger.config.accountId : undefined;
}

/**
 * The triggers with every Slack one moved to `accountId`, the bot's app as it
 * is now; the others, and the ids, as they were.
 */
export function rebindSlackTriggers(
  triggers: readonly AutomationTriggerProps[],
  accountId: string,
): AutomationTriggerProps[] {
  return triggers.map((trigger) =>
    trigger.source === 'slack' ? { ...trigger, config: { ...trigger.config, accountId } } : trigger,
  );
}

/**
 * Whether a routine's triggers, as they are now, still watch one Slack
 * subject (`<account id>:<channel id>`): an event that fired a run before the
 * triggers changed may name one they no longer watch.
 */
export function watchesSlackSubject(
  triggers: readonly AutomationTriggerProps[],
  subjectRef: string,
): boolean {
  return triggers.some(
    (trigger) =>
      trigger.source === 'slack' &&
      trigger.config.channels.some(
        (channel) => slackSubjectRef(trigger.config.accountId, channel) === subjectRef,
      ),
  );
}
