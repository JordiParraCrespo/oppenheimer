import { ChatFloatingHead, cn } from '@oppenheimer/design-system-web';
import { useSuspenseBot } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, PageBar, SidebarToggle } from '@oppenheimer/frontend-web';
import { type ReactNode, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { BotChatBody } from '../../../bot-chat-body/bot-chat-body';
import { ToolCallsToggle } from '../../../components/tool-calls-toggle';
import { useDuplicateBotAction } from '../../../hooks/use-duplicate-bot';
import { SessionBesideContext } from '../../../hooks/use-session-beside';
import { useToolCallsShown } from '../../../hooks/use-tool-calls-shown';
import { addToBotDraft } from '../../../lib/bot-drafts';
import { useActivityPanelShown } from '../hooks/use-activity-panel';
import { BotActivityFeed } from './bot-activity-panel/bot-activity-feed';
import { BotActivityPanel } from './bot-activity-panel/bot-activity-panel';
import { BotChatFace } from './bot-chat-face';
import { BotFileBeside } from './bot-file-beside';
import { BotSessionBeside } from './bot-session-beside';
import { useChatSide } from './hooks/use-chat-side';

/**
 * A bot's chat: the conversation (`BotChatBody`), the bot's face centred over
 * its top, which shows or hides the panel beside it, the sidebar toggle in one
 * corner and in the other the wrench that shows or hides its tool calls (both
 * choices kept on this device, the panel's where it has room beside the chat). Once something is opened, the activity feed, one
 * of the bot's files or one session takes the panel's place; a file can take the chat's too. The session is the sessions module's,
 * drawn by the route (`session`). The face, the panel and the conversation
 * draw this one bot, so it is read here once. With `tabs` (inside Sessions) a
 * bar of the open tabs stands over it all and holds the two buttons.
 */
export function BotChat({
  botId,
  tabs,
  session,
}: {
  botId: string;
  tabs?: ReactNode;
  /** The session, which puts its own controls in `controlsIn`, the head this draws over it. */
  session: (sessionId: string, controlsIn: HTMLElement | null) => ReactNode;
}) {
  const { t } = useTranslation();
  const { data: bot, error } = useSuspenseBot(botId);
  const face = useRef<HTMLButtonElement>(null);
  const toolCalls = useToolCallsShown();
  const panel = useActivityPanelShown();
  const side = useChatSide();
  const copy = useDuplicateBotAction();
  const beside = side.view?.kind === 'session' ? side.view.sessionId : null;
  const open = side.view?.kind === 'file' ? side.view : null;
  // A session or a file takes half the pane; the panel and the feed keep the panel's width.
  const halfPane = beside !== null || open !== null;
  const sideShown = panel.shown || halfPane;
  // Under what covers it the chat hears no keys: a `y` would allow what nobody
  // sees. Beside a session or a file, a key or a dropped file is theirs.
  const covered = panel.coversChat && sideShown;
  const dropsOn = halfPane || covered ? 'box' : 'pane';
  const feedOpen = side.view?.kind === 'feed';
  const showPanel = (shown: boolean) => {
    panel.setShown(shown);
    // The face opens and closes the panel itself, never what last stood in its place.
    side.dismiss();
  };
  const closePanel = () => {
    panel.setShown(false);
    // Once the chat it may have covered can take the focus again.
    requestAnimationFrame(() => face.current?.focus());
  };

  const askInChat = (words: string) => {
    if (panel.coversChat) panel.setShown(false);
    // Once the chat shows again, and what asked has given the focus back.
    requestAnimationFrame(() => addToBotDraft(bot.id, words));
  };

  // What covers the chat covers its toggle too, so it leads with one of its own.
  const sidebarToggle = tabs ? null : <SidebarToggle size="md" className="xl:hidden" />;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {tabs ? (
        <PageBar
          title={tabs}
          tone="chrome"
          actions={
            <ToolCallsToggle
              variant="quiet"
              size="sm"
              shown={toolCalls.shown}
              onShownChange={toolCalls.setShown}
            />
          }
        />
      ) : null}
      {/* Over the chat and what stands beside it: a copy can fail after the panel that asked is gone. */}
      <ErrorAlert
        error={copy.error}
        fallback={t('bots.chat.duplicateFailed')}
        onDismiss={copy.reset}
        className="m-3 shrink-0"
      />
      <SessionBesideContext value={side.openSession}>
        <div className="relative flex min-h-0 flex-1">
          <div
            className={cn(
              'flex min-h-0 min-w-0 flex-1 flex-col',
              // What stands beside the chat covers it here, so nothing under it takes the focus.
              sideShown && 'max-xl:invisible',
              open?.full && 'invisible',
            )}
          >
            <BotChatBody
              bot={bot}
              toolCallsShown={toolCalls.shown}
              dropsOn={dropsOn}
              head={
                <ChatFloatingHead
                  leading={tabs ? null : <SidebarToggle variant="floating" size="md" />}
                  actions={
                    tabs ? null : (
                      <ToolCallsToggle
                        variant="floating"
                        size="md"
                        shown={toolCalls.shown}
                        onShownChange={toolCalls.setShown}
                      />
                    )
                  }
                >
                  <BotChatFace
                    ref={face}
                    bot={bot}
                    panelShown={sideShown}
                    onPanelShownChange={showPanel}
                  />
                </ChatFloatingHead>
              }
            >
              <ErrorAlert error={error} fallback={t('bots.chat.loadFailed')} className="mb-4" />
            </BotChatBody>
          </div>
          {/* One column owns the width and what a narrow window does, for the
              panel and what takes its place alike: at the chat's right where
              the window has room (a list its own width, a session or a file
              half the pane, a file all of it once the chat is hidden), over
              all of it where it has not. */}
          {sideShown ? (
            <div
              className={cn(
                'flex shrink-0 bg-chat-ground max-xl:absolute max-xl:inset-0 max-xl:z-20',
                halfPane ? 'xl:w-1/2' : 'xl:w-88',
                open?.full && 'absolute inset-0 z-20 xl:w-full',
              )}
            >
              {/* Kept mounted while something shows in its place, so closing
                  that puts the focus back on the row that opened it. */}
              {panel.shown ? (
                <div hidden={side.view !== null} className="flex min-w-0 flex-1">
                  <BotActivityPanel
                    bot={bot}
                    onOpenFeed={side.openFeed}
                    onOpenSession={side.openSession}
                    onOpenFile={side.openFile}
                    onAskInChat={askInChat}
                    onDuplicate={() => copy.duplicate(bot.id)}
                    sidebarToggle={sidebarToggle}
                    coversChat={panel.coversChat}
                    onClose={closePanel}
                  />
                </div>
              ) : null}
              {feedOpen ? (
                <BotActivityFeed
                  botId={bot.id}
                  sidebarToggle={sidebarToggle}
                  onClose={side.close}
                />
              ) : null}
              {open ? (
                <BotFileBeside
                  key={open.editor}
                  botId={bot.id}
                  botName={bot.name}
                  file={open.file}
                  sidebarToggle={sidebarToggle}
                  full={open.full}
                  onFullChange={side.setFull}
                  onFileChange={side.switchFile}
                  onSkillAdded={side.skillAdded}
                  onClose={side.close}
                />
              ) : null}
              {beside ? (
                <BotSessionBeside
                  key={beside}
                  sessionId={beside}
                  overPanel={panel.shown}
                  sidebarToggle={sidebarToggle}
                  onClose={side.close}
                >
                  {(controlsIn) => session(beside, controlsIn)}
                </BotSessionBeside>
              ) : null}
            </div>
          ) : null}
        </div>
      </SessionBesideContext>
    </div>
  );
}
