import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
} from '@oppenheimer/design-system-web';
import { Copy, Ellipsis, Settings2, Trash2 } from '@oppenheimer/design-system-web/icons';
import { useTranslation } from 'react-i18next';

/**
 * The ellipsis at the top of a bot's panel or its settings: Settings where there is
 * somewhere to go, Duplicate, then Delete bot. Props in, choice out.
 */
export function BotActionsMenu({
  onSettings,
  onDuplicate,
  onDelete,
  align = 'end',
  size = 'sm',
}: {
  /** Left out on the settings themselves. */
  onSettings?: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  /** The side of the button its menu lines up with: `start` where it stands at the left. */
  align?: 'start' | 'end';
  /** `md` over the panel, whose corners stand alone. */
  size?: 'sm' | 'md';
}) {
  const { t } = useTranslation();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<IconButton aria-label={t('bots.chat.actions')} size={size} variant="quiet" />}
      >
        <Ellipsis className={size === 'md' ? 'size-4.5' : undefined} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="min-w-45">
        {onSettings ? (
          <DropdownMenuItem onClick={onSettings}>
            <Settings2 />
            {t('bots.chat.settings')}
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem onClick={onDuplicate}>
          <Copy />
          {t('bots.chat.duplicate')}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={onDelete}>
          <Trash2 />
          {t('bots.chat.delete')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
