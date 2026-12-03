import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@oppenheimer/design-system-web';
import { useBots, useCreateBotGroupChat } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { NewGroupChatForm } from '@/features/bots/forms/new-group-chat-form';

/**
 * New group chat, from the Employees sidebar: a name and two to eight of the
 * reader's bots, in the order they answer in. Made, it opens; a refusal
 * (a bot that is not the reader's, `BOTS_055`) says why above the form and
 * keeps what was filled in.
 */
export function NewBotGroupChatDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const bots = useBots();
  const create = useCreateBotGroupChat({
    onSuccess: (room) => {
      onClose();
      void navigate({ to: '/bots/group-chats/$groupChatId', params: { groupChatId: room.id } });
    },
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="form" closeLabel={t('common.close')}>
        <DialogHeader>
          <DialogTitle>{t('bots.groupChat.new.title')}</DialogTitle>
          <DialogDescription>{t('bots.groupChat.new.description')}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <div className="flex flex-col gap-5 pb-7">
            <ErrorAlert error={create.error} fallback={t('bots.groupChat.new.failed')} />
            <NewGroupChatForm
              bots={bots.data ?? []}
              botsLoading={bots.isPending}
              botsFailed={bots.isError}
              isPending={create.isPending}
              onSubmit={(values) => create.mutate(values)}
              onCancel={onClose}
            />
          </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
