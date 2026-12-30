import { Skeleton } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';

/**
 * A stopped session on its way back, in its terminal's place: the ghost of a
 * few lines, from where the first will be printed. It is all that shows from
 * Restart until the terminal is attached; a screen reader hears that it
 * restarts. The chat has a ghost of its own (`SessionChatLoading`).
 */
export function SessionReturning() {
  const { t } = useTranslation();
  return (
    <div aria-busy role="status" className="flex flex-1 flex-col p-4">
      <span className="sr-only">{t('sessions.closed.restarting')}</span>
      <div aria-hidden className="flex flex-col gap-2.5">
        <Skeleton shape="sm" className="h-3 w-48" />
        <Skeleton shape="sm" className="h-3 w-80 max-w-full opacity-80" />
        <Skeleton shape="sm" className="h-3 w-64 opacity-60" />
        <Skeleton shape="sm" className="h-3 w-72 max-w-full opacity-40" />
        <Skeleton shape="sm" className="h-3 w-40 opacity-20" />
      </div>
    </div>
  );
}
