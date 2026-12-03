import { BotItem } from '@oppenheimer/design-system-web';
import type { BotGroupChatEntity } from '@oppenheimer/frontend-consumer';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { groupChatInitials } from '@/features/bots/lib/group-chat';

/**
 * One group chat in the Employees sidebar, on a bot's row: the room's
 * initials where a face would be, its name, and who is in it in the tooltip.
 * A section because it is a link into the router.
 */
export function BotGroupChatRow({
  room,
  memberNames,
  active,
}: {
  room: Pick<BotGroupChatEntity, 'id' | 'name'>;
  /** The members' names, in answer order. */
  memberNames: readonly string[];
  active: boolean;
}) {
  const { t } = useTranslation();
  return (
    <BotItem
      name={room.name}
      initials={groupChatInitials(room.name)}
      preview={
        memberNames.length > 0
          ? t('bots.groupChat.sidebar.members', { names: memberNames.join(', ') })
          : undefined
      }
      active={active}
      // In a row of its own, so the list item holds a link rather than being one.
      rowProps={{}}
      render={<Link to="/bots/group-chats/$groupChatId" params={{ groupChatId: room.id }} />}
    />
  );
}
