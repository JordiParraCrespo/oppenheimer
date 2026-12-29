import {
  ActivityPanelMore,
  ActivityPanelRow,
  ActivityPanelSection,
  ActivityPanelText,
} from '@oppenheimer/design-system-web';
import { Database } from '@oppenheimer/design-system-web/icons';
import { useSuspenseBotMemory } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

/** The newest facts drawn; the rest are on the memory page. */
const SHOWN = 6;

/** What the bot remembers, newest first. */
export function BotPanelMemory({ botId }: { botId: string }) {
  const { t } = useTranslation();
  const { data: facts, error } = useSuspenseBotMemory(botId);
  const newest = [...facts]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, SHOWN);

  return (
    <ActivityPanelSection label={t('bots.chat.panel.facts', { count: facts.length })}>
      <ErrorAlert error={error} fallback={t('bots.settings.memory.loadFailed')} />
      {newest.length === 0 ? (
        <ActivityPanelText>{t('bots.chat.panel.noFacts')}</ActivityPanelText>
      ) : (
        newest.map((fact) => (
          <ActivityPanelRow
            key={fact.id}
            icon={<Database />}
            note={t(
              fact.source === 'user' ? 'bots.chat.panel.addedByYou' : 'bots.chat.panel.learned',
            )}
          >
            <span title={fact.content}>{fact.content}</span>
          </ActivityPanelRow>
        ))
      )}
      <ActivityPanelMore render={<Link to="/bots/$botId/settings/memory" params={{ botId }} />}>
        {t('bots.chat.panel.openMemory')}
      </ActivityPanelMore>
    </ActivityPanelSection>
  );
}
