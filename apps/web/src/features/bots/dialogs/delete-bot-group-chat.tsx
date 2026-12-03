import type { BotGroupChatEntity } from '@oppenheimer/frontend-consumer';
import { useDeleteBotGroupChat } from '@oppenheimer/frontend-consumer/react';
import { ConfirmDialog, notifySuccess } from '@oppenheimer/frontend-web';
import { useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

/**
 * Delete a group chat, from its menu: its lines and every member's
 * conversation in it, for good; the bots stay. The reader lands on the
 * Employees list, the room's page gone, and the toast says which went. While
 * a member is answering the API refuses (`BOTS_056`): said here, the room kept.
 */
export function DeleteBotGroupChatDialog({
  room,
  onClose,
}: {
  room: Pick<BotGroupChatEntity, 'id' | 'name'>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const remove = useDeleteBotGroupChat({
    onSuccess: () => {
      onClose();
      notifySuccess('groupChatDeleted', { name: room.name });
      void navigate({ to: '/bots' });
    },
  });

  return (
    <ConfirmDialog
      title={t('bots.groupChat.delete.title', { name: room.name })}
      description={t('bots.groupChat.delete.description')}
      confirmLabel={t('bots.groupChat.delete.confirm')}
      pendingLabel={t('bots.groupChat.delete.pending')}
      pending={remove.isPending}
      error={remove.error}
      errorFallback={t('bots.groupChat.delete.failed')}
      onClose={onClose}
      onConfirm={() => remove.mutate(room.id)}
    />
  );
}
