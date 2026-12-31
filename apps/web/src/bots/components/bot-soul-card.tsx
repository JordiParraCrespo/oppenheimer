import { KeepsakeCard } from '@oppenheimer/design-system-web';
import { Heart } from '@oppenheimer/design-system-web/icons';
import type { BotDocumentEntity } from '@oppenheimer/frontend-consumer';
import { formatMediumDate, useLocale } from '@oppenheimer/frontend-web';
import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';

/** The cover of a bot's soul: who it is, or that nobody has said yet, and when it last changed. */
export function BotSoulCard({
  soul,
  unsaved = false,
  ...opens
}: Pick<ComponentProps<typeof KeepsakeCard>, 'render' | 'onClick'> & {
  soul?: BotDocumentEntity;
  /** It holds changes nobody saved yet, which the caption says in its place. */
  unsaved?: boolean;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const said =
    soul && !soul.isBlank
      ? t('bots.settings.profile.keepsakes.soulCaption')
      : t('bots.settings.profile.keepsakes.blank');

  return (
    <KeepsakeCard
      tone="clay"
      title={t('bots.settings.profile.keepsakes.soul')}
      caption={unsaved ? t('bots.settings.instructions.unsaved') : said}
      date={soul ? formatMediumDate(soul.updatedAt, locale) : undefined}
      icon={<Heart />}
      {...opens}
    />
  );
}
