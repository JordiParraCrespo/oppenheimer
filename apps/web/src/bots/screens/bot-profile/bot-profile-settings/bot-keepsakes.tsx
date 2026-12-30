import { KeepsakeCardGrid } from '@oppenheimer/design-system-web';
import { useSuspenseBotDocumentsAndMemory } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { BotMemoryCard } from '../../../components/bot-memory-card';
import { BotSoulCard } from '../../../components/bot-soul-card';

/** Profile's two covers: the bot's soul, opening `SOUL.md` in Instructions, and its memory. */
export function BotKeepsakes({ botId }: { botId: string }) {
  const { t } = useTranslation();
  const { documents, facts, error } = useSuspenseBotDocumentsAndMemory(botId);
  const soul = documents.find((row) => row.name === 'soul');

  return (
    <div className="flex flex-col gap-3">
      <ErrorAlert error={error} fallback={t('bots.settings.profile.keepsakes.loadFailed')} />
      <KeepsakeCardGrid>
        <BotSoulCard
          soul={soul}
          render={
            <Link
              to="/bots/$botId/settings/instructions"
              params={{ botId }}
              search={{ file: 'soul' }}
            />
          }
        />
        <BotMemoryCard
          facts={facts}
          render={<Link to="/bots/$botId/settings/memory" params={{ botId }} />}
        />
      </KeepsakeCardGrid>
    </div>
  );
}
