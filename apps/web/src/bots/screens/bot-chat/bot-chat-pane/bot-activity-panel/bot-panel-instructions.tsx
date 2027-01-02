import { ActivityPanelRow } from '@oppenheimer/design-system-web';
import { FileText } from '@oppenheimer/design-system-web/icons';
import type { BotDocumentEntity } from '@oppenheimer/frontend-consumer';
import { useTranslation } from 'react-i18next';
import { DOCUMENT_FILE } from '../../../../lib/document-files';
import { useUnsavedFile } from './hooks/use-unsaved-file';

/** The rules' row: their revision, or that they hold changes nobody saved yet. */
export function BotPanelInstructions({
  botId,
  document,
  onOpen,
}: {
  botId: string;
  document: BotDocumentEntity;
  onOpen: () => void;
}) {
  const { t } = useTranslation();
  const unsaved = useUnsavedFile(botId, document.name, document.content);

  return (
    <ActivityPanelRow
      opens
      icon={<FileText />}
      note={
        unsaved
          ? t('bots.settings.instructions.unsaved')
          : t('bots.chat.file.instructionsNote', { revision: document.revision })
      }
      onClick={onOpen}
    >
      {DOCUMENT_FILE.instructions}
    </ActivityPanelRow>
  );
}
