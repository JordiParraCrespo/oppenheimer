import { Button, SettingsGroup, SettingsListRowSkeleton } from '@oppenheimer/design-system-web';
import { LoadingStatus } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';

/** The Computer page before its host answers: Refresh, the jobs card and the home's own files. */
export function BotComputerSkeleton() {
  const { t } = useTranslation();
  return (
    <div aria-busy className="flex flex-col gap-8">
      <LoadingStatus />
      <div className="flex justify-end">
        <Button variant="secondary" size="sm" disabled>
          {t('bots.settings.computer.refresh')}
        </Button>
      </div>
      <section className="flex flex-col gap-2.5">
        <h2 className="eyebrow m-0 px-1">{t('bots.settings.computer.jobs')}</h2>
        <SettingsGroup>
          <SettingsListRowSkeleton index={0} opens />
          <SettingsListRowSkeleton index={1} opens />
        </SettingsGroup>
      </section>
      <section className="flex flex-col gap-2.5">
        <h2 className="eyebrow m-0 px-1">{t('bots.settings.computer.files')}</h2>
        <SettingsGroup>
          <SettingsListRowSkeleton index={0} opens />
          <SettingsListRowSkeleton index={1} opens />
          <SettingsListRowSkeleton index={2} opens />
        </SettingsGroup>
      </section>
    </div>
  );
}
