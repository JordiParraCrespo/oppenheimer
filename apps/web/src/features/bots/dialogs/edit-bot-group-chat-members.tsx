import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@oppenheimer/design-system-web';
import type { BotGroupChatEntity } from '@oppenheimer/frontend-consumer';
import { useBots, useUpdateBotGroupChat } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { GroupChatMembersForm } from '@/features/bots/forms/group-chat-members-form';

/**
 * Edit members, from a group chat's menu: who is in the room and in which
 * order they answer. Seeded once from the room as it opened, so a refetch
 * while it is open does not move the reader's picks. A member that would
 * leave while it is answering is refused (`BOTS_056`), said above the form,
 * the room left as it was; the same members in the same order send nothing.
 */
export function EditBotGroupChatMembersDialog({
  room,
  onClose,
}: {
  room: Pick<BotGroupChatEntity, 'id' | 'botIds'>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [opened] = useState(room.botIds);
  const bots = useBots();
  const update = useUpdateBotGroupChat({ onSuccess: onClose });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="form" closeLabel={t('common.close')}>
        <DialogHeader>
          <DialogTitle>{t('bots.groupChat.members.title')}</DialogTitle>
          <DialogDescription>{t('bots.groupChat.members.description')}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <div className="flex flex-col gap-5 pb-7">
            <ErrorAlert error={update.error} fallback={t('bots.groupChat.members.failed')} />
            <GroupChatMembersForm
              botIds={opened}
              bots={bots.data ?? []}
              botsLoading={bots.isPending}
              botsFailed={bots.isError}
              isPending={update.isPending}
              onSubmit={({ botIds }) =>
                botIds.join(',') === opened.join(',')
                  ? onClose()
                  : update.mutate({ id: room.id, input: { botIds } })
              }
              onCancel={onClose}
            />
          </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
