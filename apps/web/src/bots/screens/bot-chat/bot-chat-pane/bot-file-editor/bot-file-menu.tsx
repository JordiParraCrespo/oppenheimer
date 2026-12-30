import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
  Skeleton,
} from '@oppenheimer/design-system-web';
import { Ellipsis } from '@oppenheimer/design-system-web/icons';
import { QueryState } from '@oppenheimer/frontend-web';
import type { ReactNode, Ref } from 'react';
import { useTranslation } from 'react-i18next';

/** What else can be done with the file: give up what was typed, and read an earlier revision. */
export function BotFileMenu({
  trigger,
  onDiscard,
  children,
}: {
  trigger: Ref<HTMLButtonElement>;
  /** Absent while there is nothing to give up, or no way to. */
  onDiscard?: () => void;
  /** The file's revisions. */
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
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
            <DropdownMenuSeparator />
          </>
        ) : null}
        <DropdownMenuGroup>
          <DropdownMenuLabel>{t('bots.chat.file.revisions')}</DropdownMenuLabel>
        </DropdownMenuGroup>
        <QueryState>
          <QueryState.Pending>
            <Skeleton shape="sm" className="m-2.5 h-3 w-40" />
          </QueryState.Pending>
          <QueryState.Error fallback={t('bots.settings.instructions.historyFailed')} />
          <QueryState.Data>{children}</QueryState.Data>
        </QueryState>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
