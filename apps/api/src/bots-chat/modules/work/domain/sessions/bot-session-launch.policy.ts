import {
  CODING_AGENTS,
  type CodingAgentId,
  type CodingAgentModel,
  effortFor,
  type SessionEffort,
  type SessionPermission,
} from '@oppenheimer/shared/agents';
import { promptText } from '../../../../domain/tools/bot-prompt-text.policy';

/**
 * How a bot's session is launched: the composer's foot row (model, effort,
 * permission), chosen in words by the person through the bot. Everything the
 * console's engine button offers is the bot's to choose too, so "start it on
 * Opus 5.5 at high effort" starts exactly that, and a choice the agent does
 * not take comes back as the sentence that lists what it does. Pure.
 */
export interface BotSessionLaunchInput {
  /** A catalog id (`claude-opus-5-5`), its name (`Opus 5.5`), or a family (`opus`). */
  model?: string;
  effort?: SessionEffort;
  permission?: SessionPermission;
}

export interface BotSessionLaunch {
  /** The catalog id the CLI is started with; absent runs the CLI's own default. */
  model?: string;
  effort?: SessionEffort;
  permission: SessionPermission;
}

/**
 * The level a bot's session runs at when the person named none. Nobody sits
 * at a bot's terminal, so `ask` would leave the agent waiting on its first
 * approval; `auto` lets it work while still checking each action.
 */
export const BOT_SESSION_PERMISSION = 'auto' as const;

/** How many models a list names per agent, so OpenCode's long catalog stays a sentence. */
const MODELS_IN_REFUSAL_MAX = 12;

/** The words of a model's name without case or punctuation: `Opus 5.5` and `opus-5.5` are one. */
function keyOf(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * The catalog row a person's words name: its id or its name, in any case or
 * punctuation (`claude-opus-5-5`, `Opus 5.5`, `opus-5.5`), else the newest
 * model of the family they name (`newestOfFamily`). Null when nothing matches.
 */
export function modelNamed(agent: CodingAgentId, words: string): CodingAgentModel | null {
  const key = keyOf(words);
  if (!key) return null;
  const exact = CODING_AGENTS[agent].models.find(
    (model) => keyOf(model.id) === key || keyOf(model.label) === key,
  );
  return exact ?? newestOfFamily(agent, words);
}

/**
 * A family is one word of a model's name with no digit in it (`opus`,
 * `sonnet`, `sol`): the words a version number does not belong to. Its
 * newest model is the first current (not legacy) row whose name holds that
 * word, since each agent's catalog lists its current models newest first;
 * that is how Claude Code's own `--model opus` reads. Words with a digit
 * name a version, never a family, so a version the catalog lacks (`opus 9`)
 * matches nothing rather than the family's newest.
 */
export function newestOfFamily(agent: CodingAgentId, words: string): CodingAgentModel | null {
  const family = words.trim().toLowerCase();
  if (!/^[a-z]+$/.test(family)) return null;
  return (
    CODING_AGENTS[agent].models.find(
      (model) => !model.legacy && familiesOf(model).includes(family),
    ) ?? null
  );
}

/** The families a model's name holds: its words with no digit (`Opus 5.5` → `opus`). */
function familiesOf(model: CodingAgentModel): string[] {
  return model.label
    .toLowerCase()
    .split(/[^a-z0-9.]+/)
    .filter((word) => /^[a-z]+$/.test(word));
}

/**
 * The models an agent offers, as the tool's description and its refusals
 * list them: name and id, the current ones first, the default marked, cut to
 * a sentence (OpenCode's catalog is long) with "…" for the rest.
 */
export function modelChoices(agent: CodingAgentId): string {
  const { models } = CODING_AGENTS[agent];
  const ordered = [...models.filter((m) => !m.legacy), ...models.filter((m) => m.legacy)];
  const listed = ordered
    .slice(0, MODELS_IN_REFUSAL_MAX)
    .map((model) => `${model.label} (${model.id}${model.default ? ', default' : ''})`);
  const more = ordered.length > MODELS_IN_REFUSAL_MAX ? ', …' : '';
  return `${listed.join(', ')}${more}`;
}

/** Every agent's models, one sentence each, for `sessions_start`'s `model` field. */
export function modelChoicesByAgent(): string {
  return (Object.keys(CODING_AGENTS) as CodingAgentId[])
    .filter((agent) => CODING_AGENTS[agent].models.length > 0)
    .map((agent) => `${CODING_AGENTS[agent].label}: ${modelChoices(agent)}.`)
    .join(' ');
}

/**
 * The launch a bot's session starts with, or the sentence that says which
 * part the agent does not take and what it takes instead. An effort is
 * checked against the model the session runs: the one chosen, or the agent's
 * default when none is.
 */
export function planBotSessionLaunch(
  agent: CodingAgentId,
  input: BotSessionLaunchInput,
): { launch: BotSessionLaunch } | { refusal: string } {
  const definition = CODING_AGENTS[agent];
  // `task` is required, and an agent that takes none on its command line
  // (ZCode, Muse) would drop it, unless the catalog marks the task a note (the
  // blank terminal's, which the bot then drives the terminal under).
  if (!definition.launch.prompt && !definition.launch.taskIsNote) {
    return {
      refusal: promptText('sessions/tools.launch-no-task', { label: definition.label }),
    };
  }
  let model: CodingAgentModel | null = null;
  if (input.model !== undefined) {
    if (definition.models.length === 0) {
      return {
        refusal: promptText('sessions/tools.launch-no-models', {
          label: definition.label,
        }),
      };
    }
    model = modelNamed(agent, input.model);
    if (!model) {
      return {
        refusal: promptText('sessions/tools.launch-unknown-model', {
          label: definition.label,
          model: input.model,
          modelChoices: modelChoices(agent),
        }),
      };
    }
  }
  if (input.effort !== undefined) {
    const offered = effortFor(agent, model?.id ?? null);
    const which = model?.label ?? `${definition.label}'s default model`;
    if (!offered) {
      return {
        refusal: promptText('sessions/tools.launch-no-effort', {
          which,
        }),
      };
    }
    if (!offered.levels.includes(input.effort)) {
      return {
        refusal: promptText('sessions/tools.launch-unknown-effort', {
          which,
          effort: input.effort,
          levels: offered.levels.join(', '),
        }),
      };
    }
  }
  if (input.permission !== undefined && !definition.launch.permission) {
    return {
      refusal: promptText('sessions/tools.launch-no-approvals', {
        label: definition.label,
      }),
    };
  }
  return {
    launch: {
      ...(model ? { model: model.id } : {}),
      ...(input.effort ? { effort: input.effort } : {}),
      permission: input.permission ?? BOT_SESSION_PERMISSION,
    },
  };
}

/** What each permission level reads as on a card. */
const PERMISSION_PHRASES: Readonly<Record<SessionPermission, string>> = {
  ask: 'asking for approval',
  auto: 'auto',
  full: 'full access',
};

/**
 * The launch in a card's words, "Opus 5.5, high effort, full access", naming
 * only what the person chose, so a card says what will differ from the
 * default. Empty when nothing was chosen.
 */
export function launchPhrase(agent: CodingAgentId, input: BotSessionLaunchInput): string {
  const parts: string[] = [];
  if (input.model !== undefined) {
    parts.push(modelNamed(agent, input.model)?.label ?? input.model);
  }
  if (input.effort !== undefined) parts.push(`${input.effort} effort`);
  if (input.permission !== undefined && CODING_AGENTS[agent].launch.permission) {
    parts.push(PERMISSION_PHRASES[input.permission]);
  }
  return parts.join(', ');
}
