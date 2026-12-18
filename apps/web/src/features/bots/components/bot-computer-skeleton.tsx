import { SettingsGroup, SettingsListRowSkeleton } from '@oppenheimer/design-system-web';
import { LoadingStatus } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';

/** The Computer page before its host answers: the jobs card and the home's own files. */
export function BotComputerSkeleton() {
  const { t } = useTranslation();
  return (
    <div aria-busy className="flex flex-col gap-8">
      <LoadingStatus />
      <section className="flex flex-col gap-2.5">
        <h2 className="eyebrow m-0 px-1">{t('bots.settings.computer.jobs')}</h2>
        <SettingsGroup>
          <SettingsListRowSkeleton index={0} />
          <SettingsListRowSkeleton index={1} />
        </SettingsGroup>
      </section>
      <section className="flex flex-col gap-2.5">
        <h2 className="eyebrow m-0 px-1">{t('bots.settings.computer.files')}</h2>
        <SettingsGroup>
          <SettingsListRowSkeleton index={0} />
          <SettingsListRowSkeleton index={1} />
          <SettingsListRowSkeleton index={2} />
        </SettingsGroup>
      </section>
    </div>
  );
}
