import { SettingsGroup, SettingsListRow, Skeleton } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';

/**
 * The Titles & briefs tab before the workspace's choice answers: its one row
 * is known, so its name and what it does are written, and only the select is
 * a bar.
 */
export function UtilityModelSkeleton() {
  const { t } = useTranslation();
  return (
    <section aria-busy className="flex flex-col gap-2.5">
      <p className="mb-1 px-1 text-13 text-fg-subtle">
        {t('settings.modelProviders.utility.description')}
      </p>
      <SettingsGroup>
        <SettingsListRow
          align="center"
          aria-hidden
          meta={t('settings.modelProviders.utility.meta')}
          actions={<Skeleton shape="pill" className="h-7 w-24" />}
        >
          {t('settings.modelProviders.utility.title')}
        </SettingsListRow>
      </SettingsGroup>
    </section>
  );
}
