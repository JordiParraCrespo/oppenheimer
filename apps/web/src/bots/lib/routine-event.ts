import { type RoutineEvent, routineNeedsOwner } from '@oppenheimer/frontend-consumer';
import type { TFunction } from 'i18next';

const ROUTINE_REASONS = [
  'expired',
  'automation_rate_limited',
  'workspace_rate_limited',
  'missed',
  'agent_unavailable',
  'bot_provider_missing',
  'owner_lost_access',
  'unattended',
  'slack_access_lost',
] as const;

/** Why, in words: a code the API sent that this build does not know reads as "something went wrong". */
export function routineReasonText(reason: string | null, t: TFunction): string {
  const known = ROUTINE_REASONS.find((candidate) => candidate === reason);
  return t(`bots.chat.routineReason.${known ?? 'unknown'}`);
}

/** A routine's activity in words, for an export; its line in the chat has the reason under it: "Created routine “Morning PR digest”". */
export function routineEventText(event: RoutineEvent, t: TFunction): string {
  const { name } = event;
  switch (event.activity) {
    case 'ran':
      return t('bots.chat.event.routine', { name });
    case 'saved':
      return t('bots.chat.event.routineSaved', { name });
    case 'changed':
      return t('bots.chat.event.routineChanged', { name });
    case 'paused':
      return routineNeedsOwner(event)
        ? t('bots.chat.event.routinePausedBecause', {
            name,
            reason: routineReasonText(event.reason, t),
          })
        : t('bots.chat.event.routinePaused', { name });
    case 'resumed':
      return t('bots.chat.event.routineResumed', { name });
    case 'deleted':
      return t('bots.chat.event.routineDeleted', { name });
    case 'failed':
      return t('bots.chat.event.routineFailed', {
        name,
        reason: routineReasonText(event.reason, t),
      });
  }
}
