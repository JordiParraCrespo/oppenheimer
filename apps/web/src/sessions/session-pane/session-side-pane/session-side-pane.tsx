import { Button, ChatTab, ChatTabStrip, IconButton } from '@oppenheimer/design-system-web';
import { ArrowUpRightIcon, XIcon } from '@oppenheimer/design-system-web/icons';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { Link } from '@tanstack/react-router';
import type { ComponentProps, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { PreviewTab } from '../../lib/preview-open';
import { drawsKept, type SideItem, shownTab, sideItemKey } from '../../lib/side-pane';
import { useSidePane } from './hooks/use-side-pane';
import { useSideTabName } from './hooks/use-side-tab-name';
import { useSideWindows } from './hooks/use-side-windows';
import { SessionBrowser } from './session-browser/session-browser';
import { SessionDesktop } from './session-desktop';
import { SessionDevice } from './session-device/session-device';
import { SidePaneLauncher } from './side-pane-launcher';
import { SideTerminal } from './side-terminal';

/**
 * The side pane beside a session: a tab for each thing opened beside it, and
 * the launcher when none is shown (`product/design/console/side-pane.md`).
 * A terminal is one of the session's windows past the agent's, listed by its
 * host, so its tabs follow the host: one opened on another device shows here
 * too, and closing its tab closes the window. It runs a plain shell, or a
 * second agent in the same worktree, named after it. Another session, a
 * bot's chat and the
 * previews are what this device chose to keep beside this session.
 *
 * Another session and a bot's chat are drawn by the screen around this pane
 * (`session`, `bot`): the first is this feature's own pane, which cannot be
 * imported back into itself, the second the bots feature's.
 */
export function SessionSidePane({
  sessionId,
  sessionEngine,
  hostId,
  previews,
  onClose,
  session,
  bot,
}: {
  sessionId: string;
  /** The session's own agent and launch, which the Agent pick opens on. */
  sessionEngine: ComponentProps<typeof SidePaneLauncher>['session'];
  hostId: string | null;
  /** The previews this console and deployment can show. */
  previews: readonly PreviewTab[];
  onClose: () => void;
  session: (sessionId: string) => ReactNode;
  bot?: (botId: string) => ReactNode;
}) {
  const { t } = useTranslation();
  const side = useSidePane(sessionId);
  const windows = useSideWindows(sessionId, hostId, (window) => side.show(`terminal:${window}`));
  const title = useSideTabName(side.kept.items, windows.agentIn);

  const items: SideItem[] = [
    ...windows.shells.map((window) => ({ kind: 'terminal' as const, window })),
    ...side.kept.items.filter((item) => drawsKept(item, { previews, bots: Boolean(bot) })),
  ];
  const order = items.map(sideItemKey);
  const active = shownTab(order, side.kept.active);
  const shown = items.find((item) => sideItemKey(item) === active);

  const close = (item: SideItem) => {
    if (item.kind === 'terminal') windows.close(item.window);
    side.close(sideItemKey(item), order);
  };

  return (
    <aside
      aria-label={t('sessions.side.label')}
      className="flex w-110 min-w-90 flex-col border-l border-border-subtle bg-card"
    >
      <header className="flex min-h-11.5 items-center gap-1 border-b border-border-subtle px-2">
        <ChatTabStrip
          className="min-w-0 flex-1 bg-transparent"
          onNew={() => side.show(null)}
          newLabel={t('sessions.side.new')}
        >
          {items.map((item) => (
            <ChatTab
              key={sideItemKey(item)}
              active={sideItemKey(item) === active}
              onClick={() => side.show(sideItemKey(item))}
              onClose={() => close(item)}
              closeLabel={t('sessions.side.closeTab', { name: title(item) })}
            >
              {title(item)}
            </ChatTab>
          ))}
        </ChatTabStrip>
        {shown?.kind === 'session' ? (
          <IconButton
            size="sm"
            aria-label={t('sessions.side.openFull')}
            render={<Link to="/sessions/$sessionId" params={{ sessionId: shown.sessionId }} />}
          >
            <ArrowUpRightIcon />
          </IconButton>
        ) : null}
        {shown?.kind === 'bot' ? (
          <IconButton
            size="sm"
            aria-label={t('sessions.side.openFull')}
            render={<Link to="/bots/$botId" params={{ botId: shown.botId }} />}
          >
            <ArrowUpRightIcon />
          </IconButton>
        ) : null}
        <IconButton size="sm" aria-label={t('sessions.side.close')} onClick={onClose}>
          <XIcon />
        </IconButton>
      </header>
      {/* The shells could not be listed: said here, with a way to ask again,
          rather than Terminal quietly leaving the launcher. */}
      <ErrorAlert
        error={windows.listError}
        fallback={t('sessions.side.terminal.loadFailed')}
        action={
          <Button variant="ghost" size="sm" onClick={windows.relist}>
            {t('common.retry')}
          </Button>
        }
        className="m-3"
      />
      <ErrorAlert
        error={windows.openError}
        fallback={
          windows.openedAgent
            ? t('sessions.side.agent.openFailed')
            : t('sessions.side.terminal.openFailed')
        }
        onDismiss={windows.dismissOpenError}
        className="m-3"
      />
      <ErrorAlert
        error={windows.closeError}
        fallback={t('sessions.side.terminal.closeFailed')}
        onDismiss={windows.dismissCloseError}
        className="m-3"
      />
      {shown === undefined ? (
        <SidePaneLauncher
          sessionId={sessionId}
          session={sessionEngine}
          previews={previews}
          terminals={windows.listed}
          bots={Boolean(bot)}
          onOpen={side.open}
          onNewTerminal={windows.newTerminal}
          onStartAgent={windows.startAgent}
          opening={windows.opening}
        />
      ) : null}
      {shown?.kind === 'terminal' && hostId ? (
        <SideTerminal
          key={shown.window}
          sessionId={sessionId}
          hostId={hostId}
          window={shown.window}
        />
      ) : null}
      {shown?.kind === 'session' ? (
        <div key={shown.sessionId} className="flex min-h-0 flex-1 flex-col">
          {session(shown.sessionId)}
        </div>
      ) : null}
      {shown?.kind === 'bot' && bot ? (
        <div key={shown.botId} className="flex min-h-0 flex-1 flex-col">
          {bot(shown.botId)}
        </div>
      ) : null}
      {shown?.kind === 'preview' && shown.tab === 'browser' ? (
        <SessionBrowser sessionId={sessionId} />
      ) : null}
      {shown?.kind === 'preview' && shown.tab === 'simulator' ? (
        <SessionDevice sessionId={sessionId} />
      ) : null}
      {shown?.kind === 'preview' && shown.tab === 'desktop' && hostId !== null ? (
        <SessionDesktop hostId={hostId} />
      ) : null}
    </aside>
  );
}
