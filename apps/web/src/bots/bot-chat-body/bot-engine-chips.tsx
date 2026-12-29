import { AgentModelSelect } from '@oppenheimer/design-system-web';
import { botEffort } from '@oppenheimer/frontend-consumer';
import { toEffortStops } from '@oppenheimer/frontend-web';
import type { SessionEffort } from '@oppenheimer/shared/agents';
import type { BotProvider } from '@oppenheimer/shared/schemas/bot';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { botEngineValue, botProviderOptions, providerOfMark } from '../lib/bot-engine';

/**
 * The composer's engine, for a bot: the models of the providers the
 * workspace has set up (`configured`) and of the bot's own, grouped by
 * provider (a pick sets both), and, when the model has a notion of it, how
 * hard it thinks, named on the same button ("GPT-6.2 Sol Low") and set by the
 * slider at the foot of its popup. Each pick is the bot's from then on; the
 * caller saves it. The effort is held here while the popup is open and handed
 * over once, when it closes: each pick is a save, and sliding across the
 * stops would otherwise be a burst of them that the API's rate limit refuses.
 * A model picked in the same popup drops that pending effort: the pick closes
 * the popup, and a second save sent beside the model's would write back the
 * old model with it (the API writes provider, model and effort together).
 */
export function BotEngineChips({
  provider,
  configured,
  model,
  effort,
  disabled,
  onModelChange,
  onEffortChange,
}: {
  provider: BotProvider;
  configured: readonly BotProvider[];
  model: string | null;
  effort: SessionEffort | null;
  disabled?: boolean;
  onModelChange: (next: { provider: BotProvider; model: string | null }) => void;
  onEffortChange: (effort: SessionEffort) => void;
}) {
  const { t } = useTranslation();
  const levels = botEffort(provider, model, effort);
  // The pick while the popover is open, not yet saved.
  const [draft, setDraft] = useState<SessionEffort | null>(null);
  // Set when a model is picked, so the close that follows saves no effort.
  const modelPicked = useRef(false);

  return (
    <AgentModelSelect
      agents={botProviderOptions(configured, provider)}
      value={botEngineValue(provider, model)}
      onValueChange={(next) => {
        const picked = providerOfMark(next.agent);
        // A mark no provider is drawn with is no pick: nothing to save.
        if (!picked) return;
        modelPicked.current = true;
        onModelChange({ provider: picked, model: next.model });
      }}
      effort={
        levels
          ? {
              stops: toEffortStops(levels.levels, {
                none: t('common.launch.effort.none'),
                minimal: t('common.launch.effort.minimal'),
                low: t('common.launch.effort.low'),
                medium: t('common.launch.effort.medium'),
                high: t('common.launch.effort.high'),
                xhigh: t('common.launch.effort.xhigh'),
                max: t('common.launch.effort.max'),
                ultra: t('common.launch.effort.ultra'),
              }),
              value: draft ?? levels.value,
              onValueChange: setDraft,
            }
          : undefined
      }
      onOpenChange={(open) => {
        if (open) return;
        const dropped = modelPicked.current;
        modelPicked.current = false;
        setDraft(null);
        if (!dropped && levels && draft !== null && draft !== levels.value) onEffortChange(draft);
      }}
      disabled={disabled}
      aria-label={t('bots.chat.model')}
      searchPlaceholder={t('bots.chat.searchModels')}
      emptyText={(query) => t('bots.chat.noModel', { query })}
      labels={{
        moreModels: t('common.launch.agent.moreModels'),
        effort: t('common.launch.effort.label'),
        faster: t('common.launch.effort.faster'),
        smarter: t('common.launch.effort.smarter'),
        effortHint: t('common.launch.effort.hint'),
      }}
    />
  );
}
