import { Button, FileEditorNote, FileEditorPaper } from '@oppenheimer/design-system-web';
import { History } from '@oppenheimer/design-system-web/icons';
import type { BotDocumentRevisionEntity } from '@oppenheimer/frontend-consumer';
import { useRevertBotDocument } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, formatDateTime, useLocale } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { DOCUMENT_FILE } from '../../../../lib/document-files';
import { MarkdownPaper } from './markdown-paper';

const nothing = () => {};

/**
 * An earlier revision, to read: who wrote it and when, over its text. Revert
 * writes it as the next revision, so nothing is lost; while the file has
 * changes that are not saved it is off, and says why.
 */
export function BotRevisionPaper({
  botId,
  botName,
  revision,
  dirty,
  onBack,
}: {
  botId: string;
  botName: string;
  revision: BotDocumentRevisionEntity;
  dirty: boolean;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const revert = useRevertBotDocument();

  return (
    <FileEditorPaper>
      <FileEditorNote
        icon={<History aria-hidden />}
        title={t('bots.chat.file.revision', { revision: revision.revision })}
        action={
          <>
            <Button
              size="sm"
              variant="secondary"
              disabled={dirty}
              pending={revert.isPending}
              pendingLabel={t('bots.settings.instructions.reverting')}
              onClick={() =>
                revert.mutate(
                  { id: botId, name: revision.name, revision: revision.revision },
                  { onSuccess: onBack },
                )
              }
            >
              {t('bots.chat.file.revert')}
            </Button>
            <Button size="sm" variant="ghost" onClick={onBack}>
              {t('bots.chat.file.back')}
            </Button>
          </>
        }
      >
        {t('bots.chat.file.by', {
          who: revision.author === 'user' ? t('bots.settings.instructions.you') : botName,
          when: formatDateTime(revision.createdAt, locale),
        })}
        {dirty ? <span className="block">{t('bots.chat.file.revertDirty')}</span> : null}
      </FileEditorNote>
      <ErrorAlert
        error={revert.error}
        fallback={t('bots.settings.instructions.revertFailed')}
        onDismiss={() => revert.reset()}
        className="mb-4"
      />
      <MarkdownPaper
        content={revision.content}
        windowsLines={false}
        label={DOCUMENT_FILE[revision.name]}
        placeholder={t('bots.settings.instructions.placeholder', {
          file: DOCUMENT_FILE[revision.name],
        })}
        readOnly
        onChange={nothing}
        onSave={nothing}
        onView={nothing}
      />
    </FileEditorPaper>
  );
}
