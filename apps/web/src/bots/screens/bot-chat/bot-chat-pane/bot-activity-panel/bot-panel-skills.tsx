import {
  ActivityPanelMore,
  ActivityPanelSection,
  ActivityPanelText,
} from '@oppenheimer/design-system-web';
import { skillsInUse } from '@oppenheimer/frontend-consumer';
import { useSuspenseBotSkills } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { NEW_SKILL, type OpenFile, skillFile } from '../../../../lib/document-files';
import { BotPanelNewSkill } from './bot-panel-new-skill';
import { BotPanelSkill } from './bot-panel-skill';

/**
 * The bot's own skills in use, by name, each a file that opens beside the chat,
 * then a new one. An archived one stays while it holds changes nobody saved, as
 * no other place would show them. The other archived and the built-in ones are the skills page's.
 */
export function BotPanelSkills({
  botId,
  onOpenFile,
}: {
  botId: string;
  onOpenFile: (file: OpenFile) => void;
}) {
  const { t } = useTranslation();
  const { data, error } = useSuspenseBotSkills(botId);

  return (
    <ActivityPanelSection label={t('bots.settings.skills.title')}>
      <ErrorAlert error={error} fallback={t('bots.settings.skills.loadFailed')} />
      {skillsInUse(data).length === 0 ? (
        <ActivityPanelText>
          {t(data.length > 0 ? 'bots.chat.panel.allArchived' : 'bots.chat.panel.noSkills')}
        </ActivityPanelText>
      ) : null}
      {data.map((skill) => (
        <BotPanelSkill
          key={skill.id}
          botId={botId}
          skill={skill}
          onOpen={() => onOpenFile(skillFile(skill.id))}
        />
      ))}
      <BotPanelNewSkill botId={botId} onOpen={() => onOpenFile(NEW_SKILL)} />
      <ActivityPanelMore render={<Link to="/bots/$botId/settings/skills" params={{ botId }} />}>
        {t('bots.chat.panel.otherSkills')}
      </ActivityPanelMore>
    </ActivityPanelSection>
  );
}
