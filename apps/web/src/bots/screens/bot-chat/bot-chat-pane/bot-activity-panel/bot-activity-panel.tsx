import {
  ActivityPanel,
  ActivityPanelBody,
  ActivityPanelSection,
  SegmentedControl,
  SegmentedControlItem,
} from '@oppenheimer/design-system-web';
import { FileText, List, ShieldCheck } from '@oppenheimer/design-system-web/icons';
import type { BotEntity } from '@oppenheimer/frontend-consumer';
import { QueryState } from '@oppenheimer/frontend-web';
import type { BotDocumentName } from '@oppenheimer/shared/schemas/bot';
import { type ComponentProps, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BotPanelActivity } from './bot-panel-activity';
import { BotPanelFiles } from './bot-panel-files';
import { BotPanelFilesSkeleton } from './bot-panel-files-skeleton';
import { BotPanelHead } from './bot-panel-head';
import { BotPanelMemory } from './bot-panel-memory';
import { BotPanelMemoryRow } from './bot-panel-memory-row';
import { BotPanelPermissions } from './bot-panel-permissions';
import { BotPanelSkeleton } from './bot-panel-skeleton';
import { BotPanelSkills } from './bot-panel-skills';
import { PANEL_TABS, type PanelTab } from './lib/panel-tabs';

const TAB_ICONS = {
  activity: List,
  permissions: ShieldCheck,
  files: FileText,
} as const satisfies Record<PanelTab, unknown>;

/**
 * The bot beside its chat: its face, name and state, then a tab for what it
 * is doing, what it may do on its own, and its files: who it is, its rules,
 * what it remembers and its skills. Only what the tab lists scrolls. The last
 * two tabs are read when first opened. A file opens beside the chat; what is
 * not edited there yet leads to its settings page.
 */
export function BotActivityPanel({
  bot,
  onOpenFeed,
  onOpenSession,
  onOpenFile,
  ...head
}: Omit<ComponentProps<typeof BotPanelHead>, 'bot'> & {
  bot: BotEntity;
  onOpenFeed: () => void;
  onOpenSession: (sessionId: string) => void;
  onOpenFile: (file: BotDocumentName) => void;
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
        ) : null}
        {tab === 'permissions' ? (
          <QueryState>
            <QueryState.Pending>
              <BotPanelSkeleton />
            </QueryState.Pending>
            <QueryState.Error fallback={t('bots.settings.permissions.loadFailed')} />
            <QueryState.Data>
              <BotPanelPermissions botId={bot.id} />
            </QueryState.Data>
          </QueryState>
        ) : null}
        {tab === 'files' ? (
          <>
            <ActivityPanelSection label={t('bots.chat.file.title')}>
              <QueryState>
                <QueryState.Pending>
                  <BotPanelFilesSkeleton />
                </QueryState.Pending>
                <QueryState.Error fallback={t('bots.chat.file.loadFailed')} />
                <QueryState.Data>
                  <BotPanelFiles botId={bot.id} onOpenFile={onOpenFile} />
                </QueryState.Data>
              </QueryState>
              <QueryState>
                <QueryState.Pending>
                  <BotPanelMemoryRow botId={bot.id} />
                </QueryState.Pending>
                <QueryState.Error>
                  {() => (
                    <BotPanelMemoryRow botId={bot.id} note={t('bots.settings.memory.loadFailed')} />
                  )}
                </QueryState.Error>
                <QueryState.Data>
                  <BotPanelMemory botId={bot.id} />
                </QueryState.Data>
              </QueryState>
            </ActivityPanelSection>
            <QueryState>
              <QueryState.Pending>
                <BotPanelSkeleton />
              </QueryState.Pending>
              <QueryState.Error fallback={t('bots.settings.skills.loadFailed')} />
              <QueryState.Data>
                <BotPanelSkills botId={bot.id} />
              </QueryState.Data>
            </QueryState>
          </>
        ) : null}
      </ActivityPanelBody>
    </ActivityPanel>
  );
}
