import { ActivityPanelRow, ActivityPanelSection } from '@oppenheimer/design-system-web';
import { FileText } from '@oppenheimer/design-system-web/icons';
import { useSuspenseBotDocumentsAndMemory } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { BOT_DOCUMENT_NAMES, type BotDocumentName } from '@oppenheimer/shared/schemas/bot';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { MEMORY_FILE } from '../../../../lib/document-files';
import { BotPanelFile } from './bot-panel-file';

/** What makes the bot who it is, as files: a press opens one beside the chat. Its memory still opens on its own page. */
export function BotPanelFiles({
  botId,
  onOpenFile,
}: {
  botId: string;
  onOpenFile: (file: BotDocumentName) => void;
}) {
  const { t } = useTranslation();
  const { documents, facts, error } = useSuspenseBotDocumentsAndMemory(botId);
  const inOrder = BOT_DOCUMENT_NAMES.flatMap((name) =>
    documents.filter((row) => row.name === name),
  );

  return (
    <ActivityPanelSection label={t('bots.chat.file.title')}>
      <ErrorAlert error={error} fallback={t('bots.chat.file.loadFailed')} />
      {inOrder.map((document) => (
        <BotPanelFile
          key={document.name}
          botId={botId}
          document={document}
          onOpen={() => onOpenFile(document.name)}
        />
      ))}
      <ActivityPanelRow
        opens
        icon={<FileText />}
        note={t('bots.chat.file.facts', { count: facts.length })}
        render={<Link to="/bots/$botId/settings/memory" params={{ botId }} />}
      >
        {MEMORY_FILE}
      </ActivityPanelRow>
    </ActivityPanelSection>
  );
}
