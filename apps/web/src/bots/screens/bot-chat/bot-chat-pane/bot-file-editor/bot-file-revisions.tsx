import { DropdownMenuGroup, DropdownMenuItem } from '@oppenheimer/design-system-web';
import type { BotDocumentRevisionEntity } from '@oppenheimer/frontend-consumer';
import { useSuspenseBotRevisions } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, formatMediumDate, useLocale } from '@oppenheimer/frontend-web';
import type { BotDocumentName } from '@oppenheimer/shared/schemas/bot';
import { useTranslation } from 'react-i18next';

/** The file's revisions in its menu, newest first: a pick opens that one to read. */
export function BotFileRevisions({
  botId,
  botName,
  file,
  onPick,
}: {
  botId: string;
  botName: string;
  file: BotDocumentName;
  /** Null for the newest, which is the file itself. */
  onPick: (revision: BotDocumentRevisionEntity | null) => void;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const { revisions, hasMore, loadMore, loadingMore, moreError, error } = useSuspenseBotRevisions(
    botId,
    file,
  );

  return (
    <DropdownMenuGroup>
      <ErrorAlert error={error} fallback={t('bots.settings.instructions.historyFailed')} />
      {revisions.map((revision, index) => (
        <DropdownMenuItem key={revision.id} onClick={() => onPick(index === 0 ? null : revision)}>
          <span className="flex-1">
            {index === 0
              ? t('bots.chat.file.now')
              : t('bots.chat.file.revision', { revision: revision.revision })}
          </span>
          <span className="ml-4 text-fg-muted text-sm">
            {t('bots.chat.file.by', {
              who: revision.author === 'user' ? t('bots.settings.instructions.you') : botName,
              when: formatMediumDate(revision.createdAt, locale),
            })}
          </span>
        </DropdownMenuItem>
      ))}
      <ErrorAlert error={moreError} fallback={t('bots.settings.instructions.olderFailed')} />
      {hasMore ? (
        <DropdownMenuItem closeOnClick={false} disabled={loadingMore} onClick={loadMore}>
          {loadingMore
            ? t('bots.settings.instructions.loadingOlder')
            : t('bots.settings.instructions.loadOlder')}
        </DropdownMenuItem>
      ) : null}
    </DropdownMenuGroup>
  );
}
