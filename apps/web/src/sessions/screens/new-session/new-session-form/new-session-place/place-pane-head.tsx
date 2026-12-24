import {
  AgentMark,
  ChipSelectBack,
  ChipSelectHeading,
  ChipSelectTab,
  ChipSelectTabs,
  dotVariants,
} from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';
import type { PlacePane, PlaceTab } from './lib/place-pane';
import { StartFromHead } from './start-from-head';

/**
 * What stands over the place chip's list: at the root the two tabs, each with
 * its count once the hosts have answered; in a pane the way back, naming the
 * pane, and its heading.
 */
export function PlacePaneHead({
  pane,
  tab,
  counts,
  onPickTab,
  onBack,
}: {
  pane: PlacePane;
  tab: PlaceTab;
  /** What each tab holds under the search; null while the hosts load. */
  counts: Record<PlaceTab, number> | null;
  onPickTab: (tab: PlaceTab) => void;
  onBack: () => void;
}) {
  const { t } = useTranslation();

  switch (pane.kind) {
    case 'host':
      return (
        <>
          <ChipSelectBack onClick={onBack}>
            <span className="flex items-center gap-2">
              <span className={dotVariants({ state: pane.host.online ? 'running' : 'idle' })} />
              {pane.host.label}
              {pane.host.description ? (
                <span className="truncate text-fg-muted">{pane.host.description}</span>
              ) : null}
            </span>
          </ChipSelectBack>
          <ChipSelectHeading>{t('sessions.new.where.startIn')}</ChipSelectHeading>
        </>
      );
    case 'start-from':
      return <StartFromHead agent={pane.cloud.agent} onBack={onBack} />;
    case 'environments':
      return (
        <ChipSelectBack onClick={onBack}>
          <span className="flex items-center gap-2">
            <AgentMark agent={pane.cloud.agent} />
            {pane.host.label}
          </span>
        </ChipSelectBack>
      );
    case 'root':
      return (
        <ChipSelectTabs aria-label={t('sessions.new.where.label')}>
          <ChipSelectTab
            selected={tab === 'hosts'}
            count={counts?.hosts}
            onClick={() => onPickTab('hosts')}
          >
            {t('sessions.new.where.hosts')}
          </ChipSelectTab>
          <ChipSelectTab
            selected={tab === 'cloud'}
            count={counts?.cloud}
            onClick={() => onPickTab('cloud')}
          >
            {t('sessions.new.where.clouds')}
          </ChipSelectTab>
        </ChipSelectTabs>
      );
  }
}
