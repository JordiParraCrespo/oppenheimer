import { Skeleton } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';

/**
 * The chat while its history arrives: a faint ghost of the turns to come, from
 * where the first of them will stand, fading as it goes down. It is the one
 * thing drawn from the moment a session is opened or asked back until its
 * conversation is there, so it has no words of its own to see: a screen reader
 * hears them once.
 */
export function SessionChatLoading() {
  const { t } = useTranslation();
  return (
    <div aria-busy role="status" className="flex flex-1 flex-col gap-6">
      <span className="sr-only">{t('sessions.chat.loading.title')}</span>
      <div aria-hidden className="flex flex-col gap-6">
        <div className="flex justify-end opacity-80">
          <Skeleton shape="md" className="h-11 w-60" />
        </div>
        <div className="flex flex-col gap-2.5 opacity-60">
          <Skeleton shape="sm" className="h-3 w-11/12" />
          <Skeleton shape="sm" className="h-3 w-full" />
          <Skeleton shape="sm" className="h-3 w-3/5" />
        </div>
        <div className="flex justify-end opacity-40">
          <Skeleton shape="md" className="h-11 w-44" />
        </div>
        <div className="flex flex-col gap-2.5 opacity-20">
          <Skeleton shape="sm" className="h-3 w-4/5" />
          <Skeleton shape="sm" className="h-3 w-2/3" />
        </div>
      </div>
    </div>
  );
}
