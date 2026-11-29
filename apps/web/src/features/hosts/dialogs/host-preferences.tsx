import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@oppenheimer/design-system-web';
import type { HostEntity } from '@oppenheimer/frontend-consumer';
import { QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { HostPreferencesSkeleton } from '../components/host-preferences-skeleton';
import { HostPreferences } from '../sections/host-preferences';

/**
 * "Settings for optimus": the host's preferences, asked of its runner when the
 * dialog opens. A host offline, or on a runner too old to say, is the read's
 * failure, with its reason and Try again.
 */
export function HostPreferencesDialog({
  host,
  onClose,
}: {
  host: HostEntity;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="form" closeLabel={t('common.close')}>
        <DialogHeader>
          <DialogTitle>{t('hosts.preferences.title', { name: host.name })}</DialogTitle>
          <DialogDescription>{t('hosts.preferences.description')}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <div className="pb-7">
            <QueryState>
              <QueryState.Pending>
                <HostPreferencesSkeleton />
              </QueryState.Pending>
              <QueryState.Error fallback={t('hosts.preferences.loadFailed')} />
              <QueryState.Data>
                <HostPreferences hostId={host.id} />
              </QueryState.Data>
            </QueryState>
          </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
