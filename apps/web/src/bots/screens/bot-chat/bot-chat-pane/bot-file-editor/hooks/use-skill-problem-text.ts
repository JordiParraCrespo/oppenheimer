import { useTranslation } from 'react-i18next';
import type { SkillProblem } from '../../lib/skill-text';

/** What to mend in a skill's file before it can be saved, in words. */
export function useSkillProblemText(problem: SkillProblem | null): string | null {
  const { t } = useTranslation();
  if (!problem) return null;
  switch (problem.is) {
    case 'missing':
      return t(`bots.chat.file.skill.missing.${problem.part}`);
    case 'reserved':
      return t('bots.chat.file.skill.reserved', { name: problem.name });
    case 'tooLong':
      return t(`bots.chat.file.skill.tooLong.${problem.part}`, { count: problem.count });
  }
}
