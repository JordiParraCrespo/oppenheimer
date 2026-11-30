import { AgentModelSelect, type AgentOption, type Engine } from '@oppenheimer/design-system-web';
import type { SessionEffort } from '@oppenheimer/shared/agents';
import { useTranslation } from 'react-i18next';
import { type EffortChoice, toEffortStops } from '../lib/effort';

/**
 * The composer's engine button: the agent, its model and how hard it
 * thinks, as one button so the foot row stays one line. Its popup has a tab
 * per agent and one of Favourites, the models the reader starred, from any
 * agent; picking a model picks its agent, so the pair is always valid. An
 * agent with no listed models, the plain terminal, is one row. The list is
 * the shared catalog's (`lib/session-options.ts`). Whether this host has
 * the agent on `PATH` is a hint, never a gate, so no row is disabled.
 *
 * `effort` is the draft's choice for the current model (`effortChoiceFor`);
 * a model with no notion of effort passes null, and the popup has no
 * slider. This is the one place that knows the effort levels' and the
 * favourites' words.
 */
export function AgentSelect({
  agents,
  value,
  onValueChange,
  favourites,
  onFavouritesChange,
  effort,
  onEffortChange,
  onConfigure,
  disabled,
}: {
  agents: AgentOption[];
  value: Engine;
  onValueChange: (value: Engine) => void;
  favourites: readonly string[];
  onFavouritesChange: (favourites: string[]) => void;
  /** The current model's levels and the one shown; none for a model without effort. */
  effort: Pick<EffortChoice, 'levels' | 'value'> | null;
  onEffortChange: (value: SessionEffort) => void;
  /** Opens where the reader chooses which agents the popup's strip holds; without it, no gear. */
  onConfigure?: () => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();

  return (
    <AgentModelSelect
      agents={agents}
      value={value}
      onValueChange={onValueChange}
      favourites={favourites}
      onFavouritesChange={onFavouritesChange}
      effort={
        effort
          ? {
              value: effort.value,
              onValueChange: onEffortChange,
              stops: toEffortStops(effort.levels, {
                none: t('common.launch.effort.none'),
                minimal: t('common.launch.effort.minimal'),
                low: t('common.launch.effort.low'),
                medium: t('common.launch.effort.medium'),
                high: t('common.launch.effort.high'),
                xhigh: t('common.launch.effort.xhigh'),
                max: t('common.launch.effort.max'),
                ultra: t('common.launch.effort.ultra'),
              }),
            }
          : undefined
      }
      onConfigure={onConfigure}
      disabled={disabled}
      aria-label={t('common.launch.agent.label')}
      searchPlaceholder={t('common.launch.agent.search')}
      emptyText={(query) => t('common.launch.agent.empty', { query })}
      labels={{
        favourites: t('common.launch.agent.favourites'),
        favouritesEmpty: t('common.launch.agent.favouritesEmpty'),
        addFavourite: (model) => t('common.launch.agent.addFavourite', { model }),
        removeFavourite: (model) => t('common.launch.agent.removeFavourite', { model }),
        effort: t('common.launch.effort.label'),
        faster: t('common.launch.effort.faster'),
        smarter: t('common.launch.effort.smarter'),
        effortHint: t('common.launch.effort.hint'),
        moreModels: t('common.launch.agent.moreModels'),
        configure: t('common.launch.agent.configure'),
      }}
    />
  );
}
