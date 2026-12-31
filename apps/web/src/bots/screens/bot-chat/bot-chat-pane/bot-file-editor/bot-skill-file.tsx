import { Alert, AlertAction, AlertDescription, Button } from '@oppenheimer/design-system-web';
import type { BotSkillEntity } from '@oppenheimer/frontend-consumer';
import { useUpdateBotSkill } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DeleteBotSkillDialog } from '../../../../dialogs/delete-bot-skill';
import { NEW_SKILL, skillFile } from '../../../../lib/document-files';
import { useNewSkillText } from '../hooks/use-new-skill-text';
import { fileDraftId, fileDrafts } from '../lib/file-drafts';
import type { BotFilePane } from './bot-file-head';
import { BotSkillMenu } from './bot-skill-menu';
import { BotTextFile } from './bot-text-file';
import { useSkillDraft } from './hooks/use-skill-draft';
import { useSkillProblemText } from './hooks/use-skill-problem-text';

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
  const update = useUpdateBotSkill();
  const [deleting, setDeleting] = useState(false);
  const name = skill?.name ?? t('bots.chat.file.skill.new');

  return (
    <>
      <BotTextFile
        botId={botId}
        file={skill ? skillFile(skill.id) : NEW_SKILL}
        name={name}
        about={t('bots.chat.file.about.skill', { name: botName })}
        placeholder={t('bots.settings.instructions.placeholder', { file: name })}
        draft={draft}
        savedState={
          skill
            ? t('bots.settings.instructions.saved', { revision: draft.revision })
            : t('bots.chat.file.skill.notSaved')
        }
        saveFailed={t('bots.settings.skills.dialog.saveFailed')}
        canSave={draft.dirty}
        onSave={draft.save}
        problem={problem}
        notice={
          <>
            <ErrorAlert
              error={update.error}
              fallback={t('bots.settings.skills.updateFailed')}
              onDismiss={update.reset}
              className="m-3 shrink-0"
            />
            {skill?.archived ? (
              <Alert className="m-3 shrink-0">
                <AlertDescription>
                  {t('bots.chat.file.skill.archived', { name: botName })}
                </AlertDescription>
                <AlertAction>
                  <Button
                    variant="secondary"
                    size="sm"
                    pending={update.isPending}
                    pendingLabel={t('bots.settings.skills.archived.restoring')}
                    onClick={() => update.mutate({ id: botId, skillId: skill.id, archived: false })}
                  >
                    {t('bots.settings.skills.archived.restore')}
                  </Button>
                </AlertAction>
              </Alert>
            ) : null}
          </>
        }
        menu={
          skill ? (
            <BotSkillMenu
              skill={skill}
              botName={botName}
              busy={update.isPending}
              onChange={(change) => update.mutate({ id: botId, skillId: skill.id, ...change })}
              onDelete={() => setDeleting(true)}
            />
          ) : null
        }
        pane={pane}
      />
      {deleting && skill ? (
        <DeleteBotSkillDialog
          botId={botId}
          skill={skill}
          onDeleted={() => {
            fileDrafts.write(fileDraftId(botId, skillFile(skill.id)), '');
            pane.onClose();
          }}
          onClose={() => setDeleting(false)}
        />
      ) : null}
    </>
  );
}
