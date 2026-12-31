import type { BotSkillEntity } from '@oppenheimer/frontend-consumer';
import { useBotSkillSave, useReloadBotSkills } from '@oppenheimer/frontend-consumer/react';
import { useState } from 'react';
import { NEW_SKILL, skillFile } from '../../../../../lib/document-files';
import { fileDraftId } from '../../lib/file-drafts';
import {
  changedWords,
  readSkillText,
  sameSkillText,
  skillText,
  skillTextProblem,
} from '../../lib/skill-text';
import { useFileDraft } from './use-file-draft';

/**
 * The draft of a skill's file. A skill nobody saved yet starts from `template`,
 * and once saved is a file of its own: `onAdded` opens that one, with what was
 * typed since. What is missing is said once a save was asked for, and until it
 * is mended.
 */
export function useSkillDraft({
  botId,
  skill,
  template,
  onAdded,
}: {
  botId: string;
  /** Null for a new one. */
  skill: BotSkillEntity | null;
  template: string;
  onAdded: (skillId: string) => void;
}) {
  const { save, saving } = useBotSkillSave(botId, skill?.id ?? null);
  const reload = useReloadBotSkills();
  const [asked, setAsked] = useState(false);

  const saveWords = (content: string, base: number) => {
    if (skill) {
      const change = { ...changedWords(content, skill), baseRevision: base };
      return save.mutateAsync({ skillId: skill.id, change });
    }
    const { name, description, body } = readSkillText(content);
    return save.mutateAsync({ skillId: null, skill: { name, description, body } });
  };

  const draft = useFileDraft({
    id: fileDraftId(botId, skill ? skillFile(skill.id) : NEW_SKILL),
    read: skill
      ? { content: skillText(skill), revision: skill.revision }
      : { content: template, revision: 0 },
    same: sameSkillText,
    saving,
    error: save.error,
    dismissError: save.reset,
    send: async ({ content, base }) => {
      const saved = await saveWords(content, base);
      const file = { content: skillText(saved), revision: saved.revision };
      if (skill) return { file };
      const id = fileDraftId(botId, skillFile(saved.id));
      return { file, moved: { id, open: () => onAdded(saved.id) } };
    },
    readAgain: () => reload(botId),
  });

  const problem = skillTextProblem(draft.content, { saved: skill, template });
  // Taken back or saved: the next change starts without a complaint.
  if (asked && skill && !draft.dirty) setAsked(false);

  return {
    ...draft,
    /** A new one that says nothing yet can be asked for too: the answer is what to write. */
    canSave: draft.dirty || !skill,
    problem: asked ? problem : null,
    dismissError: () => {
      setAsked(false);
      draft.dismissError();
    },
    save: () => {
      setAsked(problem !== null);
      if (!problem) draft.save();
    },
  };
}
