import { KeepsakeCard, KeepsakeCardGrid } from '@oppenheimer/design-system-web';
import { Heart, MessageCircle } from '@oppenheimer/design-system-web/icons';
import {
  useSuspenseBotDocuments,
  useSuspenseBotMemory,
} from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, formatMediumDate, useLocale } from '@oppenheimer/frontend-web';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

/**
 * Profile's two covers: the bot's soul, opening `SOUL.md` in Instructions,
 * and its memory, opening Memory. Each says when it last changed; a memory
 * with no fact yet says so in place of a count, and has no date.
 */
export function BotKeepsakes({ botId }: { botId: string }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const { data: documents, error: documentsError } = useSuspenseBotDocuments(botId);
  const { data: facts, error: memoryError } = useSuspenseBotMemory(botId);
  const soul = documents.find((row) => row.name === 'soul');
  const lastFact = facts.reduce<Date | null>(
    (latest, fact) => (latest === null || fact.updatedAt > latest ? fact.updatedAt : latest),
    null,
  );

  return (
    <div className="flex flex-col gap-3">
      <ErrorAlert
        error={documentsError ?? memoryError}
        fallback={t('bots.settings.profile.keepsakes.loadFailed')}
      />
      <KeepsakeCardGrid>
        <KeepsakeCard
          tone="clay"
          title={t('bots.settings.profile.keepsakes.soul')}
          caption={
            soul && !soul.isBlank
              ? t('bots.settings.profile.keepsakes.soulCaption')
              : t('bots.settings.profile.keepsakes.blank')
          }
          date={soul ? formatMediumDate(soul.updatedAt, locale) : undefined}
          icon={<Heart />}
          render={
            <Link
              to="/bots/$botId/settings/instructions"
              params={{ botId }}
              search={{ file: 'soul' }}
            />
          }
        />
        <KeepsakeCard
          tone="tide"
          title={t('bots.settings.profile.keepsakes.memory')}
          caption={
            facts.length === 0
              ? t('bots.settings.profile.keepsakes.blank')
              : t('bots.settings.profile.keepsakes.memoryCaption', { count: facts.length })
          }
          date={lastFact ? formatMediumDate(lastFact, locale) : undefined}
          icon={<MessageCircle />}
          render={<Link to="/bots/$botId/settings/memory" params={{ botId }} />}
        />
      </KeepsakeCardGrid>
    </div>
  );
}
