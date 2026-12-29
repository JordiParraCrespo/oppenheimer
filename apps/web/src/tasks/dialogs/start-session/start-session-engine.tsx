import type { StartSessionValues } from '@oppenheimer/frontend-consumer';
import { AgentSelect, effortChoiceFor, useModelFavourites } from '@oppenheimer/frontend-web';
import type { AutomationPlace } from '@oppenheimer/shared/automations';
import { AUTOMATION_PLACE_RULES } from '@oppenheimer/shared/automations';
import { type Control, useController } from 'react-hook-form';
import { toAgentOptions } from './lib/agent-options';
import { asAgent } from './lib/start-session';

/**
 * Start session's engine button, bound to the form: the agent, its model and,
 * on a host, the effort, as New session's `NewSessionAgent` binds its own.
 * Picking a model picks its agent, so the pair is always valid; a place that
 * names its agent offers that one alone. The cloud runs at its own effort, so
 * only a host's CLI gets the slider, over the levels the model has
 * (`effortChoiceFor`). The effort is one pick per draft: a level the next model
 * lacks is shown as that model's default and not sent.
 */
export function StartSessionEngine({
  control,
  place,
}: {
  control: Control<StartSessionValues>;
  place: AutomationPlace;
}) {
  const { field: agent } = useController({ control, name: 'agent' });
  const { field: model } = useController({ control, name: 'model' });
  const { field: effort } = useController({ control, name: 'effort' });
  // The picker's starred models, New session's.
  const [favourites, setFavourites] = useModelFavourites();
  const rule = AUTOMATION_PLACE_RULES[place];

  return (
    <AgentSelect
      agents={toAgentOptions().filter((option) => rule.agent === null || option.id === rule.agent)}
      value={{ agent: agent.value, model: model.value }}
      onValueChange={(next) => {
        const picked = asAgent(next.agent);
        if (!picked) return;
        agent.onChange(picked);
        model.onChange(next.model);
      }}
      favourites={favourites}
      onFavouritesChange={setFavourites}
      effort={
        rule.host === 'runs'
          ? effortChoiceFor(agent.value, model.value, effort.value ?? undefined)
          : null
      }
      onEffortChange={effort.onChange}
    />
  );
}
