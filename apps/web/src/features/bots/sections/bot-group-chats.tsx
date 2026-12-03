import {
  IconButton,
  SidebarProjectGroup,
  SidebarProjectHeader,
} from '@oppenheimer/design-system-web';
import { Plus } from '@oppenheimer/design-system-web/icons';
import { QueryState } from '@oppenheimer/frontend-web';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BotGroupChatsSkeleton } from '@/features/bots/components/bot-group-chats-skeleton';
import { NewBotGroupChatDialog } from '@/features/bots/dialogs/new-bot-group-chat';
import { BotGroupChatRows } from './bot-group-chat-rows';

/**
 * Group chats, at the foot of the Employees sidebar: its eyebrow head, which
 * folds the list and holds New group chat, over the reader's rooms, read
 * under Suspense on their own so the bots above never wait on them. The head
 * needs no read and stays in every state.
 */
export function BotGroupChats() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(true);
  const [adding, setAdding] = useState(false);

  return (
    <SidebarProjectGroup className="mt-4">
      <SidebarProjectHeader
        tone="eyebrow"
        name={t('bots.groupChat.sidebar.title')}
        open={open}
        onOpenChange={setOpen}
        actions={
          <IconButton
            variant="quiet"
            aria-label={t('bots.groupChat.sidebar.new')}
            title={t('bots.groupChat.sidebar.new')}
            onClick={() => setAdding(true)}
          >
            <Plus />
          </IconButton>
        }
      />
      {open ? (
        <QueryState>
          <QueryState.Pending>
            <BotGroupChatsSkeleton />
          </QueryState.Pending>
          <QueryState.Error fallback={t('bots.groupChat.sidebar.loadFailed')} className="my-1" />
          <QueryState.Data>
            <BotGroupChatRows onNew={() => setAdding(true)} />
          </QueryState.Data>
        </QueryState>
      ) : null}
      {adding ? <NewBotGroupChatDialog onClose={() => setAdding(false)} /> : null}
    </SidebarProjectGroup>
  );
}
