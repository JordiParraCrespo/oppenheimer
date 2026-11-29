import {
  type ExternalEventDefinition,
  matchesTriggerFilter,
  slackTriggerTakes,
} from '@oppenheimer/shared/automations';
import type { AutomationTriggerProps } from './automation.types';

/**
 * The attribute an event carries when it is meant for one trigger alone: a
 * tracked mail watch's catch-up or state change, worked out for that trigger's
 * own items, is nobody else's news.
 */
export const ADDRESSED_TRIGGER_ATTRIBUTE = 'forTrigger';

/**
 * Whether a trigger takes an event on the question of address: an event
 * addressed to a trigger fires only that one, and a tracked mail watch fires
 * only on events addressed to it, never on a plain new-mail event (which
 * would wake it on a mail that repeats a state it already told).
 */
export function takesAddressedEvent(
  trigger: AutomationTriggerProps,
  attributes: Readonly<Record<string, unknown>>,
): boolean {
  const addressed = attributes[ADDRESSED_TRIGGER_ATTRIBUTE];
  if (typeof addressed === 'string') return addressed === trigger.id;
  return !(trigger.source === 'gmail' && trigger.config.track !== null);
}

/**
 * Whether an event fires a trigger watching its subject: addressed to it, or
 * to nobody, through its filter, and for a Slack trigger, a thread reply only
 * when it asks for replies.
 */
export function triggerTakesEvent(
  definition: Pick<ExternalEventDefinition, 'filterField' | 'anyRequires'>,
  trigger: AutomationTriggerProps,
  attributes: Readonly<Record<string, unknown>>,
): boolean {
  if (trigger.source === 'schedule' || trigger.source === 'webhook') return false;
  return (
    takesAddressedEvent(trigger, attributes) &&
    matchesTriggerFilter(definition, trigger.config.filter, attributes) &&
    (trigger.source !== 'slack' || slackTriggerTakes(trigger.config, attributes))
  );
}
