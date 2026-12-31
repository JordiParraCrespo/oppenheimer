import {
  ActivityPanel,
  ActivityPanelBody,
  SegmentedControl,
  SegmentedControlItem,
} from '@oppenheimer/design-system-web';
import { Database, List, ShieldCheck, SquareSlash } from '@oppenheimer/design-system-web/icons';
import type { BotEntity } from '@oppenheimer/frontend-consumer';
import { QueryState } from '@oppenheimer/frontend-web';
import { type ComponentProps, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BotPanelActivity } from './bot-panel-activity';
import { BotPanelHead } from './bot-panel-head';
import { BotPanelMemory } from './bot-panel-memory';
import { BotPanelPermissions } from './bot-panel-permissions';
import { BotPanelSkeleton } from './bot-panel-skeleton';
import { BotPanelSkills } from './bot-panel-skills';
import { PANEL_TABS, type PanelTab } from './lib/panel-tabs';

const TAB_ICONS = {
  activity: List,
  permissions: ShieldCheck,
  memory: Database,
  skills: SquareSlash,
} as const satisfies Record<PanelTab, unknown>;

/**
 * The bot beside its chat: its face, name and state, then a tab for what it
 * is doing, what it may do on its own, what it remembers and its skills; only
 * what the tab lists scrolls. The
 * last three are read when first opened and are a look: each ends in the way
 * to its settings page, where it is changed.
 */
export function BotActivityPanel({
  bot,
  onOpenFeed,
  onOpenSession,
  ...head
}: Omit<ComponentProps<typeof BotPanelHead>, 'bot'> & {
  bot: BotEntity;
  onOpenFeed: () => void;
  onOpenSession: (sessionId: string) => void;
}) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<PanelTab>('activity');

  return (
    <ActivityPanel aria-label={t('bots.chat.panel.label')} className="w-full">
      <BotPanelHead bot={bot} {...head} />
      <SegmentedControl
        size="lg"
        className="w-full shrink-0 bg-active-surface"
        aria-label={t('bots.chat.panel.tabs.label')}
        value={tab}
        onValueChange={(next) => setTab(next as PanelTab)}
      >
        {PANEL_TABS.map((id) => {
          const Icon = TAB_ICONS[id];
          return (
            <SegmentedControlItem
              key={id}
              value={id}
              className="flex-1 justify-center"
              aria-label={t(`bots.chat.panel.tabs.${id}`)}
              title={t(`bots.chat.panel.tabs.${id}`)}
            >
              <Icon aria-hidden className="size-4.5" />
            </SegmentedControlItem>
          );
        })}
      </SegmentedControl>
      <ActivityPanelBody key={tab}>
        {tab === 'activity' ? (
          <BotPanelActivity botId={bot.id} onOpenFeed={onOpenFeed} onOpenSession={onOpenSession} />
        ) : (
          <QueryState>
            <QueryState.Pending>
              <BotPanelSkeleton />
            </QueryState.Pending>
            <QueryState.Error fallback={t(`bots.settings.${tab}.loadFailed`)} />
            <QueryState.Data>
              {tab === 'permissions' ? <BotPanelPermissions botId={bot.id} /> : null}
              {tab === 'memory' ? <BotPanelMemory botId={bot.id} /> : null}
              {tab === 'skills' ? <BotPanelSkills botId={bot.id} /> : null}
            </QueryState.Data>
          </QueryState>
        )}
      </ActivityPanelBody>
    </ActivityPanel>
  );
}
