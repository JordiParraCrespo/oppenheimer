import { SortableBotItem, useRowMenu } from '@oppenheimer/design-system-web';
import type { BotEntity, BotGroupEntity } from '@oppenheimer/frontend-consumer';
import { useUpdateBot } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { Link, useNavigate, useRouterState } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DeleteBotDialog } from '../../dialogs/delete-bot';
import { useBotPin } from '../../hooks/use-bot-pins';
import { useBotPresence } from '../../hooks/use-bot-presence';
import { useBotRowItem } from '../../hooks/use-bot-row-item';
import { useBotUnread } from '../../hooks/use-bot-unread';
import { useDuplicateBotAction } from '../../hooks/use-duplicate-bot';
import { BotRowMenu } from './bot-row-menu';

/**
 * One bot in the Employees sidebar, on one line: its face on its colour
 * and the name, with its last message (its description before the first) in
 * the row's tooltip, its markdown read rather than shown. It subscribes to the
 * route itself (lit on its chat and on its settings), owns the move, and
 * keeps the delete dialog open past the menu that asked for it.
 * `groups` are the Move pane's targets; its pin is the sidebar's
 * (`BotPinsContext`), which draws a pinned row under Pinned; `onHide`
 * takes it out of the sidebar. The row drags by
 * itself (a click still opens the chat) unless `dragDisabled`. A right-click
 * opens the row's menu at its ellipsis.
 */
export function BotSidebarRow({
  bot,
  groups,
  dragDisabled,
  onHide,
}: {
  bot: BotEntity;
  groups: readonly BotGroupEntity[];
  dragDisabled: boolean;
  onHide: (id: string) => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const active = useRouterState({
    select: (state) =>
      state.location.pathname === `/bots/${bot.id}` ||
      state.location.pathname.startsWith(`/bots/${bot.id}/`),
  });
  const menu = useRowMenu();
  const [deleting, setDeleting] = useState(false);
  const move = useUpdateBot();
  const copy = useDuplicateBotAction();
  const pin = useBotPin(bot.id);
  const mark = useBotUnread(bot.id);
  const item = useBotRowItem(bot);
  const { mood } = useBotPresence(bot);

  return (
    <>
      <SortableBotItem
        {...item}
        mood={mood}
        disabled={dragDisabled}
        active={active}
        menuOpen={menu.open}
        onContextMenu={menu.onContextMenu}
        render={<Link to="/bots/$botId" params={{ botId: bot.id }} />}
        action={
          <BotRowMenu
            open={menu.open}
            onOpenChange={menu.setOpen}
            groups={groups}
            groupId={bot.groupId}
            pinned={pin.pinned}
            onPinChange={pin.setPinned}
            unread={mark.unread}
            onUnreadChange={mark.setUnread}
            onSettings={() =>
              navigate({ to: '/bots/$botId/settings/profile', params: { botId: bot.id } })
            }
            onMove={(groupId) => move.mutate({ id: bot.id, input: { groupId } })}
            onDuplicate={() => copy.duplicate(bot.id)}
            onHide={() => onHide(bot.id)}
            onDelete={() => setDeleting(true)}
          />
        }
      />
      <ErrorAlert
        error={move.error}
        fallback={t('bots.sidebar.moveFailed')}
        onDismiss={() => move.reset()}
        className="my-1"
      />
      <ErrorAlert
        error={copy.error}
        fallback={t('bots.sidebar.duplicateFailed')}
        onDismiss={copy.reset}
        className="my-1"
      />
      {deleting ? <DeleteBotDialog bot={bot} onClose={() => setDeleting(false)} /> : null}
    </>
  );
}
