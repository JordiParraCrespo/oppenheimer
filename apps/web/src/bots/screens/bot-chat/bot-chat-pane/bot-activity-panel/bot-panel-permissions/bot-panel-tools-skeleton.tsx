import { ActivityPanelSection, Skeleton } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';

/** The groups' names, at the widths they run to. */
const GROUPS = ['w-32', 'w-10', 'w-14', 'w-9', 'w-20', 'w-18'];

/** The groups of tools before they answer: a name over its three choices, each at its height. */
export function BotPanelToolsSkeleton() {
  const { t } = useTranslation();
  return (
    <ActivityPanelSection aria-busy label={t('bots.settings.permissions.tools')}>
      {GROUPS.map((width) => (
        <div key={width} aria-hidden className="flex flex-col px-1 py-2">
          <div className="flex h-6 items-center gap-2.5">
            <Skeleton shape="sm" className="size-4.5" />
            <Skeleton shape="sm" className={`h-3.5 ${width}`} />
          </div>
          <Skeleton shape="pill" className="mt-1.5 h-(--control-h-md)" />
        </div>
      ))}
    </ActivityPanelSection>
  );
}
