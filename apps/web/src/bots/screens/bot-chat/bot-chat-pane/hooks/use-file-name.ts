import { useBotSkills } from '@oppenheimer/frontend-consumer/react';
import { useTranslation } from 'react-i18next';
import {
  BOT_FILE_NAME,
  isSkillFile,
  NEW_SKILL,
  type OpenFile,
  skillIdOf,
} from '../../../../lib/document-files';

/** An open file's name; a skill's is its own, and until it is read only what it is. */
export function useFileName(botId: string, file: OpenFile): string {
  const { t } = useTranslation();
  const { data: skills } = useBotSkills(botId);
  if (!isSkillFile(file)) return BOT_FILE_NAME[file];
  if (file === NEW_SKILL) return t('bots.chat.file.skill.new');
  return (
    skills?.find((skill) => skill.id === skillIdOf(file))?.name ?? t('bots.chat.file.skill.one')
  );
}
