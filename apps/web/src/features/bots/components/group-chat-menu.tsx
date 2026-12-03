import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
} from '@oppenheimer/design-system-web';
import { Ellipsis, Pencil, Trash2, Users } from '@oppenheimer/design-system-web/icons';
import { useTranslation } from 'react-i18next';

/** The ellipsis over a group chat: Rename, Edit members, then Delete group chat. Props in, choice out. */
export function GroupChatMenu({
  onRename,
  onEditMembers,
  onDelete,
}: {
  onRename: () => void;
  onEditMembers: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <IconButton aria-label={t('bots.groupChat.room.actions')} size="sm" variant="quiet" />
        }
      >
        <Ellipsis />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-45">
        <DropdownMenuItem onClick={onRename}>
          <Pencil />
          {t('bots.groupChat.room.rename')}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onEditMembers}>
          <Users />
          {t('bots.groupChat.room.editMembers')}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={onDelete}>
          <Trash2 />
          {t('bots.groupChat.room.delete')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
