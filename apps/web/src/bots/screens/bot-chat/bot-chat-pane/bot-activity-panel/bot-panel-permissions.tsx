import {
  ActivityPanelMore,
  ActivityPanelRow,
  ActivityPanelSection,
  ActivityPanelText,
} from '@oppenheimer/design-system-web';
import {
  AlarmClock,
  Bot,
  GitPullRequest,
  Globe,
  ListTodo,
  Mail,
  MessageCircle,
  Send,
  Settings,
  Terminal,
} from '@oppenheimer/design-system-web/icons';
import { useSuspenseBotPermissions } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import type { BotToolGroup } from '@oppenheimer/shared/schemas/bot';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { toolSummaryText } from '../../../../lib/tool-summary';

const GROUP_ICONS: Record<BotToolGroup, ReactNode> = {
  self: <Settings />,
  sessions: <Terminal />,
  plan: <ListTodo />,
  mail: <Mail />,
  whatsapp: <MessageCircle />,
  telegram: <Send />,
  github: <GitPullRequest />,
  automations: <AlarmClock />,
  bots: <Bot />,
  web: <Globe />,
};

/** What the bot may do on its own: its approval level, and how each group of its tools stands. */
export function BotPanelPermissions({ botId }: { botId: string }) {
  const { t } = useTranslation();
  const { data: permissions, error } = useSuspenseBotPermissions(botId);

  return (
    <ActivityPanelSection label={t(`bots.chat.permission.${permissions.preset}.label`)}>
      <ErrorAlert error={error} fallback={t('bots.settings.permissions.loadFailed')} />
      <ActivityPanelText>
        {t(`bots.chat.permission.${permissions.preset}.description`)}
      </ActivityPanelText>
      {permissions.groups.map(({ group, tools }) => (
        <ActivityPanelRow key={group} icon={GROUP_ICONS[group]} note={toolSummaryText(tools, t)}>
          {t(`bots.settings.permissions.groups.${group}`)}
        </ActivityPanelRow>
      ))}
      <ActivityPanelMore
        render={<Link to="/bots/$botId/settings/permissions" params={{ botId }} />}
      >
        {t('bots.chat.panel.changePermissions')}
      </ActivityPanelMore>
    </ActivityPanelSection>
  );
}
