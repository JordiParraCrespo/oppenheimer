import { useSuspenseBotDocuments } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { BOT_DOCUMENT_NAMES, type BotDocumentName } from '@oppenheimer/shared/schemas/bot';
import { useTranslation } from 'react-i18next';
import { BotPanelFile } from './bot-panel-file';

/** The files that say who the bot is and what it follows: a press opens one beside the chat. */
export function BotPanelFiles({
  botId,
  onOpenFile,
}: {
  botId: string;
  onOpenFile: (file: BotDocumentName) => void;
}) {
  const { t } = useTranslation();
  const { data: documents, error } = useSuspenseBotDocuments(botId);
  const inOrder = BOT_DOCUMENT_NAMES.flatMap((name) =>
    documents.filter((row) => row.name === name),
  );

  return (
    <>
      <ErrorAlert error={error} fallback={t('bots.chat.file.loadFailed')} />
      {inOrder.map((document) => (
        <BotPanelFile
          key={document.name}
          botId={botId}
          document={document}
          onOpen={() => onOpenFile(document.name)}
        />
      ))}
    </>
  );
}
