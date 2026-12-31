import { ActivityPanelRow } from '@oppenheimer/design-system-web';
import { Plus } from '@oppenheimer/design-system-web/icons';
import { useTranslation } from 'react-i18next';
import { NEW_SKILL } from '../../../../lib/document-files';
import { useNewSkillText } from '../hooks/use-new-skill-text';
import { sameSkillText } from '../lib/skill-text';
import { useUnsavedFile } from './hooks/use-unsaved-file';

/** The row that starts a skill, or goes on with one begun here and not saved yet. */
export function BotPanelNewSkill({ botId, onOpen }: { botId: string; onOpen: () => void }) {
  const { t } = useTranslation();
  const unsaved = useUnsavedFile(botId, NEW_SKILL, useNewSkillText(), sameSkillText);
  return (
    <ActivityPanelRow
      opens
      icon={<Plus />}
      note={unsaved ? t('bots.settings.instructions.unsaved') : undefined}
      onClick={onOpen}
    >
      {t('bots.chat.file.skill.new')}
    </ActivityPanelRow>
  );
}
