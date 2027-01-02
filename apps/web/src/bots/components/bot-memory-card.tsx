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
  unsaved = false,
  ...opens
}: Pick<ComponentProps<typeof KeepsakeCard>, 'render' | 'onClick' | 'aria-busy'> & {
  facts?: readonly { updatedAt: Date }[];
  /** This device keeps changes to it that nobody saved yet, which the cover says instead. */
  unsaved?: boolean;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const lastChange = facts?.reduce<Date | null>(
    (latest, fact) => (latest === null || fact.updatedAt > latest ? fact.updatedAt : latest),
    null,
  );
  const said =
    facts?.length === 0
      ? t('bots.settings.profile.keepsakes.blank')
      : t('bots.settings.profile.keepsakes.memoryCaption', { count: facts?.length });

  return (
    <KeepsakeCard
      tone="tide"
      title={t('bots.settings.profile.keepsakes.memory')}
      caption={unsaved ? t('bots.settings.instructions.unsaved') : facts && said}
      date={lastChange ? formatMediumDate(lastChange, locale) : undefined}
      icon={<MessageCircle />}
      {...opens}
    />
  );
}
