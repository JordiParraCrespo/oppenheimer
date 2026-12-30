import { type SessionAgent, sessionAgentLabel } from '@oppenheimer/frontend-consumer';
import type { TFunction } from 'i18next';

/**
 * What the empty field says: the message the agent suggests, else who reads
 * what is written, by name where the reader is told it.
 */
export function composerPlaceholder(
  t: TFunction,
  { suggestion, agent }: { suggestion: string | null; agent: SessionAgent | null },
): string {
  if (suggestion) return t('sessions.chat.composer.suggestion', { suggestion });
  if (agent) return t('sessions.chat.composer.placeholder', { agent: sessionAgentLabel(agent) });
  return t('sessions.chat.composer.placeholderAnyAgent');
}
