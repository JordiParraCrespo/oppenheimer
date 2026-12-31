import { Callout, FileEditorPaper } from '@oppenheimer/design-system-web';
import { useStoredText } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import type { SkillFile } from '../../../../lib/document-files';
import { BotFileBar } from '../bot-file-bar';
import { fileDraftId, fileDrafts, readFileDraft } from '../lib/file-drafts';
import type { BotFilePane } from './bot-file-head';
import { MarkdownPaper } from './markdown-paper';

const nothing = () => {};

/** A skill deleted elsewhere while its file was open. What was typed in it can still be read and copied. */
export function BotSkillGone({
  botId,
  botName,
  file,
  sidebarToggle,
  onClose,
}: BotFilePane & { botId: string; botName: string; file: SkillFile }) {
  const { t } = useTranslation();
  const draft = readFileDraft(useStoredText(fileDrafts, fileDraftId(botId, file)));

  return (
    <>
      <BotFileBar botId={botId} file={file} sidebarToggle={sidebarToggle} onClose={onClose} />
      <Callout tone="danger" role="alert" className="m-3 shrink-0">
        {t(draft ? 'bots.chat.file.skill.goneWithDraft' : 'bots.chat.file.skill.gone', {
          name: botName,
        })}
      </Callout>
      {draft ? (
        <FileEditorPaper>
          <MarkdownPaper
            content={draft.content}
            windowsLines={false}
            label={t('bots.chat.file.skill.one')}
            placeholder=""
            readOnly
            onChange={nothing}
            onSave={nothing}
            onView={nothing}
          />
        </FileEditorPaper>
      ) : null}
    </>
  );
}
