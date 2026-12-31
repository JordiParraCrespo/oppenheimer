import { useSuspenseBotSkills } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { type SkillFile, skillIdOf } from '../../../../lib/document-files';
import { BotSkillFile } from './bot-skill-file';
import { BotSkillGone } from './bot-skill-gone';

/** One of the bot's skills, or a new one, once they are read. */
export function BotSkillEditor({
  file,
  ...props
}: Omit<ComponentProps<typeof BotSkillFile>, 'skill'> & { file: SkillFile }) {
  const { t } = useTranslation();
  const { data: skills, error } = useSuspenseBotSkills(props.botId);
  const skillId = skillIdOf(file);
  const skill = skills.find((each) => each.id === skillId) ?? null;

  return (
    <>
      <ErrorAlert
        error={error}
        fallback={t('bots.settings.skills.loadFailed')}
        className="m-3 shrink-0"
      />
      {skillId !== null && skill === null ? (
        <BotSkillGone file={file} {...props} />
      ) : (
        <BotSkillFile skill={skill} {...props} />
      )}
    </>
  );
}
