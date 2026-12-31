import { useSuspenseBotDocuments } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import type { BotDocumentName } from '@oppenheimer/shared/schemas/bot';
import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { BotFileBody } from './bot-file-body';

/** One of the bot's files, open beside its chat. Each file is an editor of its own. */
export function BotFileEditor({
  file,
  ...body
}: Omit<ComponentProps<typeof BotFileBody>, 'document'> & { file: BotDocumentName }) {
  const { t } = useTranslation();
  const { data: documents, error } = useSuspenseBotDocuments(body.botId);
  const document = documents.find((row) => row.name === file);

  return (
    <>
      <ErrorAlert
        error={error}
        fallback={t('bots.chat.file.loadFailed')}
        className="m-3 shrink-0"
      />
      {document ? <BotFileBody key={file} document={document} {...body} /> : null}
    </>
  );
}
