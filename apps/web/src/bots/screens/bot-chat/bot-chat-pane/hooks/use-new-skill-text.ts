import { useTranslation } from 'react-i18next';
import { skillText } from '../lib/skill-text';

/** What a new skill's file opens on: the shape of one, each part to be written over. */
export function useNewSkillText(): string {
  const { t } = useTranslation();
  return skillText({
    name: t('bots.chat.file.skill.template.name'),
    description: t('bots.chat.file.skill.template.description'),
    body: `## ${t('bots.chat.file.skill.template.steps')}\n\n1. `,
  });
}
