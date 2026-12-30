import { BotAvatar, cn } from '@oppenheimer/design-system-web';
import { useSuspenseBot } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, PageBar } from '@oppenheimer/frontend-web';
import { useNavigate } from '@tanstack/react-router';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BotChatBody } from '../../../bot-chat-body/bot-chat-body';
import { BotActionsMenu } from '../../../components/bot-actions-menu';
import { DeleteBotDialog } from '../../../dialogs/delete-bot';
import { useDuplicateBotAction } from '../../../hooks/use-duplicate-bot';
import { SessionBesideContext } from '../../../hooks/use-session-beside';
import { useToolCallsShown } from '../../../hooks/use-tool-calls-shown';
import { ActivityPanelToggle } from './activity-panel-toggle';
import { BotActivityFeed } from './bot-activity-panel/bot-activity-feed';
import { BotActivityPanel } from './bot-activity-panel/bot-activity-panel';
import { BotSessionBeside } from './bot-session-beside';
import { useActivityPanelShown } from './hooks/use-activity-panel';
import { useChatSide } from './hooks/use-chat-side';
import { ToolCallsToggle } from './tool-calls-toggle';

/**
 * A bot's chat: its `PageBar`, the sidebar toggle, the bot's face and name,
 * the wrench that shows or hides its tool calls and the button that shows
 * or hides its activity panel (both kept on this device) and its menu, over
 * the conversation (`BotChatBody`), with the activity panel beside it and,
 * once something is opened, the activity feed or one session in its place. The
 * session is the sessions module's, drawn by the route (`session`). The header and the
 * conversation both draw this one bot, so it is read here once. With `tabs`
 * (inside Sessions) the bar leads with the open tabs instead of the face and
 * name, which the bot's own tab carries.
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
  const navigate = useNavigate();
  const { data: bot, error } = useSuspenseBot(botId);
  const [deleting, setDeleting] = useState(false);
  const copy = useDuplicateBotAction();
  const toolCalls = useToolCallsShown();
  const panel = useActivityPanelShown();
  const side = useChatSide();
  const beside = side.view?.kind === 'session' ? side.view.sessionId : null;
  const feedOpen = side.view?.kind === 'feed';

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageBar
        leading={
          tabs ? null : <BotAvatar option={{ initials: bot.initials }} size={26} face={bot.face} />
        }
        title={tabs ?? bot.name}
        tone={tabs ? 'chrome' : 'ground'}
        // A session bar's ground and edge, so a bot and a session share one surface.
        actions={
          <>
            <ToolCallsToggle shown={toolCalls.shown} onShownChange={toolCalls.setShown} />
            <ActivityPanelToggle
              shown={panel.shown || beside !== null}
              onShownChange={(shown) => {
                panel.setShown(shown);
                // What opened in the panel's place goes with it.
                if (!shown) side.dismiss();
              }}
            />
            <BotActionsMenu
              onSettings={() =>
                navigate({ to: '/bots/$botId/settings/profile', params: { botId: bot.id } })
              }
              onDuplicate={() => copy.duplicate(bot.id)}
              onDelete={() => setDeleting(true)}
            />
          </>
        }
      />
      <SessionBesideContext value={side.openSession}>
        <div className="relative flex min-h-0 flex-1">
          <div
            className={cn(
              'flex min-h-0 min-w-0 flex-1 flex-col',
              // A session covers the chat here, so nothing under it takes the focus.
              beside && 'max-xl:invisible',
            )}
          >
            <BotChatBody
              bot={bot}
              toolCallsShown={toolCalls.shown}
              dropsOn={beside ? 'box' : 'pane'}
            >
              <ErrorAlert error={error} fallback={t('bots.chat.loadFailed')} className="mb-4" />
              <ErrorAlert
                error={copy.error}
                fallback={t('bots.chat.duplicateFailed')}
                onDismiss={copy.reset}
                className="mb-4"
              />
            </BotChatBody>
          </div>
          {/* One column owns the width and what a narrow window does, for the
              panel and what takes its place alike. A list is a full-height
              column at the chat's right where the window has room, over the
              chat's right edge where it has not; a session takes half the
              pane, or all of it. */}
          {panel.shown || beside ? (
            <div
              className={cn(
                'flex shrink-0 bg-chat-ground max-xl:absolute max-xl:inset-y-0 max-xl:right-0 max-xl:z-20',
                beside ? 'w-1/2 max-xl:w-full' : 'w-88 max-w-full max-xl:shadow-popover',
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
                    onClose={() => panel.setShown(false)}
                  />
                </div>
              ) : null}
              {feedOpen ? <BotActivityFeed botId={bot.id} onClose={side.close} /> : null}
              {beside ? (
                <BotSessionBeside
                  key={beside}
                  sessionId={beside}
                  overPanel={panel.shown}
                  onClose={side.close}
                >
                  {(controlsIn) => session(beside, controlsIn)}
                </BotSessionBeside>
              ) : null}
            </div>
          ) : null}
        </div>
      </SessionBesideContext>
      {deleting ? <DeleteBotDialog bot={bot} onClose={() => setDeleting(false)} /> : null}
    </div>
  );
}
