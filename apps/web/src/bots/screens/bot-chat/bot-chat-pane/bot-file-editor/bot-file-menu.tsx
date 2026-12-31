import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
} from '@oppenheimer/design-system-web';
import { Ellipsis } from '@oppenheimer/design-system-web/icons';
import type { ReactNode, Ref } from 'react';
import { useTranslation } from 'react-i18next';

/** What else can be done with the file: give up what was typed, then what is the file's own. */
export function BotFileMenu({
  trigger,
  onDiscard,
  children,
}: {
  trigger: Ref<HTMLButtonElement>;
  /** Absent while there is nothing to give up, or no way to. */
  onDiscard?: () => void;
  /** What the file has of its own; nothing for one nobody saved yet. */
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={!onDiscard && !children}
        render={
          <IconButton
            ref={trigger}
            variant="quiet"
            aria-label={t('bots.chat.file.more')}
            title={t('bots.chat.file.more')}
          />
        }
      >
        <Ellipsis className="size-4.5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        {onDiscard ? (
          <>
            <DropdownMenuItem onClick={onDiscard}>{t('bots.chat.file.discard')}</DropdownMenuItem>
            {children ? <DropdownMenuSeparator /> : null}
          </>
        ) : null}
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
