import { ChatNotice } from '@oppenheimer/design-system-web';
import { useBotGroupChatLive, useSuspenseBotGroupChat } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, PageBar, QueryState } from '@oppenheimer/frontend-web';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BotChatScroller } from '@/features/bots/components/bot-chat-scroller';
import { BotTranscriptSkeleton } from '@/features/bots/components/bot-transcript-skeleton';
import { GroupChatFaces } from '@/features/bots/components/group-chat-faces';
import { GroupChatMenu } from '@/features/bots/components/group-chat-menu';
import { DeleteBotGroupChatDialog } from '@/features/bots/dialogs/delete-bot-group-chat';
import { EditBotGroupChatMembersDialog } from '@/features/bots/dialogs/edit-bot-group-chat-members';
import { RenameBotGroupChatDialog } from '@/features/bots/dialogs/rename-bot-group-chat';
import { groupChatMembers } from '@/features/bots/lib/group-chat';
import { BotGroupChatComposer } from './bot-group-chat-composer';
import { BotGroupChatTranscript } from './bot-group-chat-transcript';

/**
 * A group chat, the whole pane: its `PageBar` with the members' faces, the
 * room's name and how many bots are in it, and its menu (Rename, Edit
 * members, Delete); the lines, which follow the newest while the reader is
 * there; and the composer. The room and the bots its lines are drawn with
 * are read here once, for the bar, the lines and the `@` menu alike. While
 * the room is open it listens on a member's stream
 * (`useBotGroupChatLive`), and says so over the box when that is down, so
 * a quiet room is never taken for one where nobody answered.
 */
export function BotGroupChatRoom({ groupChatId }: { groupChatId: string }) {
  const { t } = useTranslation();
  const { room, bots, error } = useSuspenseBotGroupChat(groupChatId);
  const members = groupChatMembers(room.botIds, bots);
  const live = useBotGroupChatLive(
    room.id,
    members.map((bot) => bot.id),
  );
  const [dialog, setDialog] = useState<'rename' | 'members' | 'delete' | null>(null);
  const close = () => setDialog(null);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageBar
        tone="ground"
        leading={<GroupChatFaces members={members} />}
        title={room.name}
        meta={t('bots.groupChat.room.membersCount', { count: room.botIds.length })}
        actions={
          <GroupChatMenu
            onRename={() => setDialog('rename')}
            onEditMembers={() => setDialog('members')}
            onDelete={() => setDialog('delete')}
          />
        }
      />
      <BotChatScroller>
        <ErrorAlert error={error} fallback={t('bots.groupChat.room.loadFailed')} className="mb-4" />
        <QueryState>
          <QueryState.Pending>
            <div aria-busy>
              <BotTranscriptSkeleton />
            </div>
          </QueryState.Pending>
          <QueryState.Error fallback={t('bots.groupChat.room.linesFailed')} />
          <QueryState.Data>
            <BotGroupChatTranscript groupChatId={room.id} bots={bots} />
          </QueryState.Data>
        </QueryState>
      </BotChatScroller>
      <div className="@container">
        <div className="px-3 pb-3 @2xl:px-8 @2xl:pb-4">
          <div className="mx-auto flex w-full max-w-190 flex-col gap-2">
            {live === 'down' ? (
              <ChatNotice tone="pending">{t('bots.groupChat.room.down')}</ChatNotice>
            ) : null}
            <BotGroupChatComposer groupChatId={room.id} name={room.name} members={members} />
          </div>
        </div>
      </div>
      {dialog === 'rename' ? <RenameBotGroupChatDialog room={room} onClose={close} /> : null}
      {dialog === 'members' ? <EditBotGroupChatMembersDialog room={room} onClose={close} /> : null}
      {dialog === 'delete' ? <DeleteBotGroupChatDialog room={room} onClose={close} /> : null}
    </div>
  );
}
