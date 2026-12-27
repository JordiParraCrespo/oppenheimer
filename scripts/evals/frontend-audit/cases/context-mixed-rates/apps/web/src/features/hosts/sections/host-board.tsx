import { useHosts } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import type { TableDensity } from '@oppenheimer/shared/schemas/profile';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { HostCard } from '../components/host-card';
import { HostViewContext } from '../hooks/use-host-view';

/**
 * Every host as a card. The card under the pointer is highlighted and its
 * neighbours dim, so the board needs to know which one that is.
 */
export function HostBoard({ density }: { density: TableDensity }) {
  const { t } = useTranslation();
  const { data: hosts, error } = useHosts();
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  return (
    <HostViewContext value={{ density, hoveredId, setHoveredId }}>
      <ErrorAlert error={error} fallback={t('sessions.new.host.failed')} />
      <div className="grid grid-cols-3 gap-3">
        {(hosts ?? []).map((host) => (
          <HostCard key={host.id} host={host} />
        ))}
      </div>
    </HostViewContext>
  );
}
