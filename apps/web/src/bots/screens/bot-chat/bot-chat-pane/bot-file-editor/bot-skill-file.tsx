import { Callout, FileEditorPaper } from '@oppenheimer/design-system-web';
import type { BotSkillEntity } from '@oppenheimer/frontend-consumer';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DeleteBotSkillDialog } from '../../../../dialogs/delete-bot-skill';
import { NEW_SKILL, skillFile } from '../../../../lib/document-files';
import { useNewSkillText } from '../hooks/use-new-skill-text';
import { fileDraftId, fileDrafts } from '../lib/file-drafts';
import { BotFileHead, type BotFilePane } from './bot-file-head';
import { BotFileMenu } from './bot-file-menu';
import { BotSaveRefused } from './bot-save-refused';
import { BotSkillMenu } from './bot-skill-menu';
import { BotSkillNote } from './bot-skill-note';
import { useSkillCare } from './hooks/use-skill-care';
import { useSkillDraft } from './hooks/use-skill-draft';
import { useSkillProblemText } from './hooks/use-skill-problem-text';
import { useTextView } from './hooks/use-text-view';
import { MarkdownPaper } from './markdown-paper';
import { MarkdownToolbar } from './markdown-toolbar';

/**
 * A skill as a file: its name and what it is for on top, then its steps. Who
 * runs it, whether tidying may touch it, archiving and deleting are in its
 * menu, since they are not part of the text.
 */
export function BotSkillFile({
  botId,
  botName,
  skill,
  onSkillAdded,
  ...pane
}: BotFilePane & {
  botId: string;
  botName: string;
  /** Null for a new one. */
  skill: BotSkillEntity | null;
  onSkillAdded: (skillId: string) => void;
}) {
  const { t } = useTranslation();
  const template = useNewSkillText();
  const draft = useSkillDraft({ botId, skill, template, onAdded: onSkillAdded });
  const problem = useSkillProblemText(draft.problem);
  const text = useTextView(draft);
  const care = useSkillCare(botId, skill);
  const menu = useRef<HTMLButtonElement>(null);
  const [deleting, setDeleting] = useState(false);
  const file = skill ? skillFile(skill.id) : NEW_SKILL;
  const name = skill?.name ?? t('bots.chat.file.skill.new');
  const saved = skill
    ? t('bots.settings.instructions.saved', { revision: draft.revision })
    : t('bots.chat.file.skill.notSaved');
  const state = draft.dirty ? t('bots.settings.instructions.unsaved') : saved;

  return (
    <>
      <BotFileHead
        botId={botId}
        file={file}
        pane={pane}
        state={care.archiving ? t('bots.chat.file.skill.archiving') : state}
        canSave={draft.canSave}
        saving={draft.saving}
        onSave={draft.save}
      >
        <BotFileMenu trigger={menu} onDiscard={text.discard}>
          {skill ? (
            <BotSkillMenu
              archived={skill.archived}
              botName={botName}
              care={care}
              unsaved={draft.dirty}
              onDelete={() => setDeleting(true)}
            />
          ) : null}
        </BotFileMenu>
      </BotFileHead>
      <MarkdownToolbar disabled={!text.ready} onStyle={text.style} />
      <BotSaveRefused
        draft={draft}
        name={name}
        fallback={t('bots.settings.skills.dialog.saveFailed')}
      />
      {problem ? (
        <Callout tone="danger" role="alert" className="m-3 shrink-0">
          {problem}
        </Callout>
      ) : null}
      <ErrorAlert
        error={care.error}
        fallback={t('bots.settings.skills.updateFailed')}
        onDismiss={care.dismissError}
        className="m-3 shrink-0"
      />
      <FileEditorPaper>
        <BotSkillNote
          skill={skill}
          botName={botName}
          restoring={care.restoring}
          onRestore={() => {
            const pressed = document.activeElement;
            care.change({ archived: false }, () => {
              // What was pressed goes with the note, or is about to; whoever types meanwhile is left alone.
              const now = document.activeElement;
              if (now === document.body || now === pressed) menu.current?.focus();
            });
          }}
        />
        <MarkdownPaper
          key={draft.opened}
          content={draft.content}
          windowsLines={false}
          label={name}
          placeholder={t('bots.chat.file.skill.empty')}
          readOnly={false}
          onChange={draft.write}
          onSave={draft.save}
          onView={text.setView}
        />
      </FileEditorPaper>
      {deleting && skill ? (
        <DeleteBotSkillDialog
          botId={botId}
          skill={skill}
          onDeleted={() => {
            fileDrafts.write(fileDraftId(botId, file), '');
            pane.onClose();
          }}
          onClose={() => setDeleting(false)}
        />
      ) : null}
    </>
  );
}
