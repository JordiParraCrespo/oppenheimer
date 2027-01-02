import {
  ActivityPanelChoice,
  Button,
  SegmentedControl,
  SegmentedControlItem,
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
import type { BotToolGroupTools } from '@oppenheimer/frontend-consumer';
import { useSetBotToolGroupDecision } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import {
  BOT_TOOL_DECISIONS,
  type BotPermission,
  type BotToolChoice,
  type BotToolDecision,
  type BotToolGroup,
} from '@oppenheimer/shared/schemas/bot';
import { type ReactNode, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { BotPanelTool } from './bot-panel-tool';
import { toolGroupNote } from './lib/tool-group-note';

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

/**
 * One group of tools: Allow, Ask or Off for all of it, and folded under its
 * name each tool, which can stand apart from the rest. A choice shows as soon
 * as it is pressed; one of the three is lit only while it is true of them all.
 * Lit by the approval level alone, it can be pressed to make it the owner's.
 */
export function BotPanelToolGroup({
  botId,
  preset,
  setting,
}: {
  botId: string;
  preset: BotPermission;
  setting: BotToolGroupTools;
}) {
  const { t } = useTranslation();
  const name = useRef<HTMLButtonElement>(null);
  const decide = useSetBotToolGroupDecision({
    // The button that put them back is gone with what was set.
    onSuccess: (_view, { decision }) => decision === 'default' && name.current?.focus(),
  });
  const choose = (decision: BotToolChoice) => decide.mutate({ id: botId, group, decision });
  const { group, tools } = setting;
  const pressed = decide.isPending ? decide.variables.decision : 'default';
  const decision = pressed === 'default' ? setting.decision : pressed;
  const byDefault = setting.set === null && setting.decision !== null;
  // The API can be newer than an open tab: a group it does not know keeps the API's word.
  const known = Object.hasOwn(GROUP_ICONS, group);
  const label = known ? t(`bots.settings.permissions.groups.${group}`) : group;
  const setByOwner = tools.some((tool) => tool.set !== null);

  return (
    <ActivityPanelChoice
      icon={known ? GROUP_ICONS[group] : <Settings />}
      label={label}
      triggerRef={name}
      summary={decide.isPending ? undefined : toolGroupNote(decision, setting, preset, t)}
      control={
        <>
          <SegmentedControl
            size="md"
            tone="strong"
            className="w-full"
            aria-label={t('bots.settings.permissions.decisionFor', { tool: label })}
            value={decision ?? ''}
            onValueChange={(next) => choose(next as BotToolDecision)}
            onRepeat={() => byDefault && decision && !decide.isPending && choose(decision)}
          >
            {BOT_TOOL_DECISIONS.map((choice) => (
              <SegmentedControlItem key={choice} value={choice} className="flex-1 justify-center">
                {t(`bots.settings.permissions.decisions.${choice}`)}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
          <ErrorAlert
            className="mt-2"
            error={decide.error}
            fallback={t('bots.settings.permissions.saveFailed')}
            onDismiss={() => decide.reset()}
          />
        </>
      }
    >
      {tools.map((tool) => (
        <BotPanelTool key={tool.name} botId={botId} tool={tool} />
      ))}
      {setByOwner ? (
        <Button
          variant="ghost"
          size="sm"
          className="mt-1 self-center"
          pending={decide.isPending && pressed === 'default'}
          disabled={decide.isPending}
          onClick={() => choose('default')}
        >
          {t('bots.chat.panel.toolsDefault')}
        </Button>
      ) : null}
    </ActivityPanelChoice>
  );
}
