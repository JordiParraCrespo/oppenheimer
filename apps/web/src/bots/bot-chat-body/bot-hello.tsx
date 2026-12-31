import { BotAvatar, EmptyState } from '@oppenheimer/design-system-web';
import type { BotEntity } from '@oppenheimer/frontend-consumer';
import { useTranslation } from 'react-i18next';
import { useBotPresence } from '../hooks/use-bot-presence';

/**
 * A bot's empty chat where no face stands over it, beside a session: its
 * character doing what it does, its name and one line on what it is there for, centred and quiet, leaving the
 * room to the box under it. It asks for no job: a big prompt over four
 * tiles read as loud.
 */
export function BotHello({ bot }: { bot: BotEntity }) {
  const { t } = useTranslation();
  const { mood } = useBotPresence(bot);
  return (
    <EmptyState>
      <EmptyState.Media>
        <BotAvatar option={{ initials: bot.initials }} size={72} face={bot.face} mood={mood} />
      </EmptyState.Media>
      <EmptyState.Header>
        <EmptyState.Title>{bot.name}</EmptyState.Title>
        <EmptyState.Description>{t('bots.chat.hello', { name: bot.name })}</EmptyState.Description>
      </EmptyState.Header>
    </EmptyState>
  );
}
