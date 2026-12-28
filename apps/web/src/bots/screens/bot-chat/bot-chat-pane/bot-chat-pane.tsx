import { BotAvatar } from '@oppenheimer/design-system-web';
import { useSuspenseBot } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, PageBar } from '@oppenheimer/frontend-web';
import { useNavigate } from '@tanstack/react-router';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BotChatBody } from '../../../bot-chat-body/bot-chat-body';
import { BotActionsMenu } from '../../../components/bot-actions-menu';
import { DeleteBotDialog } from '../../../dialogs/delete-bot';
import { useDuplicateBotAction } from '../../../hooks/use-duplicate-bot';
import { useToolCallsShown } from '../../../hooks/use-tool-calls-shown';
import { ActivityPanelToggle } from './activity-panel-toggle';
import { BotActivityFeed } from './bot-activity-panel/bot-activity-feed';
import { BotActivityPanel } from './bot-activity-panel/bot-activity-panel';
import { useActivityFeed } from './hooks/use-activity-feed';
import { useActivityPanelShown } from './hooks/use-activity-panel';
import { ToolCallsToggle } from './tool-calls-toggle';

/**
 * A bot's chat: its `PageBar`, the sidebar toggle, the bot's face and name,
 * the wrench that shows or hides its tool calls and the button that shows
 * or hides its activity panel (both kept on this device) and its menu, over
 * the conversation (`BotChatBody`), with the activity panel beside it and,
 * once one of its rows is opened, the activity feed in its place. The header and the
 * conversation both draw this one bot, so it is read here once. With `tabs`
 * (inside Sessions) the bar leads with the open tabs instead of the face and
 * name, which the bot's own tab carries.
 */
export function BotChat({ botId, tabs }: { botId: string; tabs?: ReactNode }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data: bot, error } = useSuspenseBot(botId);
  const [deleting, setDeleting] = useState(false);
  const copy = useDuplicateBotAction();
  const toolCalls = useToolCallsShown();
  const panel = useActivityPanelShown();
  const feed = useActivityFeed();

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
              shown={panel.shown}
              onShownChange={(shown) => {
                panel.setShown(shown);
                // The feed opens in the panel's place, so it goes with it.
                if (!shown) feed.dismiss();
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
      <div className="relative flex min-h-0 flex-1">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <BotChatBody bot={bot} toolCallsShown={toolCalls.shown} dropsOn="pane">
            <ErrorAlert error={error} fallback={t('bots.chat.loadFailed')} className="mb-4" />
            <ErrorAlert
              error={copy.error}
              fallback={t('bots.chat.duplicateFailed')}
              onDismiss={copy.reset}
              className="mb-4"
            />
          </BotChatBody>
        </div>
        {/* One column owns the width and the narrow-window overlay, for the
            panel and the feed that takes its place alike: a full-height
            column at the chat's right where the window has room, over the
            chat's right edge where it has not. */}
        {panel.shown ? (
          <div className="flex w-80 shrink-0 bg-chat-ground max-xl:absolute max-xl:inset-y-0 max-xl:right-0 max-xl:z-20 max-xl:shadow-popover">
            {/* Kept mounted while the feed shows in its place, so Close puts
                the focus back on the row that opened the feed. */}
            <div hidden={feed.feedOpen} className="flex min-w-0 flex-1">
              <BotActivityPanel botId={bot.id} onOpenFeed={feed.open} />
            </div>
            {feed.feedOpen ? <BotActivityFeed botId={bot.id} onClose={feed.close} /> : null}
          </div>
        ) : null}
      </div>
      {deleting ? <DeleteBotDialog bot={bot} onClose={() => setDeleting(false)} /> : null}
    </div>
  );
}
