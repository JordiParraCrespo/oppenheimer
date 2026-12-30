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
import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { BotFileRevisions } from './bot-file-revisions';

/** What else can be done with the file: give up what was typed, and read an earlier revision. */
export function BotFileMenu({
  dirty,
  onDiscard,
  ...revisions
}: ComponentProps<typeof BotFileRevisions> & { dirty: boolean; onDiscard: () => void }) {
  const { t } = useTranslation();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <IconButton
            variant="quiet"
            aria-label={t('bots.chat.file.more')}
            title={t('bots.chat.file.more')}
          />
        }
      >
        <Ellipsis className="size-4.5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        {dirty ? (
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
          <QueryState.Data>
            <BotFileRevisions {...revisions} />
          </QueryState.Data>
        </QueryState>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
