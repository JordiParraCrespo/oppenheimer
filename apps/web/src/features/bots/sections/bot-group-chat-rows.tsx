import { BotList, SidebarEmptyRow } from '@oppenheimer/design-system-web';
import { useSuspenseBotGroupChats } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { useRouterState } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { groupChatMembers } from '@/features/bots/lib/group-chat';
import { BotGroupChatRow } from './bot-group-chat-row';

/**
 * The reader's group chats, the one with the newest line first, each a row
 * that opens the room, lit while it is open, its members' names in its
 * tooltip; before the first, a line that offers New group chat. A refetch
 * that fails keeps the rows and says so above them.
 */
export function BotGroupChatRows({ onNew }: { onNew: () => void }) {
  const { t } = useTranslation();
  const { rooms, bots, error } = useSuspenseBotGroupChats();
  const path = useRouterState({ select: (state) => state.location.pathname });

  return (
    <>
      <ErrorAlert
        error={error}
        fallback={t('bots.groupChat.sidebar.loadFailed')}
        className="my-1"
      />
      {rooms.length === 0 ? (
        <SidebarEmptyRow>
          {t('bots.groupChat.sidebar.empty')}{' '}
          <button type="button" onClick={onNew}>
            {t('bots.groupChat.sidebar.new')}
          </button>
        </SidebarEmptyRow>
      ) : (
        <BotList>
          {rooms.map((room) => (
            <BotGroupChatRow
              key={room.id}
              room={room}
              memberNames={groupChatMembers(room.botIds, bots).map((bot) => bot.name)}
              active={path === `/bots/group-chats/${room.id}`}
            />
          ))}
        </BotList>
      )}
    </>
  );
}
