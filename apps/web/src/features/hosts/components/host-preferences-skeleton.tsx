import { SettingsGroup, SettingsRow, Skeleton } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';
import { PREFERENCE_GROUPS } from '../lib/host-preferences';

/**
 * A host's Settings while its runner answers: the groups and their rows are
 * known, so their names are written, and only the controls are bars.
 */
export function HostPreferencesSkeleton() {
  const { t } = useTranslation();
  return (
    <section aria-busy className="flex flex-col gap-4">
      {PREFERENCE_GROUPS.map((group) => (
        <div key={group.id} className="flex flex-col gap-1.5">
          <h3 className="m-0 px-1 text-13 font-medium text-fg-muted">
            {t(`hosts.preferences.groups.${group.id}`)}
          </h3>
          <SettingsGroup aria-hidden>
            {group.rows.map((row) => (
              <SettingsRow key={row} label={t(`hosts.preferences.${row}`)}>
                <Skeleton shape="pill" className="h-7 w-20" />
              </SettingsRow>
            ))}
          </SettingsGroup>
        </div>
      ))}
    </section>
  );
}
