import { ActivityPanelRow } from '@oppenheimer/design-system-web';
import { SquareSlash } from '@oppenheimer/design-system-web/icons';
import type { BotSkillEntity } from '@oppenheimer/frontend-consumer';
import { useTranslation } from 'react-i18next';
import { skillFile } from '../../../../lib/document-files';
import { sameSkillText, skillText } from '../lib/skill-text';
import { useUnsavedFile } from './hooks/use-unsaved-file';

/**
 * A skill's row: what it is for, or that it holds changes nobody saved yet. An
 * archived one is there only for those.
 */
export function BotPanelSkill({
  botId,
  skill,
  onOpen,
}: {
  botId: string;
  skill: BotSkillEntity;
  onOpen: () => void;
}) {
  const { t } = useTranslation();
  const unsaved = useUnsavedFile(botId, skillFile(skill.id), skillText(skill), sameSkillText);
  if (skill.archived && !unsaved) return null;
  return (
    <ActivityPanelRow
      opens
      icon={<SquareSlash />}
      note={unsaved ? t('bots.settings.instructions.unsaved') : skill.description}
      onClick={onOpen}
    >
      {skill.name}
    </ActivityPanelRow>
  );
}
