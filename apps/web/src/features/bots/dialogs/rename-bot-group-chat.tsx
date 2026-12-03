import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@oppenheimer/design-system-web';
import type { BotGroupChatEntity } from '@oppenheimer/frontend-consumer';
import { useUpdateBotGroupChat } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { GroupChatNameForm } from '@/features/bots/forms/group-chat-name-form';

/** Rename a group chat, from its menu. The same name sends nothing. */
export function RenameBotGroupChatDialog({
  room,
  onClose,
}: {
  room: Pick<BotGroupChatEntity, 'id' | 'name'>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const update = useUpdateBotGroupChat({ onSuccess: onClose });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="form" closeLabel={t('common.close')}>
        <DialogHeader>
          <DialogTitle>{t('bots.groupChat.rename.title')}</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <div className="flex flex-col gap-5 pb-7">
            <ErrorAlert error={update.error} fallback={t('bots.groupChat.rename.failed')} />
            <GroupChatNameForm
              name={room.name}
              isPending={update.isPending}
              onSubmit={({ name }) =>
                name === room.name ? onClose() : update.mutate({ id: room.id, input: { name } })
              }
              onCancel={onClose}
            />
          </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
