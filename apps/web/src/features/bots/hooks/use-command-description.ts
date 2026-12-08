import { useBotSlashCommands } from '@oppenheimer/frontend-consumer/react';
import { useTranslation } from 'react-i18next';
import { commandDescription } from '@/features/bots/lib/slash-menu';

/**
 * What each `/command` in the chat does, for the tooltip on a sent message's
 * mark: the one list the `/` menu reads (`commandDescription`). The bot's
 * skills are read with the chat; until they are, only the built-in commands
 * describe themselves. They are read only while the chat holds a message
 * that starts with a `/command` (`anyCommand`).
 */
export function useCommandDescription(
  botId: string,
  anyCommand: boolean,
): (command: string) => string | undefined {
  const { t } = useTranslation();
  const { data: skills } = useBotSlashCommands(botId, anyCommand);
  return (command) => commandDescription(command, skills, (key) => t(key));
}
