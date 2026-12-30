import { KeepsakeCard } from '@oppenheimer/design-system-web';
import { MessageCircle } from '@oppenheimer/design-system-web/icons';
import { formatMediumDate, useLocale } from '@oppenheimer/frontend-web';
import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * The cover of what a bot remembers: how many facts, and when the last one
 * changed. Without `facts` (not read, or not readable) it says neither.
 */
export function BotMemoryCard({
  facts,
  ...opens
}: Pick<ComponentProps<typeof KeepsakeCard>, 'render' | 'aria-busy'> & {
  facts?: readonly { updatedAt: Date }[];
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const lastChange = facts?.reduce<Date | null>(
    (latest, fact) => (latest === null || fact.updatedAt > latest ? fact.updatedAt : latest),
    null,
  );
  const count =
    facts?.length === 0
      ? t('bots.settings.profile.keepsakes.blank')
      : t('bots.settings.profile.keepsakes.memoryCaption', { count: facts?.length });

  return (
    <KeepsakeCard
      tone="tide"
      title={t('bots.settings.profile.keepsakes.memory')}
      caption={facts ? count : undefined}
      date={lastChange ? formatMediumDate(lastChange, locale) : undefined}
      icon={<MessageCircle />}
      {...opens}
    />
  );
}
