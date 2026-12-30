import { KeepsakeCard } from '@oppenheimer/design-system-web';
import { MessageCircle } from '@oppenheimer/design-system-web/icons';
import { formatMediumDate, useLocale } from '@oppenheimer/frontend-web';
import type { ComponentProps, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * The cover of what a bot remembers: how many facts, and when the last one
 * changed. Without `facts` (not read, or not readable) it says `caption`.
 */
export function BotMemoryCard({
  facts,
  caption,
  ...opens
}: Pick<ComponentProps<typeof KeepsakeCard>, 'render'> & {
  facts?: readonly { updatedAt: Date }[];
  caption?: ReactNode;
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
      caption={facts ? count : caption}
      date={lastChange ? formatMediumDate(lastChange, locale) : undefined}
      icon={<MessageCircle />}
      {...opens}
    />
  );
}
