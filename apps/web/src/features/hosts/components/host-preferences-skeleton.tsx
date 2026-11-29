import { SettingsGroup, SettingsListRow, Skeleton } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';
import { PREFERENCE_ROWS } from '../lib/host-preferences';

/**
 * A host's Settings while its runner answers: the rows are known, so their
 * names and what each does are written, and only the selects are bars.
 */
export function HostPreferencesSkeleton() {
  const { t } = useTranslation();
  return (
    <section aria-busy className="flex flex-col gap-2.5">
      <SettingsGroup>
        {PREFERENCE_ROWS.map((row) => (
          <SettingsListRow
            key={row}
            align="center"
            aria-hidden
            meta={t(`hosts.preferences.${row}.meta`)}
            actions={<Skeleton shape="pill" className="h-7 w-24" />}
          >
            {t(`hosts.preferences.${row}.title`)}
          </SettingsListRow>
        ))}
      </SettingsGroup>
    </section>
  );
}
