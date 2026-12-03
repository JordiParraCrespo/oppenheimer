import { Button } from '@oppenheimer/design-system-web';
import { ErrorAlert, PageBar, QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { GroupChatSkeleton } from '@/features/bots/components/group-chat-skeleton';
import { BotGroupChatRoom } from '@/features/bots/sections/bot-group-chat-room';

/**
 * `/bots/group-chats/$groupChatId`: one group chat, the whole pane, on a bot
 * chat's ground. The section reads the room; this draws its shape until it
 * can, and the failure (a room that is gone, `BOTS_054`, or a request that
 * did not land) if the first read fails, each state with its own bar.
 */
export function BotGroupChatScreen({ groupChatId }: { groupChatId: string }) {
  const { t } = useTranslation();

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-chat-ground">
      <QueryState>
        <QueryState.Pending>
          <GroupChatSkeleton />
        </QueryState.Pending>
        <QueryState.Error>
          {(error, retry) => (
            <>
              <PageBar title={null} tone="ground" />
              <ErrorAlert
                error={error}
                fallback={t('bots.groupChat.room.loadFailed')}
                className="m-6"
                action={
                  <Button variant="ghost" size="sm" onClick={retry}>
                    {t('common.retry')}
                  </Button>
                }
              />
            </>
          )}
        </QueryState.Error>
        <QueryState.Data>
          <BotGroupChatRoom groupChatId={groupChatId} />
        </QueryState.Data>
      </QueryState>
    </div>
  );
}
