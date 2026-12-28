import { SettingsTitle } from '@oppenheimer/design-system-web';
import { QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { HostInventory } from '../host-inventory/host-inventory';
import { HostInventorySkeleton } from '../host-inventory/host-inventory-skeleton';

/** Settings → Hosts as an inventory: one row per machine, its name and what it runs. */
export function HostInventoryScreen() {
  const { t } = useTranslation();
  return (
    <>
      <SettingsTitle title={t('settings.hosts.title')} />
      <QueryState>
        <QueryState.Pending>
          <HostInventorySkeleton />
        </QueryState.Pending>
        <QueryState.Error fallback={t('settings.hosts.failed')} />
        <QueryState.Data>
          <HostInventory />
        </QueryState.Data>
      </QueryState>
    </>
  );
}
