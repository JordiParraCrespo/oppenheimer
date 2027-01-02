import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@oppenheimer/design-system-web';
import { ChevronDown } from '@oppenheimer/design-system-web/icons';
import type { BotToolSetting } from '@oppenheimer/frontend-consumer';
import {
  type SetBotToolDecisionVariables,
  useSetBotToolDecision,
} from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { BOT_TOOL_DECISIONS } from '@oppenheimer/shared/schemas/bot';
import { useTranslation } from 'react-i18next';

/**
 * One tool of a group: its name, what it does, and a menu of what it may do.
 * One the owner set stands on a button, one on its default is quiet text. Allow
 * is not offered for a tool decided call by call, and its row says why.
 */
export function BotPanelTool({ botId, tool }: { botId: string; tool: BotToolSetting }) {
  const { t } = useTranslation();
  const decide = useSetBotToolDecision();
  const pressed = decide.isPending ? decide.variables.decision : 'default';
  const decision = t(
    `bots.settings.permissions.decisions.${pressed === 'default' ? tool.decision : pressed}`,
  );
  const label = t('bots.settings.permissions.decisionFor', { tool: tool.name });

  return (
    <div className="flex flex-col py-1.5">
      <div className="flex items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="font-mono text-xs leading-6 wrap-anywhere text-fg">{tool.name}</span>
          <span className="text-xs text-pretty text-fg-muted">{tool.description}</span>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant={tool.set === null ? 'ghost' : 'secondary'}
                size="xs"
                aria-label={`${label}: ${decision}`}
                disabled={decide.isPending}
              />
            }
          >
            {decision}
            <ChevronDown />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuRadioGroup
              value={tool.set ?? 'default'}
              onValueChange={(next: SetBotToolDecisionVariables['decision']) =>
                decide.mutate({ id: botId, tool: tool.name, decision: next })
              }
            >
              {BOT_TOOL_DECISIONS.map((choice) => {
                const refused = choice === 'allow' && tool.perCallOnly;
                return (
                  <DropdownMenuRadioItem
                    key={choice}
                    value={choice}
                    disabled={refused}
                    description={refused ? t('bots.settings.permissions.perCall') : undefined}
                    closeOnClick
                  >
                    {t(`bots.settings.permissions.decisions.${choice}`)}
                  </DropdownMenuRadioItem>
                );
              })}
              <DropdownMenuRadioItem value="default" closeOnClick>
                {t('bots.settings.permissions.reset')}
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <ErrorAlert
        className="mt-2"
        error={decide.error}
        fallback={t('bots.settings.permissions.saveFailed')}
        onDismiss={() => decide.reset()}
      />
    </div>
  );
}
