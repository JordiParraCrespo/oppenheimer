import type { AgentId, AgentOption, EffortStop } from '@oppenheimer/design-system-web';
import { botModel } from '@oppenheimer/frontend-consumer';
import type { SessionEffort } from '@oppenheimer/shared/agents';
import {
  BOT_PROVIDER_CATALOG,
  BOT_PROVIDERS,
  type BotProvider,
} from '@oppenheimer/shared/schemas/bot';

/**
 * The mark each provider is drawn with: the coding agent whose maker it is, so
 * Anthropic carries Claude Code's mark, OpenAI Codex's, xAI Grok Build's and
 * Gemini Antigravity's, Google's agent; GLM and DeepSeek have no agent of
 * their own and are drawn with their makers' marks, Z.ai's and DeepSeek's
 * whale. ChatGPT wears
 * OpenAI's mark too, under an id of its own so it stays a group apart from
 * OpenAI's in the model button.
 */
const BOT_PROVIDER_MARKS: Readonly<Record<BotProvider, AgentId>> = {
  anthropic: 'claude-code',
  glm: 'glm',
  openai: 'codex',
  chatgpt: 'chatgpt',
  xai: 'grok',
  gemini: 'antigravity',
  deepseek: 'deepseek',
};

/** The mark `provider` is drawn with, as in the model button. */
export function botProviderMark(provider: BotProvider): AgentId {
  return BOT_PROVIDER_MARKS[provider];
}

/** The table read the other way: a mark back to its provider. */
const PROVIDER_OF_MARK: ReadonlyMap<AgentId, BotProvider> = new Map(
  BOT_PROVIDERS.map((provider) => [BOT_PROVIDER_MARKS[provider], provider]),
);

/**
 * The model button's groups: one per provider the workspace has a key or a
 * sign-in for, with that provider's models, in catalog order. A provider
 * with no key is never offered beside one that has; only when none has a
 * key is the bot's own provider there, so the button still names its model
 * and the composer says where to add the missing key.
 */
export function botProviderOptions(
  configured: readonly BotProvider[],
  current: BotProvider,
): AgentOption[] {
  const offered = BOT_PROVIDERS.filter((provider) =>
    configured.length > 0 ? configured.includes(provider) : provider === current,
  );
  return offered.map((provider) => {
    const definition = BOT_PROVIDER_CATALOG[provider];
    return {
      id: BOT_PROVIDER_MARKS[provider],
      label: definition.label,
      models: definition.models.map((model) => ({
        value: model.id,
        label: model.label,
        legacy: model.legacy,
      })),
    };
  });
}

/** The provider a pick in the model button belongs to; undefined for a mark no provider is drawn with. */
export function providerOfMark(mark: string): BotProvider | undefined {
  return PROVIDER_OF_MARK.get(mark);
}

/** What the model button shows for a bot: its provider's group and model. */
export function botEngineValue(
  provider: BotProvider,
  model: string | null,
): { agent: string; model: string | null } {
  return { agent: BOT_PROVIDER_MARKS[provider], model: botModel(provider, model) };
}

export function effortStops(
  levels: readonly SessionEffort[],
  labels: Record<SessionEffort, string>,
): EffortStop<SessionEffort>[] {
  return levels.map((level) => ({ value: level, label: labels[level] }));
}
