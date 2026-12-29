import {
  ActivityPanelMore,
  ActivityPanelRow,
  ActivityPanelSection,
  ActivityPanelText,
} from '@oppenheimer/design-system-web';
import { SquareSlash } from '@oppenheimer/design-system-web/icons';
import { useSuspenseBotSkills } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

/** The skills drawn; the rest are on the skills page. */
const SHOWN = 6;

/** The bot's own skills in use, by name; the archived ones are the skills page's. */
export function BotPanelSkills({ botId }: { botId: string }) {
  const { t } = useTranslation();
  const { data, error } = useSuspenseBotSkills(botId);
  const skills = data.filter((skill) => !skill.archived);

  return (
    <ActivityPanelSection label={t('bots.chat.panel.skills', { count: skills.length })}>
      <ErrorAlert error={error} fallback={t('bots.settings.skills.loadFailed')} />
      {skills.length === 0 ? (
        <ActivityPanelText>{t('bots.chat.panel.noSkills')}</ActivityPanelText>
      ) : (
        skills.slice(0, SHOWN).map((skill) => (
          <ActivityPanelRow key={skill.id} icon={<SquareSlash />} note={skill.description}>
            {skill.command}
          </ActivityPanelRow>
        ))
      )}
      <ActivityPanelMore render={<Link to="/bots/$botId/settings/skills" params={{ botId }} />}>
        {t('bots.chat.panel.openSkills')}
      </ActivityPanelMore>
    </ActivityPanelSection>
  );
}
