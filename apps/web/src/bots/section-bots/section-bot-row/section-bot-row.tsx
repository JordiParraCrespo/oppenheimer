import { SortableBotItem, useRowMenu } from '@oppenheimer/design-system-web';
import type { BotEntity } from '@oppenheimer/frontend-consumer';
import type { BotSection } from '@oppenheimer/shared/schemas/bot';
import { Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DeleteBotDialog } from '../../dialogs/delete-bot';
import { useBotPresence } from '../../hooks/use-bot-presence';
import { useBotRowItem } from '../../hooks/use-bot-row-item';
import { useBotUnread } from '../../hooks/use-bot-unread';
import { SECTION_NAMES } from '../../lib/section-names';
import { useSectionBotChat } from '../hooks/use-section-bot-chat';
import { SectionBotRowMenu } from './section-bot-row-menu';

/**
 * One bot under a section's Bots heading, drawn as in Employees: its
 * face on its colour and the name on one line, its last message in the
 * row's tooltip, opening its chat where the section opens one
 * (`useSectionBotChat`). Its ellipsis opens
 * Settings, hides it from this section (`onHide`, the heading's write) or
 * deletes it for good, behind the same confirmation as in Employees. It
 * subscribes to the route itself, to light up on its own chat.
 * The row drags by itself (a click still opens the chat) on its heading's
 * drag layer, unless `dragDisabled`. A right-click opens the row's menu at its ellipsis.
 */
export function SectionBotRow({
  bot,
  section,
  onHide,
  dragDisabled = false,
}: {
  bot: BotEntity;
  section: BotSection;
  onHide: () => void;
  dragDisabled?: boolean;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { to, params, active } = useSectionBotChat(section, bot.id);
  const menu = useRowMenu();
  const [deleting, setDeleting] = useState(false);
  const item = useBotRowItem(bot);
  const { mood } = useBotPresence(bot);
  const mark = useBotUnread(bot.id);

  return (
    <>
      <SortableBotItem
        {...item}
        mood={mood}
        disabled={dragDisabled}
        active={active}
        menuOpen={menu.open}
        onContextMenu={menu.onContextMenu}
        render={<Link to={to} params={params} />}
        action={
          <SectionBotRowMenu
            open={menu.open}
            onOpenChange={menu.setOpen}
            where={t(SECTION_NAMES[section])}
            unread={mark.unread}
            onUnreadChange={mark.setUnread}
            onSettings={() =>
              navigate({ to: '/bots/$botId/settings/profile', params: { botId: bot.id } })
            }
            onHide={onHide}
            onDelete={() => setDeleting(true)}
          />
        }
      />
      {deleting ? <DeleteBotDialog bot={bot} onClose={() => setDeleting(false)} /> : null}
    </>
  );
}
