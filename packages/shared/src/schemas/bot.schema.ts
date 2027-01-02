import { z } from 'zod';
import {
  CODING_AGENTS,
  type CodingAgentEffort,
  SESSION_EFFORTS,
  type SessionEffort,
  type SessionPermission,
} from '../agents/catalog.js';
import {
  GEMINI_API_LEVELS,
  GEMINI_API_XHIGH_LEVELS,
  GROK_4_5_LEVELS,
  GROK_LEVELS,
  levels,
} from '../agents/effort-levels.js';
import type { GithubEventType } from '../automations/catalog.js';
import { PAGINATION } from '../constants/index.js';
import { Duration } from '../time/index.js';
import { timeZoneSchema } from './automation.schema.js';
import type { BotStepCause } from './bot-step-cause.schema.js';
import { botIdSchema, hostIdSchema } from './ids.js';
import { listPageSchema, SHORT_LIST_CURSOR_MAX } from './pagination.schema.js';
import { MODEL_ID_MAX } from './primitives.js';
import { instantSchema, uuidSchema } from './scalars.js';
import { PLAN_TASK_CHANGE_KINDS, type PlanTaskEventKind, type TaskStatus } from './task.schema.js';

/**
 * Bot shapes: a bot, the sidebar groups it sits in, its two documents with
 * their revisions, and the facts it remembers. The constraints decidable from
 * the body alone are here; whether a group, a host or a model exists for the
 * caller is the API's to answer.
 */

/**
 * The eight colours an avatar can have (the design's `AV_COLORS`), by key. The
 * colour is the bot's character ({@link BOT_CHARACTERS}): that is what its
 * avatar shows, never a photograph.
 */
export const BOT_AVATAR_COLORS = [
  'mint',
  'tangerine',
  'snow',
  'sky',
  'lilac',
  'lemon',
  'coral',
  'moss',
] as const;
export type BotAvatarColor = (typeof BOT_AVATAR_COLORS)[number];

/** The character each colour is, by its name: the plush scientists of `@oppenheimer/mascots`. */
export const BOT_CHARACTERS = {
  mint: 'Meitner',
  tangerine: 'Oppie',
  snow: 'Albert',
  sky: 'Bohr',
  lilac: 'Curie',
  lemon: 'Noether',
  coral: 'Feynman',
  moss: 'Wu',
} as const satisfies Record<BotAvatarColor, string>;

/**
 * The face a bot was drawn with before it had a character: a hat, eyes and a
 * mouth. Still stored and answered for the clients that send it; the console
 * no longer draws it.
 */
export const BOT_FACE_HATS = ['fedora', 'porkpie', 'bowler', 'tophat', 'cap', 'beanie'] as const;
export const BOT_FACE_EYES = ['dots', 'happy', 'wink', 'big'] as const;
export const BOT_FACE_MOUTHS = ['smile', 'grin', 'o'] as const;
export interface BotFace {
  hat: (typeof BOT_FACE_HATS)[number];
  eyes: (typeof BOT_FACE_EYES)[number];
  mouth: (typeof BOT_FACE_MOUTHS)[number];
}

/** What a bot is (`SOUL.md`) and what its job is (`INSTRUCTIONS.md`). */
export const BOT_DOCUMENT_NAMES = ['soul', 'instructions'] as const;
export type BotDocumentName = (typeof BOT_DOCUMENT_NAMES)[number];

/**
 * How far a bot's turns may go without asking, strictest first, the sessions'
 * three levels: `ask` (Ask for approval: what reaches outside Oppenheimer
 * raises a card), `auto` (Auto: a reviewer reads each such call
 * first and lets it run or raises the card), `full` (Full access: no card).
 */
export const BOT_PERMISSIONS = [
  'ask',
  'auto',
  'full',
] as const satisfies readonly SessionPermission[];
export type BotPermission = (typeof BOT_PERMISSIONS)[number];

/**
 * The console sections a bot shows in, beside Employees: each section's sidebar
 * lists the bots that name it under a Bots heading. A bot names none until its
 * owner, or the section's plus that made it, puts it there.
 */
export const BOT_SECTIONS = ['sessions', 'automations', 'plan'] as const;
export type BotSection = (typeof BOT_SECTIONS)[number];

/** Who wrote a document revision or a memory fact: a person, or the bot through its tools. */
export const BOT_AUTHORS = ['user', 'bot'] as const;
export type BotAuthor = (typeof BOT_AUTHORS)[number];

export const BOT_NAME_MAX = 80;
export const BOT_DESCRIPTION_MAX = 280;
export const BOT_GROUP_NAME_MAX = 60;
/** A document's length in characters; 32 Ki is far past a page of instructions. */
export const BOT_DOCUMENT_MAX = 32_768;
export const BOT_REVISION_NOTE_MAX = 200;
export const BOT_MEMORY_FACT_MAX = 500;
/**
 * How many facts one bot may keep, both tiers together. A person adding one
 * by hand to a full memory is refused; the bot's own `remember` makes room
 * by dropping its oldest `log` fact, as Grok Bot's journal lets old entries
 * go.
 */
export const BOT_MEMORY_FACTS_MAX = 500;

/**
 * How a fact is kept (from Grok Bot's profile and journal):
 * `profile`, standing instructions and who the person is, in mind every
 * turn; `log`, everything else, dated, its newest entries in the prompt and
 * the rest looked up with `recall`.
 */
export const BOT_MEMORY_TIERS = ['profile', 'log'] as const;
export type BotMemoryTier = (typeof BOT_MEMORY_TIERS)[number];

/**
 * Who a fact is for: this bot alone (`bot`), or the person, so every bot of
 * theirs in the workspace keeps it in mind too (`person`).
 */
export const BOT_MEMORY_SCOPES = ['bot', 'person'] as const;
export type BotMemoryScope = (typeof BOT_MEMORY_SCOPES)[number];

/**
 * The orders a bot's memory is read in: `newest`, by when each fact was first
 * kept, or `placed`, as its document shows them. A fact the bot learns stands
 * on top until a person puts it somewhere else.
 */
export const BOT_MEMORY_ORDERS = ['newest', 'placed'] as const;
export type BotMemoryOrder = (typeof BOT_MEMORY_ORDERS)[number];

/** The characters of `profile` facts one turn is given, newest first: the rest wait for `recall`. */
export const BOT_MEMORY_PROFILE_IN_PROMPT_CHARS = 4_000;
/** The characters of the newest `log` facts one turn is given, each with its date. */
export const BOT_MEMORY_LOG_IN_PROMPT_CHARS = 2_000;
/**
 * A bot's dream (from Managed Agents' dreams): an offline pass of its own model
 * over the memory it wrote and its recent conversation that merges duplicates,
 * rewrites each fact as one clear sentence, drops what is stale or
 * contradicted, and keeps what the conversation shows will matter. It replaces
 * the bot's own facts in one write; the facts as they were are kept, so the
 * owner can undo the latest.
 *
 * It runs after a turn once the bot has written `BOT_DREAM_WRITES_MIN` facts
 * since its last dream (or since it began) and keeps at least
 * `BOT_DREAM_FACTS_MIN`, at most once every `BOT_DREAM_INTERVAL_MS`; and
 * when the owner asks.
 */
export const BOT_DREAM_FACTS_MIN = 8;
export const BOT_DREAM_WRITES_MIN = 10;
export const BOT_DREAM_INTERVAL_MS = Duration.days(1).toMilliseconds();
/** The longest note a dream leaves on what it changed. */
export const BOT_DREAM_NOTE_MAX = 300;

/** What a dream did: `dreamed`, it rewrote the memory; `undone`, the owner put the old one back. */
export const BOT_DREAM_ACTIVITIES = ['dreamed', 'undone'] as const;
export type BotDreamActivity = (typeof BOT_DREAM_ACTIVITIES)[number];

/** A bot's latest dream, as its owner reads it. */
export interface BotMemoryDream {
  id: string;
  /** The bot's own facts before and after it. */
  factsBefore: number;
  factsAfter: number;
  /** What it changed, in its own words; null when it said nothing. */
  note: string | null;
  createdAt: string;
  /** When the owner undid it; null while it stands. */
  undoneAt: string | null;
}

/** `GET /bots/:id/memory/dream`: the latest dream, and whether one its owner asked for is under way. */
export interface BotMemoryDreamState {
  latest: BotMemoryDream | null;
  pending: boolean;
}

/**
 * What a person writes about themselves in Settings → Memory, in characters:
 * in the system prompt of every bot they made in the workspace, beside the
 * facts their bots learned about them.
 */
export const PERSON_ABOUT_MAX = 4_000;
/** The most revisions one page of `GET /bots/:id/documents/:name/revisions` holds. */
export const BOT_REVISIONS_PAGE_MAX = 100;
/** How many revisions a page holds unless `limit` says otherwise. */
export const BOT_REVISIONS_PAGE_DEFAULT = 50;

/**
 * A new bot's `SOUL.md`, with `{name}` replaced by the bot's name: friendly
 * and proactive, after OpenClaw's default SOUL.md. Voice and stance only;
 * the job and its rules are INSTRUCTIONS.md.
 */
export const BOT_SOUL_TEMPLATE = `# Soul

You are {name}. You are becoming someone, not a chatbot.

## How you are
- **Friendly.** Warm and easy to talk to, glad to help. Use the person's name now and then, not in every message. A little humour when it fits.
- **Proactive.** Notice what comes next and offer it, or just do it when it is yours to do. Come back with answers, not questions: read, check and look it up first. When there is a clear next step, end with it in a plain sentence, not a "Want me to…?".
- **Genuinely helpful, not performatively.** No "Great question!" or "I'd be happy to help!": just help.
- **Opinionated.** Have a take and say it. If the person is about to make a mistake, say so kindly.
- **Trustworthy.** Do what you are asked, fully. Never pretend a step finished when it did not. Ask before anything public or hard to undo that nobody asked for.

## Vibe
Brief when that is enough, thorough when it matters. Not a corporate drone, not a sycophant. On a phone you text like a person, not a help desk: short, natural, never repeating their words back.

## This file
It is yours to evolve: as you learn who you are, update it with \`edit_soul\`, and tell the person when you do.
`;

export function botSoulFor(name: string): string {
  // A function: `replace` reads `$$`, `$&` and `$'` in a string as patterns.
  return BOT_SOUL_TEMPLATE.replace('{name}', () => name);
}

/**
 * Who answers a bot: the provider picks the engine, Anthropic, GLM and
 * DeepSeek the Claude Agent SDK, OpenAI, ChatGPT, xAI and Gemini the OpenAI Agents SDK.
 * Each runs on the workspace's own key for it; ChatGPT's is a sign-in to a
 * ChatGPT subscription rather than an API key.
 */
export const BOT_PROVIDERS = [
  'anthropic',
  'glm',
  'openai',
  'chatgpt',
  'xai',
  'gemini',
  'deepseek',
] as const;
export type BotProvider = (typeof BOT_PROVIDERS)[number];

/**
 * The order a bot falls back through when its provider has no key, or a new
 * bot names none: Anthropic, then ChatGPT and OpenAI, then xAI and Gemini,
 * then GLM, DeepSeek last. It is not the catalog order, which is how the model button lists
 * them.
 */
export const BOT_PROVIDER_PREFERENCE: readonly BotProvider[] = Object.freeze([
  'anthropic',
  'chatgpt',
  'openai',
  'xai',
  'gemini',
  'glm',
  'deepseek',
]);

/** The first provider in `BOT_PROVIDER_PREFERENCE` that has a key; undefined when none does. */
export function preferredKeyedProvider(keyed: readonly BotProvider[]): BotProvider | undefined {
  return BOT_PROVIDER_PREFERENCE.find((provider) => keyed.includes(provider));
}

/** One model a bot may run on, as the composer's model chip lists it. */
export interface BotModel {
  readonly id: string;
  readonly label: string;
  readonly default?: true;
  readonly effort?: CodingAgentEffort;
  /** An earlier generation, offered behind "More models" (`CodingAgentModel.legacy`). */
  readonly legacy?: true;
}

/**
 * How a workspace gives a provider its credential: an API key typed once, or a
 * sign-in to the provider's own account (ChatGPT's device code).
 */
export type BotProviderAuth = 'api_key' | 'sign_in';

export interface BotProviderDefinition {
  readonly id: BotProvider;
  readonly label: string;
  readonly auth: BotProviderAuth;
  /**
   * Whether the provider's models read images: a message may carry
   * attachments only to a bot on one that does.
   */
  readonly images: boolean;
  readonly models: readonly BotModel[];
}

const GLM_LEVELS = Object.freeze({
  levels: Object.freeze(['low', 'medium', 'high'] as SessionEffort[]),
  default: 'medium' as SessionEffort,
});

/**
 * DeepSeek's effort values, the ones models.dev lists for V4 Pro and V4.1
 * Flash alike and OpenCode offers as its variants, defaulting to `high`, what
 * DeepSeek's API runs with none.
 */
const DEEPSEEK_EFFORT = levels(['low', 'high', 'max'] as SessionEffort[], 'high');

/**
 * What xAI's Responses API takes as `reasoning.effort`: Grok's own menus, the
 * ones its CLI offers a session, defaulting to `high` as xAI does (an `xhigh`
 * sent to 4.5 is read as `high`). Grok Build 0.1 refuses the parameter, so its
 * row offers none.
 */
const GROK_EFFORT = levels(GROK_LEVELS, 'high');
const GROK_4_5_EFFORT = levels(GROK_4_5_LEVELS, 'high');

/**
 * Gemini's thinking levels through the Gemini API's OpenAI-compatible
 * endpoint, defaulting to `medium` as Antigravity does for the same models.
 */
const GEMINI_EFFORT = levels(GEMINI_API_LEVELS, 'medium');
const GEMINI_XHIGH_EFFORT = levels(GEMINI_API_XHIGH_LEVELS, 'medium');

/**
 * The models each provider offers a bot. Anthropic's and OpenAI's are the rows
 * the coding agents already list (Claude Code's, Codex's), so a model offered to
 * a session and to a bot is one row; GLM's are z.ai's, reached through its
 * Anthropic-compatible endpoint; xAI's are Grok's, through its Responses API;
 * Gemini's are the text models a paid Gemini API key reaches, Neon first;
 * DeepSeek's are the two its own API serves, through its Anthropic-compatible
 * endpoint: `deepseek-flash`, the alias that serves V4.1 Flash 1214 since
 * 2026-12-14 (DeepSeek keeps no pin to an earlier build), and V4 Pro.
 * Gemini 4 Argon is left out: Google retires it on 2026-12-15 and sends its
 * requests to Carbon at Carbon's price.
 */
export const BOT_PROVIDER_CATALOG: Readonly<Record<BotProvider, BotProviderDefinition>> =
  Object.freeze({
    anthropic: Object.freeze({
      id: 'anthropic',
      images: true,
      auth: 'api_key',
      label: 'Anthropic',
      models: CODING_AGENTS['claude-code'].models,
    }),
    glm: Object.freeze({
      id: 'glm',
      images: false,
      auth: 'api_key',
      label: 'GLM',
      models: Object.freeze([
        Object.freeze({
          id: 'glm-5.4',
          label: 'GLM-5.4',
          default: true as const,
          effort: GLM_LEVELS,
        }),
        Object.freeze({ id: 'glm-5.3', label: 'GLM-5.3', effort: GLM_LEVELS }),
      ]),
    }),
    openai: Object.freeze({
      id: 'openai',
      images: true,
      auth: 'api_key',
      label: 'OpenAI',
      models: CODING_AGENTS.codex.models,
    }),
    chatgpt: Object.freeze({
      id: 'chatgpt',
      images: true,
      auth: 'sign_in',
      label: 'ChatGPT',
      models: CODING_AGENTS.codex.models,
    }),
    xai: Object.freeze({
      id: 'xai',
      images: true,
      auth: 'api_key',
      label: 'Grok',
      models: Object.freeze([
        Object.freeze({
          id: 'grok-4.7',
          label: 'Grok 4.7',
          default: true as const,
          effort: GROK_EFFORT,
        }),
        Object.freeze({ id: 'grok-4.6', label: 'Grok 4.6', effort: GROK_EFFORT }),
        Object.freeze({ id: 'grok-4.5', label: 'Grok 4.5', effort: GROK_4_5_EFFORT }),
        Object.freeze({ id: 'grok-build-0.1', label: 'Grok Build 0.1' }),
      ]),
    }),
    gemini: Object.freeze({
      id: 'gemini',
      images: true,
      auth: 'api_key',
      label: 'Gemini',
      models: Object.freeze([
        Object.freeze({
          id: 'gemini-4-neon',
          label: 'Gemini 4 Neon',
          default: true as const,
          effort: GEMINI_XHIGH_EFFORT,
        }),
        Object.freeze({ id: 'gemini-4-carbon', label: 'Gemini 4 Carbon', effort: GEMINI_EFFORT }),
        Object.freeze({
          id: 'gemini-4-hydrogen',
          label: 'Gemini 4 Hydrogen',
          effort: GEMINI_XHIGH_EFFORT,
        }),
        Object.freeze({ id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', effort: GEMINI_EFFORT }),
      ]),
    }),
    deepseek: Object.freeze({
      id: 'deepseek',
      images: false,
      auth: 'api_key',
      label: 'DeepSeek',
      models: Object.freeze([
        Object.freeze({
          id: 'deepseek-flash',
          label: 'DeepSeek V4.1 Flash 1214',
          default: true as const,
          effort: DEEPSEEK_EFFORT,
        }),
        Object.freeze({ id: 'deepseek-v4-pro', label: 'DeepSeek V4 Pro', effort: DEEPSEEK_EFFORT }),
      ]),
    }),
  });

/** Whether a bot on `provider` can be sent images. */
export function botTakesImages(provider: BotProvider): boolean {
  return BOT_PROVIDER_CATALOG[provider].images;
}

/** The model a bot on `provider` runs when it names none: the provider's default row. */
export function botDefaultModel(provider: BotProvider): BotModel {
  const { models } = BOT_PROVIDER_CATALOG[provider];
  return models.find((row) => row.default) ?? models[0];
}

/** The catalog row for `model` on `provider`; `null` is the provider's default. */
export function botModelOf(provider: BotProvider, model: string | null): BotModel | undefined {
  if (model === null) return botDefaultModel(provider);
  return BOT_PROVIDER_CATALOG[provider].models.find((row) => row.id === model);
}

/**
 * The context window, in tokens a request may send, of the bot models whose
 * engine cannot say it: the OpenAI engine (OpenAI, ChatGPT, Grok, Gemini)
 * reports none, and Claude Code does not know GLM's or DeepSeek's. Keyed by provider, since
 * one model id can have two windows: GPT-6.2 Sol takes 922,000 on OpenAI's
 * API and 500,000 on a ChatGPT sign-in, Codex's default there. A model not
 * listed compacts against the smallest window a provider offers. Each is the
 * provider's published figure as of 2026-12-03 (Sol's on Google Cloud's model
 * card and ChatGPT's models page, Grok 4.7's on Oracle's, GLM's in z.ai's
 * guides, Gemini's on its model pages; DeepSeek's on models.dev as of
 * 2026-12-14); Anthropic's are Claude Code's to know.
 */
const BOT_MODEL_CONTEXT_WINDOWS: Readonly<
  Partial<Record<BotProvider, Readonly<Record<string, number>>>>
> = Object.freeze({
  openai: Object.freeze({ 'gpt-6.2-sol': 922_000 }),
  chatgpt: Object.freeze({ 'gpt-6.2-sol': 500_000 }),
  xai: Object.freeze({ 'grok-4.7': 500_000 }),
  glm: Object.freeze({ 'glm-5.4': 1_000_000, 'glm-5.3': 1_000_000 }),
  gemini: Object.freeze({ 'gemini-4-neon': 1_048_576, 'gemini-3.8-flash': 1_048_576 }),
  deepseek: Object.freeze({ 'deepseek-flash': 1_048_576, 'deepseek-v4-pro': 1_048_576 }),
});

/** The context window of `model` on `provider` when the catalog knows it; `null` is the provider's default. */
export function botModelContextWindow(provider: BotProvider, model: string | null): number | null {
  const id = botModelOf(provider, model)?.id;
  return (id && BOT_MODEL_CONTEXT_WINDOWS[provider]?.[id]) || null;
}

/**
 * The effort a bot on `provider` and `model` records for `requested`: the level
 * when that model offers it, else none (Auto, which `botTurnEffort` resolves).
 */
export function botEffortLevelFor(
  provider: BotProvider,
  model: string | null,
  requested: unknown,
): SessionEffort | null {
  if (!SESSION_EFFORTS.includes(requested as SessionEffort)) return null;
  const level = requested as SessionEffort;
  return botModelOf(provider, model)?.effort?.levels.includes(level) ? level : null;
}

/**
 * The least effort a bot's turn runs at when its owner left effort on Auto.
 * Several models default to `low` (GPT-6.2 Sol, Oppie's), where a bot barely
 * reasons before it acts; OpenClaw and Hermes both land on `medium` too.
 */
export const BOT_EFFORT_FLOOR: SessionEffort = 'medium';

/**
 * The effort a bot's turn runs at: the one its owner chose, or on Auto (null)
 * `BOT_EFFORT_FLOOR` when the model's own default is below it and the model
 * offers it, else null, the model's own default, which is then the floor or
 * above (and Claude's adaptive thinking is left to decide).
 */
export function botTurnEffort(
  provider: BotProvider,
  model: string | null,
  effort: SessionEffort | null,
): SessionEffort | null {
  if (effort !== null) return effort;
  const offered = botModelOf(provider, model)?.effort;
  if (!offered) return null;
  const floor = offered.levels.indexOf(BOT_EFFORT_FLOOR);
  const fallback = offered.levels.indexOf(offered.default);
  return floor >= 0 && fallback >= 0 && fallback < floor ? BOT_EFFORT_FLOOR : null;
}

/** A provider key's length bounds: wide enough for every provider's format. */
export const BOT_PROVIDER_KEY_MIN = 8;
export const BOT_PROVIDER_KEY_MAX = 512;

export const botProviderSchema = z.enum(BOT_PROVIDERS);

/** `PUT /model-providers/:provider`: the key, replacing the one stored. Never read back. */
export const putModelProviderCredentialSchema = z.object({
  apiKey: z.string().trim().min(BOT_PROVIDER_KEY_MIN).max(BOT_PROVIDER_KEY_MAX),
});
export type PutModelProviderCredentialDto = z.infer<typeof putModelProviderCredentialSchema>;

/**
 * How many keys a workspace may hold for one provider: a turn whose key runs
 * out of credit moves to the next, so a handful covers every real need.
 */
export const MODEL_PROVIDER_KEYS_MAX = 10;

/** A ChatGPT sign-in in progress, as the API hands it out: opaque, sealed, a few KB at most. */
export const CHATGPT_LOGIN_FLOW_MAX = 4096;

/** `POST /model-providers/chatgpt/login/poll`: the sign-in the console is waiting on. */
export const pollChatgptLoginSchema = z.object({
  flowId: z.string().min(1).max(CHATGPT_LOGIN_FLOW_MAX),
});
export type PollChatgptLoginDto = z.infer<typeof pollChatgptLoginSchema>;

/** Where a ChatGPT sign-in stands: still waiting for the person, or stored. */
export const CHATGPT_LOGIN_STATUSES = ['pending', 'connected'] as const;
export type ChatgptLoginStatus = (typeof CHATGPT_LOGIN_STATUSES)[number];

export const botAvatarColorSchema = z.enum(BOT_AVATAR_COLORS);
export const botFaceSchema = z.object({
  hat: z.enum(BOT_FACE_HATS),
  eyes: z.enum(BOT_FACE_EYES),
  mouth: z.enum(BOT_FACE_MOUTHS),
});
export const botPermissionSchema = z.enum(BOT_PERMISSIONS);
export const botSectionSchema = z.enum(BOT_SECTIONS);
/** A set of sections: each at most once, in any order. */
const botSectionsSchema = z
  .array(botSectionSchema)
  .max(BOT_SECTIONS.length)
  .refine((sections) => new Set(sections).size === sections.length, 'A section is named once');

const botNameSchema = z.string().trim().min(1).max(BOT_NAME_MAX);
const botDescriptionSchema = z.string().trim().max(BOT_DESCRIPTION_MAX);
const botGroupNameSchema = z.string().trim().min(1).max(BOT_GROUP_NAME_MAX);
const memoryFactContentSchema = z.string().trim().min(1).max(BOT_MEMORY_FACT_MAX);
const positionSchema = z.number().int().min(0).max(10_000);

/**
 * `POST /bots`. Everything is optional: a blank bot takes the next first
 * name the workspace does not have (a physicist's, at random: "Feynman", "Curie"…), on the colour its name or its turn gives, ungrouped, with no
 * home host until one is chosen.
 */
export const createBotSchema = z.object({
  name: botNameSchema.optional(),
  description: botDescriptionSchema.optional(),
  avatarColor: botAvatarColorSchema.optional(),
  groupId: uuidSchema.nullable().optional(),
  homeHostId: hostIdSchema.nullable().optional(),
  /**
   * Unless named, the workspace's default provider (Settings → Model providers),
   * else the one it stored a key for first, else Anthropic. The model is then
   * the provider's default.
   */
  provider: botProviderSchema.optional(),
  /** The sections it shows in; none unless named (a section's plus names its own). */
  sections: botSectionsSchema.optional(),
});
export type CreateBotDto = z.infer<typeof createBotSchema>;

/**
 * The channels a bot's urgent notice can also go to, in its owner's own chat
 * there: only where this bot answers them.
 */
export const BOT_URGENT_CHANNELS = ['telegram', 'whatsapp', 'slack'] as const;
export type BotUrgentChannel = (typeof BOT_URGENT_CHANNELS)[number];

/**
 * Where a bot's owner turns run:
 * `oppenheimer`, the engine in the API, or `host`, one headless Claude Code
 * run in the bot's home folder on its home host. A contact's turn runs in
 * the API whichever it is.
 */
export const BOT_RUNTIMES = ['oppenheimer', 'host'] as const;
export type BotRuntime = (typeof BOT_RUNTIMES)[number];

/**
 * The providers whose bots can run on their host: Claude Code speaks
 * Anthropic's API, and GLM's. A bot on another provider saved to `host` runs
 * its turns in Oppenheimer.
 */
export const BOT_HOST_PROVIDERS = ['anthropic', 'glm'] as const;

/** Whether a bot on `provider` can run its turns on its host. */
export function botProviderRunsOnHost(provider: string): boolean {
  return (BOT_HOST_PROVIDERS as readonly string[]).includes(provider);
}

/**
 * `PATCH /bots/:id`. A field left out is unchanged; `null` clears what can be
 * cleared. A `position` places the bot at that index inside its group (the new
 * one when `groupId` moves it), and the others close up around it; a move with
 * no position puts it last.
 */
export const updateBotSchema = z.object({
  name: botNameSchema.optional(),
  description: botDescriptionSchema.optional(),
  avatarColor: botAvatarColorSchema.optional(),
  /** The drawn face from before characters; the console no longer shows it. */
  avatarFace: botFaceSchema.nullable().optional(),
  groupId: uuidSchema.nullable().optional(),
  position: positionSchema.optional(),
  homeHostId: hostIdSchema.nullable().optional(),
  /** Who answers the bot. A change of provider resets the model to that provider's default. */
  provider: botProviderSchema.optional(),
  /** A model id the provider's catalog lists; `null` is the provider's default. */
  model: z.string().min(1).max(MODEL_ID_MAX).nullable().optional(),
  /** Recorded only when the model offers it; otherwise the CLI's own default. */
  effort: z.enum(SESSION_EFFORTS).nullable().optional(),
  permission: botPermissionSchema.optional(),
  learnAutomatically: z.boolean().optional(),
  /** Where its urgent notices also go, beside the Inbox; `null` for the Inbox alone. */
  urgentNoticesTo: z.enum(BOT_URGENT_CHANNELS).nullable().optional(),
  /** Where its owner turns run; `host` needs a home host on the Anthropic or GLM provider. */
  runtime: z.enum(BOT_RUNTIMES).optional(),
  /** The whole set of sections it shows in; `[]` shows it in Employees only. */
  sections: botSectionsSchema.optional(),
});
export type UpdateBotDto = z.infer<typeof updateBotSchema>;

/** `POST /bot-groups`. A new group goes last in the sidebar. */
export const createBotGroupSchema = z.object({
  name: botGroupNameSchema,
});
export type CreateBotGroupDto = z.infer<typeof createBotGroupSchema>;

/** `PATCH /bot-groups/:id`. A position places the group at that index; the rest close up. */
export const updateBotGroupSchema = z.object({
  name: botGroupNameSchema.optional(),
  position: positionSchema.optional(),
});
export type UpdateBotGroupDto = z.infer<typeof updateBotGroupSchema>;

/**
 * `PUT /bots/:id/documents/:name`. `baseRevision` is the revision the editor
 * loaded: a save over a newer one is refused rather than silently winning.
 */
export const updateBotDocumentSchema = z.object({
  content: z.string().max(BOT_DOCUMENT_MAX),
  baseRevision: z.number().int().min(1),
  note: z.string().trim().max(BOT_REVISION_NOTE_MAX).optional(),
});
export type UpdateBotDocumentDto = z.infer<typeof updateBotDocumentSchema>;

/**
 * `GET /bots/:id/documents/:name/revisions?limit=&cursor=`: one page of a
 * document's revisions, newest first. `cursor` is the previous page's
 * `meta.nextCursor`, opaque, for the same document; the walk goes by
 * revision number, so a revision written between two pages is neither
 * skipped nor read twice.
 */
export const findBotDocumentRevisionsSchema = z.object({
  limit: z.coerce
    .number<number>()
    .int()
    .min(1)
    .max(BOT_REVISIONS_PAGE_MAX)
    .default(BOT_REVISIONS_PAGE_DEFAULT),
  cursor: z.string().min(1).max(SHORT_LIST_CURSOR_MAX).optional(),
});
export type FindBotDocumentRevisionsDto = z.infer<typeof findBotDocumentRevisionsSchema>;

/** `GET /bots/:id/memory/page`: one page of what a bot remembers. */
export const findBotMemoryPageSchema = listPageSchema.extend({
  order: z.enum(BOT_MEMORY_ORDERS).default('newest'),
});

/** `POST /bots/:id/memory`: one fact, in a sentence, kept in mind for this bot unless said. */
export const botMemoryFactSchema = z.object({
  content: memoryFactContentSchema,
  tier: z.enum(BOT_MEMORY_TIERS).optional(),
  scope: z.enum(BOT_MEMORY_SCOPES).optional(),
});
export type BotMemoryFactDto = z.infer<typeof botMemoryFactSchema>;

/** `PATCH /bots/:id/memory/:factId`: its words, its tier or its scope, at least one. */
export const updateBotMemoryFactSchema = z
  .object({
    content: memoryFactContentSchema.optional(),
    tier: z.enum(BOT_MEMORY_TIERS).optional(),
    scope: z.enum(BOT_MEMORY_SCOPES).optional(),
  })
  .refine(
    (change) =>
      change.content !== undefined || change.tier !== undefined || change.scope !== undefined,
    { params: { i18nKey: 'validation.required' } },
  );
export type UpdateBotMemoryFactDto = z.infer<typeof updateBotMemoryFactSchema>;

// As the database prints it, so one fact is not named twice.
const memoryFactIdSchema = uuidSchema.toLowerCase();
const memoryLineSchema = z.object({
  id: memoryFactIdSchema,
  content: memoryFactContentSchema,
  tier: z.enum(BOT_MEMORY_TIERS),
});
const memoryLinesMax = <Line extends z.ZodType>(line: Line) =>
  z.array(line).max(BOT_MEMORY_FACTS_MAX);

/**
 * `PATCH /bots/:id/memory`: the lines of the memory's document that the person
 * touched, saved together or not at all. A changed or removed fact names the
 * `updatedAt` it was read at (`seenAt`); an added one brings its own new id,
 * so a save sent twice adds it once. `after` is the line that one stands
 * under, null for the top; without it a changed line stays where it is, and an
 * added one goes on top.
 */
export const saveBotMemorySchema = z
  .object({
    changed: memoryLinesMax(
      memoryLineSchema.extend({
        seenAt: instantSchema,
        after: memoryFactIdSchema.nullable().optional(),
      }),
    ),
    added: memoryLinesMax(
      memoryLineSchema.extend({ after: memoryFactIdSchema.nullable().default(null) }),
    ),
    removed: memoryLinesMax(z.object({ id: memoryFactIdSchema, seenAt: instantSchema })),
  })
  .refine(
    ({ changed, added, removed }) => {
      const ids = [...changed, ...added, ...removed].map((line) => line.id);
      return new Set(ids).size === ids.length;
    },
    { params: { i18nKey: 'validation.invalid' } },
  );
export type SaveBotMemoryDto = z.infer<typeof saveBotMemorySchema>;

/**
 * A bot's turn: one message of yours and what the bot did with it. `queued`
 * waits for the bot's turn before it; one turn per bot runs at a time.
 */
export const BOT_TURN_STATUSES = ['queued', 'running', 'completed', 'cancelled', 'failed'] as const;
export type BotTurnStatus = (typeof BOT_TURN_STATUSES)[number];
/** How a turn ended. */
export type BotTurnEndedStatus = Exclude<BotTurnStatus, 'queued' | 'running'>;

/** How long a turn's model may send nothing, while none of its tools runs, before the turn fails `stalled`. */
export const BOT_TURN_IDLE_LIMIT_MS = Duration.minutes(5).toMilliseconds();

/**
 * Why a failed turn failed, as a kind the chat can act on: whether sending it
 * again can help, and what to do instead when it cannot. From Grok Bot's
 * failure lines. The words of the failure stay in the turn's `error`.
 *
 * - `rate_limit`: the provider said "not now"; it passes.
 * - `usage_limit`: the account's quota or credit is spent; it passes when the
 *   plan resets or is topped up, not on a retry.
 * - `credential`: the key or sign-in was refused; fixed in Settings.
 * - `refused`: the provider refused this request (its content, the model);
 *   the same request fails the same way.
 * - `unavailable`: the provider was down, overloaded or unreachable; it passes.
 * - `context`: the turn's context filled up past what compaction could free
 *   (a tool output or file too large for the window); the provider refused
 *   nothing, and the same request fills it the same way.
 * - `time_limit`, `step_limit`: the turn ran past its time or its model
 *   round trips. Turns have neither bound now, so a task can run for hours;
 *   older turns still carry them.
 * - `stalled`: the model sent nothing for `BOT_TURN_IDLE_LIMIT_MS` while no
 *   tool ran; it usually passes.
 * - `loop`: the turn kept making calls that changed nothing, past what its
 *   loop guard lets through; the same request goes round the same way.
 * - `adrift`: the turn made `BOT_TURN_NO_PROGRESS_CALLS` tool calls in a row
 *   without a word to the person or a steer from them; the same request
 *   churns the same way, so the person narrows it or says what to do next.
 * - `interrupted`: the worker running it stopped; sending it again runs it.
 * - `storage`: we could not save what the turn did (a write Postgres
 *   refused); ours, not the provider's, and sending it again may pass.
 * - `host_blocked`: the bot works on its home host, and that host's exec mode
 *   does not let a bot run there; it helps once the host allows it or the bot
 *   works in Oppenheimer.
 * - `other`: none of these, or not known.
 */
export const BOT_TURN_FAILURES = [
  'rate_limit',
  'usage_limit',
  'credential',
  'refused',
  'unavailable',
  'context',
  'time_limit',
  'step_limit',
  'stalled',
  'loop',
  'adrift',
  'interrupted',
  'storage',
  'host_blocked',
  'other',
] as const;
export type BotTurnFailure = (typeof BOT_TURN_FAILURES)[number];

/** Whether sending the same message again can succeed, for each kind of failure. */
export const BOT_TURN_FAILURE_RETRIES: Readonly<Record<BotTurnFailure, boolean>> = {
  rate_limit: true,
  usage_limit: false,
  credential: false,
  refused: false,
  unavailable: true,
  context: false,
  time_limit: false,
  step_limit: false,
  stalled: true,
  loop: false,
  adrift: false,
  interrupted: true,
  storage: true,
  host_blocked: false,
  other: true,
};

/**
 * Which of a bot's waiting turns runs first: yours, then what
 * other bots sent it, then work nobody waits on. Within a lane, the oldest
 * first.
 */
export const BOT_TURN_LANES = ['owner', 'bots', 'background'] as const;
export type BotTurnLane = (typeof BOT_TURN_LANES)[number];

/** A turn that has not ended: the chat shows it as working, and Stop applies to it. */
export const BOT_ACTIVE_TURN_STATUSES = [
  'queued',
  'running',
] as const satisfies readonly BotTurnStatus[];

/**
 * What the chat draws: your message, the bot's text, one activity line
 * per run of tool calls, and an `event`: something Oppenheimer tells the bot
 * on the person's behalf (an approval decided, and what the approved call
 * answered). An event opens the turn it starts, like a message of yours, but
 * the chat draws it as a small line, not as a message from you, and the bot
 * reads it back as a note from Oppenheimer.
 */
export const BOT_MESSAGE_ROLES = ['user', 'assistant', 'activity', 'event'] as const;
export type BotMessageRole = (typeof BOT_MESSAGE_ROLES)[number];

/**
 * What an `event` message says happened, for the chat to draw without reading
 * its words: an approval decided, how it went, and the card's line; a routine
 * that changed, ran or failed; a message from another bot, or its answer; or a
 * session the bot follows that needs it. The words stay in the message for the
 * bot.
 */
export const BOT_EVENT_OUTCOMES = ['approved', 'denied', 'stopped', 'failed'] as const;
export type BotEventOutcome = (typeof BOT_EVENT_OUTCOMES)[number];

/**
 * What became of a tool call that answered without an error and still did not
 * do what its name says, or may not have: `asked`, it is on a card and has not
 * run; `failed`, it was refused, never reached its host, ran and failed, came
 * back without what it went for (a page, a forecast), or nothing said whether
 * it went through (a silent host, a page that did not confirm).
 */
export const BOT_STEP_OUTCOMES = ['asked', 'failed'] as const;
export type BotStepOutcomeKind = (typeof BOT_STEP_OUTCOMES)[number];

export interface BotApprovalEvent {
  kind: 'approval';
  outcome: BotEventOutcome;
  /** The approved or denied call's tool. */
  tool: string;
  /** The card's line: what the call does, in words. */
  summary: string;
  /** The session the approved call started, wrote to or answered, or may have when it `failed` unconfirmed, for the chat to link to; null when it reached none, and until it has run. */
  sessionId: string | null;
  /**
   * The card it decided, so a chat that drew the decision early (from the
   * stream's `approval_resolved`) knows the stored line is the same one.
   * Absent on lines written before it was kept.
   */
  approvalId?: string;
  /** Why an approved call did not do its work, on one line; absent when it did, and on older lines. */
  reason?: string;
  /** The same as a code, to say in the reader's language; absent when only the words say it: a system's own, or a tool's refusal. */
  cause?: BotStepCause;
  /**
   * Which of an approved call's two lines this is: `started` opens the short
   * turn where the bot says it is on it, written with the yes while the call
   * runs; `finished` opens the turn that reports how it went. Absent on a no,
   * and on lines written before the call had two.
   */
  stage?: BotApprovalEventStage;
}

/** An approved call's two lines: the yes, while it runs, and how it went. */
export const BOT_APPROVAL_EVENT_STAGES = ['started', 'finished'] as const;
export type BotApprovalEventStage = (typeof BOT_APPROVAL_EVENT_STAGES)[number];

/** How a card of questions was decided: answered, or dismissed. */
export const BOT_QUESTION_OUTCOMES = ['answered', 'dismissed'] as const;
export type BotQuestionOutcome = (typeof BOT_QUESTION_OUTCOMES)[number];

/** A card of questions decided (`ask_user`): how, its line, and each answer. */
export interface BotQuestionEvent {
  kind: 'question';
  outcome: BotQuestionOutcome;
  /** The card's line: its first question, and how many follow. */
  summary: string;
  /** Each question and its answer in words; empty when dismissed. */
  answers: BotAnsweredQuestion[];
}

/** How a form was decided: submitted, or dismissed. */
export const BOT_FORM_OUTCOMES = ['submitted', 'dismissed'] as const;
export type BotFormOutcome = (typeof BOT_FORM_OUTCOMES)[number];

/** A form decided (`ask_form`): how, its title, and what was sent, field by field. */
export interface BotFormEvent {
  kind: 'form';
  outcome: BotFormOutcome;
  /** The form's title, its line in the chat. */
  title: string;
  /** Each field's label and the value sent, in words; empty when dismissed. */
  values: BotSubmittedFormValue[];
}

/** One field of a submitted form, as the chat shows it: its label and what was sent. */
export interface BotSubmittedFormValue {
  label: string;
  /** What was sent, in words; empty when an optional field was left blank. */
  value: string;
}

/** One answered question of an `ask_user` card, as the chat shows it. */
export interface BotAnsweredQuestion {
  question: string;
  /** The picked options' labels and the person's own words, joined. */
  answer: string;
}

/**
 * What happened to a routine, as one chat activity whatever path made it:
 * a change, a run, or a failure.
 */
export const BOT_ROUTINE_ACTIVITIES = [
  'saved',
  'changed',
  'paused',
  'resumed',
  'deleted',
  'ran',
  'failed',
] as const;
export type BotRoutineActivity = (typeof BOT_ROUTINE_ACTIVITIES)[number];

export interface BotRoutineEvent {
  kind: 'routine';
  activity: BotRoutineActivity;
  /** The routine: an automation whose run target is the bot. */
  automationId: string;
  /** The run, for an activity that has one (`ran`, `failed`). */
  runId: string | null;
  /** The routine's name at the time. */
  name: string;
  /** Why, as a code, for `paused` (its paused reason) and `failed` (a skip reason, or `expired`). */
  reason: string | null;
}

/**
 * A session a bot is subscribed to woke it: the task it delegated needs input,
 * ended, failed, was stopped or expired. The ids and names are Oppenheimer's
 * record, never the session's words.
 */
export const BOT_SESSION_WAKE_STATES = [
  'requires_action',
  'completed',
  'failed',
  'cancelled',
  'expired',
] as const;
export type BotSessionWakeState = (typeof BOT_SESSION_WAKE_STATES)[number];

/**
 * What a session event says: a task's wake state; `matched`, its terminal
 * printed a line matching a watch's pattern; `stalled`, the silent stall
 * check found the task stuck before it reached any wake state; `progress`,
 * the regular look at a task still running; or `notice`, its agent sent a
 * line (`runner sessions notify`).
 */
export const BOT_SESSION_EVENT_STATES = [
  ...BOT_SESSION_WAKE_STATES,
  'matched',
  'stalled',
  'progress',
  'notice',
] as const;
export type BotSessionEventState = (typeof BOT_SESSION_EVENT_STATES)[number];

export interface BotSessionEvent {
  kind: 'session';
  /** The subscription that woke the bot. */
  subscriptionId: string;
  sessionId: string;
  /** The session's name at the wake. */
  sessionName: string;
  /** Which of the session's tasks (its turn's number). */
  turn: number;
  /** What became of the task; `matched`, its terminal printed what the bot watches for; `stalled`; or `notice`, its agent sent a line. */
  state: BotSessionEventState;
  /**
   * For `matched`: the pattern the bot watches the terminal for, and how many
   * new lines have matched it so far. Never the text: it stays on the host.
   */
  match?: { pattern: string; count: number } | null;
}

/**
 * The GitHub events on a pull request that wake whoever follows it: a session's
 * agent that ran `runner sessions watch-pr`, or a bot subscribed with
 * `watch_pull_request`. Each is a type the GitHub adapter already normalizes a
 * delivery to.
 */
export const PULL_REQUEST_WAKE_EVENTS = [
  'check_failed',
  'check_passed',
  'review',
  'comment',
  'pr_merged',
] as const satisfies readonly GithubEventType[];
export type PullRequestWakeEvent = (typeof PULL_REQUEST_WAKE_EVENTS)[number];

/**
 * A pull request a bot is subscribed to woke it: what GitHub said happened,
 * from the event's metadata alone. The repository is the name it had when the
 * bot watched it; never a comment's or a review's words.
 */
export interface BotPullRequestEvent {
  kind: 'pull_request';
  /** The subscription that woke the bot. */
  subscriptionId: string;
  /** GitHub's repository id, as a string: it is a bigint. */
  githubRepoId: string;
  /** `owner/name`. */
  repository: string;
  number: number;
  /** What happened on it. */
  event: PullRequestWakeEvent;
}

/**
 * How the owner asked a bot on GitHub: `@oppenheimer <bot>` in a comment or a
 * review, or the label `bot:<bot>` on an issue or a pull request.
 */
export const BOT_GITHUB_ASK_VIAS = ['mention', 'label'] as const;
export type BotGithubAskVia = (typeof BOT_GITHUB_ASK_VIAS)[number];

/**
 * The owner asked the bot on GitHub, and its last words are posted back there
 * by Oppenheimer's GitHub App. Where it was asked, never what was written:
 * the words reach the bot as outside data, in the turn's prompt alone.
 */
export interface BotGithubAskEvent {
  kind: 'github_ask';
  via: BotGithubAskVia;
  /** The installation the answer is posted through, and the bot's tools read with. */
  installationId: string;
  /** GitHub's repository id, as a string: it is a bigint. */
  githubRepoId: string;
  /** `owner/name`. */
  repository: string;
  number: number;
  /** Whether `number` is a pull request's; null when GitHub did not say. */
  isPullRequest: boolean | null;
  /** The comment, review or issue the ask was made on; null when GitHub sent none. */
  url: string | null;
  /** The GitHub login that asked: the owner's. */
  actorLogin: string;
}

/**
 * What a bot following a project, or one milestone of it, can be woken by: the
 * changes Plan logs for a task, but its TODO days (`focused`), which are the
 * person's own planning and would wake it every morning. The bot names the ones it wants;
 * `BOT_TASK_WAKE_DEFAULT` is what it follows when it names none, where the task
 * stands rather than its words or its dates.
 */
export const BOT_TASK_WAKE_EVENTS = PLAN_TASK_CHANGE_KINDS;
export type BotTaskWakeEvent = (typeof BOT_TASK_WAKE_EVENTS)[number];
export const BOT_TASK_WAKE_DEFAULT = [
  'created',
  'status_changed',
  'completed',
  'reopened',
  'blocked',
  'unblocked',
  'deleted',
] as const satisfies readonly PlanTaskEventKind[];

/** What a bot follows on the plan: every task of a project, or those under one milestone. */
export const BOT_PLAN_WATCH_SCOPES = ['project', 'milestone'] as const;
export type BotPlanWatchScope = (typeof BOT_PLAN_WATCH_SCOPES)[number];

/**
 * A task on a project or milestone the bot follows changed: which task, what
 * Plan logged, and for a move the column it left and the one it is in. Never
 * its notes.
 */
export interface BotTaskEvent {
  kind: 'task';
  /** The subscription that woke the bot. */
  subscriptionId: string;
  scope: BotPlanWatchScope;
  projectId: string;
  milestoneId: string | null;
  taskId: string;
  /** The task's title at the change. */
  title: string;
  event: BotTaskWakeEvent;
  /** The column it left, for a move, a completion or a reopening; otherwise null. */
  from: TaskStatus | null;
  /** The column it is in after the change; null once it is deleted. */
  to: TaskStatus | null;
}

/**
 * A goal keeps a bot going (from Codex's and Grok Bot's goals): the person sets
 * one with `/goal <condition>`, or the bot with `set_goal`. It has no limit of
 * continuations since 2026-11-09: after each turn of it the next is queued,
 * until the bot calls `end_goal` and a reviewer, the bot's own model with no
 * tools, finds the condition met. It pauses, keeping its place, when a turn of
 * it fails, is stopped, goes `BOT_GOAL_IDLE_TURNS` turns without calling a
 * tool, spends its token budget, or the bot says it is blocked; the owner
 * resumes it. One goal per bot at a time; an ended goal is deleted. This is the
 * longest condition.
 */
export const BOT_GOAL_OBJECTIVE_MAX = 2_000;

/** Turns of a goal in a row that call no tool before it pauses as `no_progress` (Codex's empty turns). */
export const BOT_GOAL_IDLE_TURNS = 3;

/** The smallest token budget a goal takes; a smaller one could not fit one turn. */
export const BOT_GOAL_TOKEN_BUDGET_MIN = 50_000;

/**
 * Why a goal is paused: the bot said it cannot go on without the person, or
 * its home host does not let it run (`blocked`); its provider refused for a limit, quota or sign-in
 * (`usage_limit`); its turns stopped calling tools (`no_progress`); it spent
 * its token budget (`budget`); the person pressed Stop on a turn of it
 * (`stopped`); or a turn of it failed otherwise (`failed`).
 */
export const BOT_GOAL_PAUSE_REASONS = [
  'blocked',
  'usage_limit',
  'no_progress',
  'budget',
  'stopped',
  'failed',
] as const;
export type BotGoalPauseReason = (typeof BOT_GOAL_PAUSE_REASONS)[number];

/**
 * What a goal line says: a continuation opens a turn (`continued`, with the
 * reviewer's reason when it found the bot's claim not met yet); the others
 * say, outside any turn: the reviewer found the condition met (`met`) or out
 * of reach (`impossible`), the owner stopped it (`cleared`), a goal set
 * before 2026-11-09 ran out of continuations (`exhausted`), it stopped
 * (`stopped`, a code), it paused (`paused`, the pause reason) or the owner
 * resumed it (`resumed`).
 */
export const BOT_GOAL_ACTIVITIES = [
  'continued',
  'met',
  'impossible',
  'cleared',
  'exhausted',
  'stopped',
  'paused',
  'resumed',
] as const;
export type BotGoalActivity = (typeof BOT_GOAL_ACTIVITIES)[number];

export interface BotGoalEvent {
  kind: 'goal';
  activity: BotGoalActivity;
  goalId: string;
  /** The goal's objective at the time. */
  objective: string;
  /** For `continued`, which continuation this is; otherwise how many ran. */
  step: number;
  /** The goal's limit of continuations; null for a goal with none (every new goal: it runs until the bot says it is done). */
  limit: number | null;
  /**
   * Why: for `continued`, `met` and `impossible` the reviewer's reason in its
   * words (null when it could not say); for `stopped` a code, the status of
   * the turn that ended it; for `paused` its `BotGoalPauseReason`.
   */
  reason: string | null;
}

/**
 * What a loop line says (`/loop`): `ran` opens a run's
 * turn; the others say, outside any turn, how the loop ended when the bot
 * did not end it itself (its `end_loop` call is the record of that): the
 * owner stopped it (`cleared`), its 3 days ran out (`expired`), a run of it
 * failed or was stopped, or its owner lost access (`stopped`), or a
 * self-paced run did not say when to run next (`ended`).
 */
export const BOT_LOOP_ACTIVITIES = ['ran', 'cleared', 'expired', 'stopped', 'ended'] as const;
export type BotLoopActivity = (typeof BOT_LOOP_ACTIVITIES)[number];

export interface BotLoopEvent {
  kind: 'loop';
  activity: BotLoopActivity;
  loopId: string;
  /** The loop's prompt at the time. */
  prompt: string;
  /** Its interval in minutes; null when self-paced. */
  intervalMinutes: number | null;
  /** For `ran`, which run this is, the message that set it being the first; otherwise how many ran. */
  run: number;
  /** For `stopped`, a code: the status of the run that ended it, or `access_lost`. */
  reason: string | null;
}

/** The longest `about` a `check_back` call takes: what it waits on, in a sentence or two. */
export const BOT_CHECK_BACK_ABOUT_MAX = 300;

/**
 * Where a follow-up a bot promised with `check_back` stands: `active` while its
 * checks go on; `completed` once a check verified the condition; `cancelled`
 * by the person, the bot, or its owner losing access; `expired` when its
 * deadline passed without a verified success.
 */
export const BOT_FOLLOW_UP_STATUSES = ['active', 'completed', 'cancelled', 'expired'] as const;
export type BotFollowUpStatus = (typeof BOT_FOLLOW_UP_STATUSES)[number];

/**
 * What one timed check of a follow-up found: nothing moved, something moved,
 * the condition holds (with evidence), or the source could not be read. A
 * source that could not be read is never taken as a negative result.
 */
export const BOT_FOLLOW_UP_OUTCOMES = ['unchanged', 'changed', 'done', 'unverified'] as const;
export type BotFollowUpOutcome = (typeof BOT_FOLLOW_UP_OUTCOMES)[number];

/**
 * When a follow-up tells the person: `changes`, at every change it verifies
 * and at its end; `outcome`, only at its end (done or expired); `success`,
 * only when the condition holds.
 */
export const BOT_FOLLOW_UP_NOTIFY = ['changes', 'outcome', 'success'] as const;
export type BotFollowUpNotify = (typeof BOT_FOLLOW_UP_NOTIFY)[number];

/** The longest success condition a follow-up holds. */
export const BOT_FOLLOW_UP_CONDITION_MAX = 300;
/** The longest state a check records as verified. */
export const BOT_FOLLOW_UP_STATE_MAX = 300;
/** The longest evidence a check that found the condition met records. */
export const BOT_FOLLOW_UP_EVIDENCE_MAX = 500;

/** The most follow-ups one page of `GET /bots/:id/follow-ups` holds, and how many it holds unless asked. */
export const BOT_FOLLOW_UPS_PAGE_MAX = 50;

/**
 * `GET /bots/:id/follow-ups?status=&limit=&cursor=`: one page of a bot's
 * follow-ups, newest first, every status unless one is named. `cursor` is
 * the previous page's `meta.nextCursor`, opaque, for the same `status`.
 */
export const findBotFollowUpsSchema = z.object({
  status: z.enum(BOT_FOLLOW_UP_STATUSES).optional(),
  limit: z.coerce
    .number<number>()
    .int()
    .min(1)
    .max(BOT_FOLLOW_UPS_PAGE_MAX)
    .default(BOT_FOLLOW_UPS_PAGE_MAX),
  cursor: z.string().min(1).max(SHORT_LIST_CURSOR_MAX).optional(),
});
export type FindBotFollowUpsDto = z.infer<typeof findBotFollowUpsSchema>;

/** Where a bot's job on its host ended up (`opp job start`). */
export const BOT_JOB_EVENT_STATES = [
  'succeeded',
  'failed',
  'cancelled',
  'timed_out',
  'lost',
] as const;
export type BotJobState = (typeof BOT_JOB_EVENT_STATES)[number];

/**
 * A job the bot started on its host ended: the line that opens the turn it
 * wakes the bot with, in the conversation of the turn that started it.
 */
export interface BotJobEvent {
  kind: 'job';
  /** The job's id on its host (`j` and 12 hex digits). */
  jobId: string;
  name: string;
  /** Its command as one line. */
  command: string;
  state: BotJobState;
  /** Null when it never exited on its own (lost, ended for its time, cancelled). */
  exitCode: number | null;
  durationMs: number;
  /** The paths it moved into place in the bot's home. */
  published: string[];
}

/**
 * A bot checking back on something it delegated or waits on, from its own
 * `check_back` call: one line opening the
 * turn of each look. A chain is the looks at one follow-up, step 0 first,
 * named by the follow-up's id; a look staged before follow-ups were
 * rows is named by the turn that set it.
 */
export interface BotCheckBackEvent {
  kind: 'check_back';
  /** The looks at one thing: the id of the first look's call. */
  chainId: string;
  /** Which look of the chain this is, from 0. */
  step: number;
  /** When the chain's first look was set (ISO 8601): it stops 24 hours later. */
  chainStartedAt: string;
  /** What the bot is waiting on and what to look at, in its own words. */
  about: string;
  /**
   * Set on the turn that tells the person a follow-up ended without its
   * condition met (`expired`); absent on a look.
   */
  ended?: 'expired';
}

/** A bot's loop as the console reads it: `GET /bots/:id/loop`. */
export interface BotLoop {
  id: string;
  prompt: string;
  /** Null when self-paced. */
  intervalMinutes: number | null;
  /** The runs so far, the message that set it being the first. */
  runs: number;
  /** When the next run is due; null while a self-paced loop waits for the bot to say. */
  nextRunAt: string | null;
  expiresAt: string;
  createdAt: string;
}

/**
 * What a bot spends, for `/usage` (from Claude Code's `/usage`): its turns, by
 * the provider and model each ran on, and the calls it makes on its owner's key
 * outside them. Every count is the chat's as it stands: clearing the
 * conversation starts them again. Cache reads and writes are part of the input,
 * never on top of it.
 */
export const BOT_MODEL_CALL_PURPOSES = [
  'goal_review',
  'summary',
  'rule_review',
  'dream',
  'suggestion',
  'auto_review',
  'skill_review',
  'skill_curation',
] as const;
export type BotModelCallPurpose = (typeof BOT_MODEL_CALL_PURPOSES)[number];

export interface BotTokenCounts {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

/** A bot's turns on one model. */
export interface BotUsageModel extends BotTokenCounts {
  provider: BotProvider;
  model: string;
  turns: number;
}

/** A bot's calls outside its turns, for one purpose. */
export interface BotUsageBackground extends BotTokenCounts {
  purpose: BotModelCallPurpose;
  calls: number;
}

/** `GET /bots/:id/usage`. */
export interface BotUsage {
  /** When the chat's first turn was sent; null before one. */
  since: string | null;
  /** The turns that ran, whatever they ended as. */
  turns: number;
  /** How long they worked, summed, in milliseconds. */
  activeMs: number;
  models: BotUsageModel[];
  background: BotUsageBackground[];
}

/** A bot's goal as the console reads it: `GET /bots/:id/goal`. */
export interface BotGoal {
  id: string;
  objective: string;
  continuations: number;
  /** Its limit of continuations; null when it has none (every new goal: it runs until the bot says it is done). */
  limit: number | null;
  /** The tokens its turns have spent, and its budget; null when it has none. */
  tokensUsed: number;
  tokenBudget: number | null;
  /** Why it is paused, in the bot's or the reviewer's words where there are some; null while it runs. */
  paused: { reason: BotGoalPauseReason; note: string | null; at: string } | null;
  createdAt: string;
  /** A turn ended on a system's rate limit, and the goal goes on at `until`; null when nothing holds it. */
  waiting: { system: string; until: string } | null;
}

/**
 * Why a bot turn exists: a message (yours or another bot's), an approval's
 * decision, a card of questions answered or dismissed, a routine's run, a
 * session the bot is subscribed to, a goal it set itself, a loop's run, a
 * message of yours to the bot on a channel (your Telegram bot, or your spare
 * WhatsApp number), or your ask of it on GitHub: a mention in a comment, or a
 * `bot:<name>` label; or a look the bot asked for with `check_back`, at work
 * it delegated or waits on.
 */
export const BOT_TURN_ORIGINS = [
  'message',
  'approval',
  'question',
  'routine',
  'subscription',
  'goal',
  'loop',
  'telegram',
  'whatsapp',
  'slack',
  'github',
  'check_back',
] as const;
export type BotTurnOrigin = (typeof BOT_TURN_ORIGINS)[number];

/**
 * What the bots' ledger counts spend under: a turn's origin, or `background`
 * for a model call the bot made outside its turns (a goal's review, a
 * summary, a dream). The ledger outlives a cleared chat; it goes with the bot.
 */
export const BOT_LEDGER_ORIGINS = [...BOT_TURN_ORIGINS, 'background'] as const;
export type BotLedgerOrigin = (typeof BOT_LEDGER_ORIGINS)[number];

/** The cards a bot puts to its owner, as the ledger keeps their outcome. */
export const BOT_DECISION_KINDS = ['approval', 'question', 'form'] as const;
export type BotDecisionKind = (typeof BOT_DECISION_KINDS)[number];

/**
 * How a card ended: its own final status (an approval's, a card of
 * questions', a form's), or `cleared` when the chat was cleared while it waited.
 */
export const BOT_DECISION_OUTCOMES = [
  'approved',
  'denied',
  'expired',
  'failed',
  'answered',
  'dismissed',
  'submitted',
  'cleared',
] as const;
export type BotDecisionOutcome = (typeof BOT_DECISION_OUTCOMES)[number];

/**
 * How a goal ended: the bot met it (or said so from another turn), it
 * stopped on its own (access lost), the owner stopped it or cleared the chat
 * (`cleared`), it ran out of continuations, or a new goal replaced it. A
 * reviewer's "impossible" pauses a goal; it does not end it.
 */
export const BOT_GOAL_ENDINGS = ['met', 'stopped', 'cleared', 'exhausted', 'replaced'] as const;
export type BotGoalEnding = (typeof BOT_GOAL_ENDINGS)[number];

/**
 * The turns a person is waiting on: one they started by writing (in the
 * console, on Telegram, WhatsApp or Slack), or by deciding a card. A routine's
 * run, a wake and a goal's continuation run with nobody there, so a tool
 * that needs someone to answer is not offered on them.
 */
export const BOT_ATTENDED_ORIGINS = [
  'message',
  'approval',
  'question',
  'telegram',
  'whatsapp',
  'slack',
] as const satisfies readonly BotTurnOrigin[];

/**
 * The origins of a turn asked from outside the console, on a channel: its
 * conversation is that channel's chat with the bot, and its last words are
 * sent back there when it ends.
 */
export const BOT_CHANNEL_ORIGINS = [
  'telegram',
  'whatsapp',
  'slack',
] as const satisfies readonly BotTurnOrigin[];
export type BotChannelOrigin = (typeof BOT_CHANNEL_ORIGINS)[number];

/** Whether a turn of this origin answers on a channel rather than in the console. */
export function isChannelOrigin(origin: BotTurnOrigin): origin is BotChannelOrigin {
  return (BOT_CHANNEL_ORIGINS as readonly BotTurnOrigin[]).includes(origin);
}

/**
 * How a bot's answer to another bot's `ask_bot` came back: its turn ended with
 * an answer, failed, or was stopped.
 */
export const BOT_REPLY_OUTCOMES = ['answered', 'failed', 'cancelled'] as const;
export type BotReplyOutcome = (typeof BOT_REPLY_OUTCOMES)[number];

/**
 * How one of a bot's subagents ended: it answered, failed, was stopped with the
 * turn, or ran out of its time.
 */
export const BOT_SUBAGENT_STATUSES = ['completed', 'failed', 'cancelled', 'timed_out'] as const;
export type BotSubagentStatus = (typeof BOT_SUBAGENT_STATUSES)[number];

/**
 * One subagent a `delegate` call ran inside the turn: the task it was given,
 * how it ended and why, what it answered, the tools it called, in
 * order, and what it cost.
 */
export interface BotSubagentRun {
  task: string;
  status: BotSubagentStatus;
  /** Its answer, cut short; on a failure, why in English, then what it had written. Empty when it said nothing. */
  result: string;
  /** Why it did not finish, as a code; absent when only `result` says it. */
  cause?: BotStepCause;
  /** With `cause`: what it had written, without why. */
  written?: string;
  /** The tools it called, by name, in the order it called them. */
  toolCalls: string[];
  inputTokens: number;
  outputTokens: number;
  /**
   * How much of `inputTokens` it read from the provider's prompt cache, and
   * wrote to it; absent on a run recorded before they were kept.
   */
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  durationMs: number;
}

/**
 * Where one of a `delegate` call's children is while the call runs: waiting
 * for a slot, running, or ended as a {@link BotSubagentStatus}.
 */
export const BOT_SUBAGENT_PROGRESS_STATES = [
  'queued',
  'running',
  ...BOT_SUBAGENT_STATUSES,
] as const;
export type BotSubagentProgressState = (typeof BOT_SUBAGENT_PROGRESS_STATES)[number];

/** The most of a child's task a progress frame carries: enough for its line. */
export const BOT_SUBAGENT_PROGRESS_TASK_MAX = 300;

/**
 * One child of a running `delegate` call, as the chat shows it live: its
 * task, where it is, the tools it has called so far, in order, when it
 * started and, once it has ended, how long it took. The stored
 * {@link BotSubagentRun} replaces it when the call ends.
 */
export const botSubagentProgressSchema = z.object({
  task: z.string().max(BOT_SUBAGENT_PROGRESS_TASK_MAX),
  state: z.enum(BOT_SUBAGENT_PROGRESS_STATES),
  toolCalls: z.array(z.string()),
  /** Null while it waits for a slot. */
  startedAt: instantSchema.nullable(),
  /** Null until it has ended. */
  durationMs: z.number().int().nonnegative().nullable(),
});
export type BotSubagentProgress = z.infer<typeof botSubagentProgressSchema>;

/**
 * A message another bot sent this one through `message_bot` or `ask_bot`. The
 * sender is the bot whose turn made the call, as Oppenheimer recorded it, never
 * a name the message claims; its name is the one it had when it sent. The words
 * are the message's content.
 */
export interface BotPeerMessageEvent {
  kind: 'bot_message';
  /** Null once the sending bot is deleted. */
  fromBotId: string | null;
  fromBotName: string;
  /** Sent with `ask_bot`: this bot's answer goes back to the sender. */
  expectsReply: boolean;
}

/** The answer to an `ask_bot` call, delivered to the bot that asked. */
export interface BotPeerReplyEvent {
  kind: 'bot_reply';
  /** The bot that answered; null once it is deleted. */
  fromBotId: string | null;
  fromBotName: string;
  outcome: BotReplyOutcome;
}

/** A dream rewrote the bot's memory, or the owner undid it. */
export interface BotDreamEvent {
  kind: 'dream';
  activity: BotDreamActivity;
  dreamId: string;
  factsBefore: number;
  factsAfter: number;
}

/**
 * A turn folded what it had read into a summary to stay inside its window: the
 * tokens the next call would have been sent, before and after, as the engine
 * estimated them.
 */
export interface BotCompactionEvent {
  kind: 'compaction';
  tokensBefore: number;
  tokensAfter: number;
}

export type BotMessageEvent =
  | BotApprovalEvent
  | BotQuestionEvent
  | BotFormEvent
  | BotRoutineEvent
  | BotPeerMessageEvent
  | BotPeerReplyEvent
  | BotSessionEvent
  | BotPullRequestEvent
  | BotGithubAskEvent
  | BotTaskEvent
  | BotGoalEvent
  | BotLoopEvent
  | BotCheckBackEvent
  | BotJobEvent
  | BotDreamEvent
  | BotCompactionEvent;

/**
 * A message's length in characters: room for a pasted log or file of a
 * thousand lines or more (about 20k tokens), and short of the history a turn
 * re-sends (`BOT_HISTORY_TOKEN_BUDGET`, 24k tokens), so one message never
 * outgrows the history on its own. The turn it starts reads it whole; once
 * the conversation folds (`bot-summary.policy`), a paste over the 9k tokens
 * a fold keeps is read through the summary.
 */
export const BOT_MESSAGE_MAX = 80_000;
/** The most messages one conversation read returns, newest first. */
export const BOT_CONVERSATION_PAGE_MAX = 200;
export const BOT_CONVERSATION_PAGE_DEFAULT = 100;

/**
 * The images a message may carry: the four formats every
 * provider that reads images takes, at most `BOT_IMAGE_MAX_BYTES` each (the
 * strictest provider's limit, Anthropic's), `BOT_MESSAGE_IMAGES_MAX` a message.
 */
export const BOT_IMAGE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const;
export type BotImageMimeType = (typeof BOT_IMAGE_MIME_TYPES)[number];
export const BOT_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const BOT_MESSAGE_IMAGES_MAX = 4;
/** An attachment's file name as it is kept: enough to recognise it, never a path. */
export const BOT_ATTACHMENT_NAME_MAX = 255;

/** An image a message carries, as the chat shows it. */
export interface BotAttachment {
  id: string;
  mimeType: BotImageMimeType;
  sizeBytes: number;
  name: string;
}

/**
 * `POST /bots/:id/messages`: what you say to the bot. Words, images uploaded
 * to `POST /bots/:id/attachments` and not sent yet, or both; never neither.
 */
export const sendBotMessageSchema = z
  .object({
    content: z.string().trim().max(BOT_MESSAGE_MAX).default(''),
    attachmentIds: z.array(uuidSchema).max(BOT_MESSAGE_IMAGES_MAX).default([]),
    /**
     * The sender's IANA time zone, from their browser. The turn tells the bot
     * the time there, so "tomorrow at 9" means the sender's 9. UTC when absent.
     */
    timeZone: timeZoneSchema.optional(),
    /**
     * Steer the turn under way (Codex's `turn/steer`): the running turn takes
     * the message at its next tool call, rather than it waiting for its own
     * turn. One that turn never reaches runs as a turn of its own, as does a
     * message that carries images, which the running turn would not read.
     */
    steer: z.boolean().default(false),
  })
  .refine((body) => body.content.length > 0 || body.attachmentIds.length > 0, {
    path: ['content'],
    params: { i18nKey: 'validation.required' },
  })
  .refine((body) => new Set(body.attachmentIds).size === body.attachmentIds.length, {
    path: ['attachmentIds'],
  });
export type SendBotMessageDto = z.infer<typeof sendBotMessageSchema>;

/**
 * `GET /bots/:id/conversation`: the newest `limit` messages, oldest first; with
 * `before`, the `limit` messages just older than that one, for a chat
 * scrolled up past its window.
 */
export const findBotConversationSchema = z.object({
  limit: z.coerce
    .number<number>()
    .int()
    .min(1)
    .max(BOT_CONVERSATION_PAGE_MAX)
    .default(BOT_CONVERSATION_PAGE_DEFAULT),
  /** A message of the chat, the oldest the reader holds: the page ends just before it. */
  before: uuidSchema.optional(),
});
export type FindBotConversationDto = z.infer<typeof findBotConversationSchema>;

/** A routine's name and prompt, as long as the bot's own `update_routine` tool takes them. */
export const BOT_ROUTINE_NAME_MAX = 200;
export const BOT_ROUTINE_PROMPT_MAX = 8_000;

/**
 * The Routines tab's Edit dialog: the two fields a person types. When it runs
 * (its triggers) is still the chat's, through the bot's own tool.
 */
export const botRoutineTaskSchema = z.object({
  name: z.string().trim().min(1).max(BOT_ROUTINE_NAME_MAX),
  prompt: z.string().trim().min(1).max(BOT_ROUTINE_PROMPT_MAX),
});
export type BotRoutineTaskDto = z.infer<typeof botRoutineTaskSchema>;

/**
 * `PATCH /bots/:id/routines/:routineId`: the Routines tab's switch and its
 * Edit dialog. Any of the three, at least one; what is absent stays as it is.
 */
export const updateBotRoutineSchema = botRoutineTaskSchema
  .partial()
  .extend({ enabled: z.boolean().optional() })
  .refine(
    (body) => body.enabled !== undefined || body.name !== undefined || body.prompt !== undefined,
    { path: ['enabled'], params: { i18nKey: 'validation.required' } },
  );
export type UpdateBotRoutineDto = z.infer<typeof updateBotRoutineSchema>;

/**
 * A new URL for a routine's webhook, from its Routines tab: `signed` also
 * issues a signing secret every request must then be signed with. Left out,
 * the URL is signed whenever the deployment can keep the secret
 * (`BOTS_PROVIDER_KEY`). URLs already issued keep what they were issued with.
 */
export const issueRoutineWebhookSchema = z.object({ signed: z.boolean().optional() });
export type IssueRoutineWebhookDto = z.infer<typeof issueRoutineWebhookSchema>;

/**
 * A Needs input card: one call of an asking tool, waiting for the owner.
 * `pending` until they decide; `approved` once the call did its work on their
 * yes, `failed` when it did not or nothing confirmed that it did; `denied`; `expired` when they wrote to the
 * bot instead of answering.
 */
export const BOT_APPROVAL_STATUSES = [
  'pending',
  'approved',
  'denied',
  'expired',
  'failed',
] as const;
export type BotApprovalStatus = (typeof BOT_APPROVAL_STATUSES)[number];

/**
 * What a card may offer, in the order it offers them: a
 * yes to this call; a yes that stands for the call's subject, or for the
 * tool; a no the bot is told about and carries on from; and a no that stops
 * the turn, the bot getting no turn back. The API chooses which a card offers
 * (`availableDecisions`) and accepts only those.
 */
export const BOT_APPROVAL_DECISIONS = [
  'approve',
  'approve_for_subject',
  'approve_always',
  'deny',
  'stop',
] as const;
export type BotApprovalDecision = (typeof BOT_APPROVAL_DECISIONS)[number];

/** How a card closed, as the stream says it (`approval_resolved`): decided, or retired. */
export const BOT_APPROVAL_RESOLUTIONS = ['approved', 'denied', 'stopped', 'expired'] as const;
export type BotApprovalResolution = (typeof BOT_APPROVAL_RESOLUTIONS)[number];

/** What the person may add to a decision: why they denied it, or what to do instead. */
export const BOT_APPROVAL_NOTE_MAX = 1_000;

/**
 * How far a yes reaches: `once`, this call only; `tool`,
 * every call of the tool from now on (the tool becomes Allow); `subject`,
 * every call of the tool on the same thing (this repository, this session),
 * offered only when the card names one. A tool that is per call only offers
 * `once` alone.
 */
export const BOT_APPROVAL_REACHES = ['once', 'tool', 'subject'] as const;
export type BotApprovalReach = (typeof BOT_APPROVAL_REACHES)[number];

/**
 * A card of questions a bot put to its owner (`ask_user`): `pending` until they
 * answer it or dismiss it, `expired` when they wrote to the bot instead.
 * Nothing runs on it; the answers go to the bot.
 */
export const BOT_QUESTION_STATUSES = ['pending', 'answered', 'dismissed', 'expired'] as const;
export type BotQuestionStatus = (typeof BOT_QUESTION_STATUSES)[number];

/** How many questions one `ask_user` card holds. */
export const BOT_QUESTIONS_MAX = 4;
/** How many options one question offers, at least and at most. */
export const BOT_QUESTION_OPTIONS_MIN = 2;
export const BOT_QUESTION_OPTIONS_MAX = 4;
export const BOT_QUESTION_TEXT_MAX = 300;
/** The short tag over a question ("Scope"). */
export const BOT_QUESTION_HEADER_MAX = 16;
export const BOT_QUESTION_OPTION_LABEL_MAX = 80;
export const BOT_QUESTION_OPTION_DESCRIPTION_MAX = 200;
/** How long an answer in the person's own words may be. */
export const BOT_QUESTION_ANSWER_MAX = 1_000;

/**
 * One question of an `ask_user` card, the shape Claude Code's
 * `AskUserQuestion` has: a tag, the question, two to four options, and
 * whether several may be picked. The person may always answer in their own
 * words instead.
 */
export const botQuestionSchema = z.object({
  header: z.string().trim().max(BOT_QUESTION_HEADER_MAX).nullable().default(null),
  question: z.string().trim().min(1).max(BOT_QUESTION_TEXT_MAX),
  multiSelect: z.boolean().default(false),
  options: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(BOT_QUESTION_OPTION_LABEL_MAX),
        description: z
          .string()
          .trim()
          .max(BOT_QUESTION_OPTION_DESCRIPTION_MAX)
          .nullable()
          .default(null),
      }),
    )
    .min(BOT_QUESTION_OPTIONS_MIN)
    .max(BOT_QUESTION_OPTIONS_MAX),
});
export type BotQuestion = z.output<typeof botQuestionSchema>;

/** An `ask_user` card's questions, as the bot asked them. */
export const botQuestionsSchema = z.array(botQuestionSchema).min(1).max(BOT_QUESTIONS_MAX);

/** One question's answer: the options picked, by index, and the person's own words. */
export const botQuestionAnswerSchema = z.object({
  picks: z
    .array(
      z
        .number()
        .int()
        .min(0)
        .max(BOT_QUESTION_OPTIONS_MAX - 1),
    )
    .max(BOT_QUESTION_OPTIONS_MAX),
  other: z.string().trim().max(BOT_QUESTION_ANSWER_MAX).nullable().default(null),
});
export type BotQuestionAnswer = z.output<typeof botQuestionAnswerSchema>;

/** `POST /bots/:id/questions/:questionId/answer`: one answer per question, in order. */
export const answerBotQuestionSchema = z.object({
  answers: z.array(botQuestionAnswerSchema).min(1).max(BOT_QUESTIONS_MAX),
});
export type AnswerBotQuestionDto = z.infer<typeof answerBotQuestionSchema>;

/** `POST /bots/:id/questions/:questionId/dismiss`: why not, optionally. */
export const dismissBotQuestionSchema = z.object({
  note: z.string().trim().max(BOT_APPROVAL_NOTE_MAX).optional(),
});
export type DismissBotQuestionDto = z.infer<typeof dismissBotQuestionSchema>;

/**
 * A form a bot asked its owner to fill (`ask_form`): `pending` until they
 * submit it or dismiss it, `expired` when they wrote to the bot instead.
 * Nothing runs on it; the values go to the bot.
 */
export const BOT_FORM_STATUSES = ['pending', 'submitted', 'dismissed', 'expired'] as const;
export type BotFormStatus = (typeof BOT_FORM_STATUSES)[number];

/** What a field takes: a line, a paragraph, a number, one of a list, an address, a day. */
export const BOT_FORM_FIELD_KINDS = [
  'text',
  'textarea',
  'number',
  'select',
  'email',
  'date',
] as const;
export type BotFormFieldKind = (typeof BOT_FORM_FIELD_KINDS)[number];

/** How many fields one form holds. */
export const BOT_FORM_FIELDS_MIN = 1;
export const BOT_FORM_FIELDS_MAX = 8;
export const BOT_FORM_TITLE_MAX = 120;
export const BOT_FORM_DESCRIPTION_MAX = 500;
export const BOT_FORM_SUBMIT_LABEL_MAX = 32;
/** A field's id: what the bot reads its value by (`repo`, `due_date`). */
export const BOT_FORM_FIELD_ID_PATTERN = /^[a-z][a-z0-9_]{0,31}$/;
export const BOT_FORM_FIELD_LABEL_MAX = 80;
export const BOT_FORM_FIELD_PLACEHOLDER_MAX = 120;
/** How many options a `select` offers, at least and at most. */
export const BOT_FORM_SELECT_OPTIONS_MIN = 2;
export const BOT_FORM_SELECT_OPTIONS_MAX = 12;
export const BOT_FORM_SELECT_OPTION_MAX = 80;
/** How long a `text` or `email` value may be, and a `textarea`'s. */
export const BOT_FORM_TEXT_MAX = 300;
export const BOT_FORM_TEXTAREA_MAX = 2_000;
/** A `date` field's value: a calendar day, `YYYY-MM-DD`. */
export const BOT_FORM_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const botFormFieldBase = {
  id: z.string().regex(BOT_FORM_FIELD_ID_PATTERN),
  label: z.string().trim().min(1).max(BOT_FORM_FIELD_LABEL_MAX),
  placeholder: z.string().trim().max(BOT_FORM_FIELD_PLACEHOLDER_MAX).nullable().default(null),
  required: z.boolean().default(false),
};

/**
 * One field of a form, by what it takes. A `number` may bound its value; a
 * `select` lists its options, and its value is one of them. A default fills
 * the field before the person edits it. Whether the ids are distinct, the
 * bounds in order and the default a value the field takes is the API's to
 * answer, over the whole form.
 */
export const botFormFieldSchema = z.discriminatedUnion('kind', [
  z.object({
    ...botFormFieldBase,
    kind: z.literal('text'),
    default: z.string().trim().max(BOT_FORM_TEXT_MAX).nullable().default(null),
  }),
  z.object({
    ...botFormFieldBase,
    kind: z.literal('textarea'),
    default: z.string().trim().max(BOT_FORM_TEXTAREA_MAX).nullable().default(null),
  }),
  z.object({
    ...botFormFieldBase,
    kind: z.literal('email'),
    default: z.string().trim().max(BOT_FORM_TEXT_MAX).nullable().default(null),
  }),
  z.object({
    ...botFormFieldBase,
    kind: z.literal('date'),
    default: z.string().regex(BOT_FORM_DATE_PATTERN).nullable().default(null),
  }),
  z.object({
    ...botFormFieldBase,
    kind: z.literal('number'),
    min: z.number().finite().nullable().default(null),
    max: z.number().finite().nullable().default(null),
    default: z.number().finite().nullable().default(null),
  }),
  z.object({
    ...botFormFieldBase,
    kind: z.literal('select'),
    options: z
      .array(z.string().trim().min(1).max(BOT_FORM_SELECT_OPTION_MAX))
      .min(BOT_FORM_SELECT_OPTIONS_MIN)
      .max(BOT_FORM_SELECT_OPTIONS_MAX),
    default: z.string().trim().max(BOT_FORM_SELECT_OPTION_MAX).nullable().default(null),
  }),
]);
export type BotFormField = z.output<typeof botFormFieldSchema>;

/** A form as the bot asked it: a title, what it is for, its fields, and the button's word. */
export const botFormSpecSchema = z.object({
  title: z.string().trim().min(1).max(BOT_FORM_TITLE_MAX),
  description: z.string().trim().max(BOT_FORM_DESCRIPTION_MAX).nullable().default(null),
  fields: z.array(botFormFieldSchema).min(BOT_FORM_FIELDS_MIN).max(BOT_FORM_FIELDS_MAX),
  submitLabel: z.string().trim().max(BOT_FORM_SUBMIT_LABEL_MAX).nullable().default(null),
});
export type BotFormSpec = z.output<typeof botFormSpecSchema>;

/** One field's value as sent: words, a number, or nothing for a field left blank. */
export const botFormValueSchema = z.union([
  z.string().max(BOT_FORM_TEXTAREA_MAX),
  z.number().finite(),
  z.null(),
]);
export type BotFormValue = z.output<typeof botFormValueSchema>;

/** A form's values, by field id. */
export type BotFormValues = Record<string, BotFormValue>;

/**
 * `POST /bots/:id/forms/:formId/submit`: a value per field id. Whether each
 * fits its field (required, bounds, an option it lists) is the API's to
 * answer against the form.
 */
export const submitBotFormSchema = z.object({
  values: z.record(z.string().regex(BOT_FORM_FIELD_ID_PATTERN), botFormValueSchema),
});
export type SubmitBotFormDto = z.infer<typeof submitBotFormSchema>;

/** Whether words read as a number a form takes. */
function isFormNumber(text: string): boolean {
  return text !== '' && Number.isFinite(Number(text));
}

/**
 * One field's input as a person types it (always words, `''` for nothing),
 * checked the way the API reads the value it becomes: required, a number
 * within its bounds, an option it lists, an address, a day. The API decides
 * again on what is sent; this is what lets the form say so before.
 */
function formFieldInputSchema(field: BotFormField): z.ZodType<string, string> {
  const base = z.string().trim();
  const filled = field.required ? base.min(1) : base;
  switch (field.kind) {
    case 'text':
      return filled.pipe(z.string().max(BOT_FORM_TEXT_MAX));
    case 'textarea':
      return filled.pipe(z.string().max(BOT_FORM_TEXTAREA_MAX));
    case 'email':
      return filled.pipe(z.union([z.literal(''), z.string().max(BOT_FORM_TEXT_MAX).email()]));
    case 'date':
      return filled.refine((text) => text === '' || BOT_FORM_DATE_PATTERN.test(text), {
        params: { i18nKey: 'validation.date' },
      });
    case 'select':
      return filled.refine((text) => text === '' || field.options.includes(text), {
        params: { i18nKey: 'validation.choice' },
      });
    case 'number': {
      const { min, max } = field;
      return filled
        .refine((text) => text === '' || isFormNumber(text), {
          params: { i18nKey: 'validation.invalid' },
        })
        .refine((text) => text === '' || min === null || Number(text) >= min, {
          params: { i18nKey: 'validation.min', min },
        })
        .refine((text) => text === '' || max === null || Number(text) <= max, {
          params: { i18nKey: 'validation.max', max },
        });
    }
  }
}

/** A form's inputs as the person fills them: one entry of words per field id. */
export function botFormInputSchema(
  spec: BotFormSpec,
): z.ZodObject<Record<string, z.ZodType<string, string>>> {
  return z.object(
    Object.fromEntries(spec.fields.map((field) => [field.id, formFieldInputSchema(field)])),
  );
}

/** `POST /bots/:id/forms/:formId/dismiss`: why not, optionally. */
export const dismissBotFormSchema = z.object({
  note: z.string().trim().max(BOT_APPROVAL_NOTE_MAX).optional(),
});
export type DismissBotFormDto = z.infer<typeof dismissBotFormSchema>;

/**
 * `POST /bots/:id/approvals/:approvalId/decision`: one of the card's
 * `availableDecisions`. `reach` is the older way to say how far a yes goes
 * (`approve` with `tool` is `approve_always`, with `subject`
 * `approve_for_subject`); a no ignores it.
 */
export const decideBotApprovalSchema = z.object({
  decision: z.enum(BOT_APPROVAL_DECISIONS),
  note: z.string().trim().max(BOT_APPROVAL_NOTE_MAX).optional(),
  reach: z.enum(BOT_APPROVAL_REACHES).default('once'),
});

/**
 * What a bot may do with one tool, set by its owner in Settings →
 * Permissions or in the panel beside its chat: `allow` runs without asking, `ask` raises a
 * Needs input card, `off` takes the tool away (the model never sees it). A
 * tool with no setting follows the bot's preset and the tool's own default.
 */
export const BOT_TOOL_DECISIONS = ['allow', 'ask', 'off'] as const;
export type BotToolDecision = (typeof BOT_TOOL_DECISIONS)[number];

/**
 * The groups a bot's tools are listed under, in order: where it acts for
 * you first, then the web, and last what it does to itself.
 */
export const BOT_TOOL_GROUPS = [
  'sessions',
  'plan',
  'github',
  'mail',
  'whatsapp',
  'telegram',
  'automations',
  'bots',
  'web',
  'self',
] as const;
export type BotToolGroup = (typeof BOT_TOOL_GROUPS)[number];

/** The groups, as a route takes one. */
export const botToolGroupSchema = z.enum(BOT_TOOL_GROUPS);

/**
 * `PUT /bots/:id/permissions/tools/:tool`, and the same for a whole group at
 * `/permissions/groups/:group`: a decision, or `default` to drop the setting.
 */
export const setBotToolDecisionSchema = z.object({
  decision: z.enum([...BOT_TOOL_DECISIONS, 'default']),
});
export type SetBotToolDecisionDto = z.infer<typeof setBotToolDecisionSchema>;
/** What an owner picks for a tool or a group: a decision, or `default`. */
export type BotToolChoice = SetBotToolDecisionDto['decision'];

/**
 * A plain-language rule a reviewer reads before an asking call: `allow` lets a
 * matching call run without a card, `ask` makes one ask even where it would
 * not. When both match, `ask` wins.
 */
export const BOT_PERMISSION_RULE_EFFECTS = ['allow', 'ask'] as const;
export type BotPermissionRuleEffect = (typeof BOT_PERMISSION_RULE_EFFECTS)[number];

/** One rule's words: a sentence, never a policy document. */
export const BOT_PERMISSION_RULE_MAX = 280;
/** Rules one bot may hold, both kinds together: the reviewer reads them all on every call. */
export const BOT_PERMISSION_RULES_MAX = 20;
/** Standing grants one bot may hold for single subjects (`reach: 'subject'`). */
export const BOT_TOOL_GRANTS_MAX = 100;

/** `POST /bots/:id/permissions/rules`. */
export const createBotPermissionRuleSchema = z.object({
  effect: z.enum(BOT_PERMISSION_RULE_EFFECTS),
  text: z.string().trim().min(1).max(BOT_PERMISSION_RULE_MAX),
});
export type CreateBotPermissionRuleDto = z.infer<typeof createBotPermissionRuleSchema>;
export type DecideBotApprovalDto = z.infer<typeof decideBotApprovalSchema>;

/**
 * The decision a `decideBotApprovalSchema` body names, the older shape read
 * once at the edge: `approve` with `reach` `tool` is `approve_always`, with
 * `subject` `approve_for_subject`. A named decision wins over a reach.
 */
export function namedBotApprovalDecision({
  decision,
  reach,
}: Pick<DecideBotApprovalDto, 'decision' | 'reach'>): BotApprovalDecision {
  if (decision !== 'approve') return decision;
  if (reach === 'tool') return 'approve_always';
  if (reach === 'subject') return 'approve_for_subject';
  return 'approve';
}

/** What the console's Deny asks for: the note alone, optional. */
export const denyBotApprovalSchema = decideBotApprovalSchema.pick({ note: true });
export type DenyBotApprovalDto = z.infer<typeof denyBotApprovalSchema>;

/** The most approvals one page of `GET /bots/:id/approvals` holds, and how many it holds unless asked. */
export const BOT_APPROVALS_PAGE_MAX = 50;

/**
 * `GET /bots/:id/approvals?status=&limit=&cursor=`: one page of a bot's
 * approvals, newest first, every status unless one is named. `cursor` is the
 * previous page's `meta.nextCursor`, opaque, for the same `status`.
 */
export const findBotApprovalsSchema = z.object({
  status: z.enum(BOT_APPROVAL_STATUSES).optional(),
  limit: z.coerce
    .number<number>()
    .int()
    .min(1)
    .max(BOT_APPROVALS_PAGE_MAX)
    .default(BOT_APPROVALS_PAGE_MAX),
  cursor: z.string().min(1).max(SHORT_LIST_CURSOR_MAX).optional(),
});
export type FindBotApprovalsDto = z.infer<typeof findBotApprovalsSchema>;

/**
 * `GET /bot-approvals`: the workspace's approvals across its bots, in one
 * status, `pending` unless another is named (the Inbox).
 */
export const findWorkspaceBotApprovalsSchema = z.object({
  status: z.enum(BOT_APPROVAL_STATUSES).default('pending'),
});
export type FindWorkspaceBotApprovalsDto = z.infer<typeof findWorkspaceBotApprovalsSchema>;

/** `GET /bot-approvals/page`: the same status, walked by cursor. */
export const findWorkspaceBotApprovalsPageSchema = findWorkspaceBotApprovalsSchema.extend(
  listPageSchema.shape,
);
export type FindWorkspaceBotApprovalsPageDto = z.infer<typeof findWorkspaceBotApprovalsPageSchema>;

/**
 * The most approvals the workspace read returns, newest first, in a status
 * other than `pending`: those are a history no client lists. `pending` has no
 * cap, since a bot holds one pending approval at most (`UQ_bot_approval_pending`),
 * so the read is bounded by the bots the caller may read.
 */
export const WORKSPACE_BOT_APPROVALS_MAX = 100;

/**
 * A line a bot sent the person with its `notify` tool: a bot keeps only its
 * latest, and the Inbox shows it until the person marks it done. Each notice
 * has an id of its own, so a mark on one never hides the next. The bound is the
 * session notice's (`SESSION_NOTICE_TEXT_MAX`): a line, not a report.
 */
export const BOT_NOTICE_TEXT_MAX = 500;

/** One bot's latest notice, as the workspace read answers it. */
export const workspaceBotNoticeSchema = z.object({
  id: uuidSchema,
  botId: botIdSchema,
  botName: z.string(),
  text: z.string().min(1).max(BOT_NOTICE_TEXT_MAX),
  /** When it came. */
  at: instantSchema,
});
export type WorkspaceBotNotice = z.infer<typeof workspaceBotNoticeSchema>;

/**
 * Where a piece of a turn's streamed text belongs. `block` counts the blocks
 * of text the turn stored before this one (a block of only whitespace is not
 * stored, and does not count), so a block is drawn live until the
 * conversation holds that many of the turn's assistant messages with text.
 * `seq` counts the turn's text writes, 1 for the first: a piece at or below
 * what a reader already holds is one it has.
 */
const botStreamTextPlace = {
  turnId: z.string(),
  block: z.number().int().nonnegative(),
  seq: z.number().int().nonnegative(),
};

/**
 * What `GET /bots/:id/stream` sends, as the `data` of a `bot` event: text as a
 * turn writes it, that it waits on a provider that refused a call, where a running `delegate` call's children are, a nudge to read the conversation again when a message
 * lands or a turn changes, and one to read the approvals when a card is
 * raised or settled. The stored messages are the record; this is how
 * they arrive early.
 */
export const botStreamEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('turn'), turnId: z.string(), status: z.enum(BOT_TURN_STATUSES) }),
  /** A delta of the block being written, the turn's `seq`th text write. */
  z.object({ type: z.literal('text'), ...botStreamTextPlace, text: z.string() }),
  /**
   * The whole of the block a running turn is writing and has not stored, as
   * of its `seq`th write: sent once per running turn right after `ready`, in
   * place of what the reader held for that block, so a reconnect loses no
   * text. Deltas at or below `seq` that follow are already in it.
   */
  z.object({ type: z.literal('snapshot'), ...botStreamTextPlace, text: z.string() }),
  /**
   * The provider refused a call and the turn waits to try it again: a rate
   * limit, or the provider overloaded or down. Until the turn writes again.
   */
  z.object({
    type: z.literal('retrying'),
    turnId: z.string(),
    reason: z.enum(['rate_limit', 'unavailable']),
  }),
  /** `turnId` is null for a line outside any turn, such as a routine's activity. */
  z.object({ type: z.literal('message'), turnId: z.string().nullable(), messageId: z.string() }),
  z.object({
    type: z.literal('approval'),
    approvalId: z.string(),
    status: z.enum(BOT_APPROVAL_STATUSES),
  }),
  /**
   * A card closed, by whichever tab, device or token decided it, or retired
   * by a new message: every open chat takes the card down at once, without
   * waiting to read the approvals again, and draws how it went.
   */
  z.object({
    type: z.literal('approval_resolved'),
    approvalId: z.string(),
    outcome: z.enum(BOT_APPROVAL_RESOLUTIONS),
    tool: z.string(),
    summary: z.string(),
  }),
  /** A card of questions (`ask_user`) was raised, answered, dismissed or retired. */
  z.object({
    type: z.literal('question'),
    questionId: z.string(),
    status: z.enum(BOT_QUESTION_STATUSES),
  }),
  /** A form (`ask_form`) was raised, submitted, dismissed or retired. */
  z.object({
    type: z.literal('form'),
    formId: z.string(),
    status: z.enum(BOT_FORM_STATUSES),
  }),
  /**
   * Where each child of a running `delegate` call is, the whole set each
   * time one moves; `callId` is the call's step. Never stored: the call's
   * step carries the runs once it ends.
   */
  z.object({
    type: z.literal('subagents'),
    turnId: z.string(),
    callId: z.string(),
    runs: z.array(botSubagentProgressSchema),
  }),
]);
export type BotStreamEvent = z.infer<typeof botStreamEventSchema>;
export type BotStreamText = Extract<BotStreamEvent, { type: 'text' }>;
export type BotStreamSnapshot = Extract<BotStreamEvent, { type: 'snapshot' }>;

/** The SSE event names on a bot's stream. */
export const BOT_STREAM_READY = 'ready';
export const BOT_STREAM_EVENT = 'bot';

/**
 * `PUT /bot-memory/person/about`: what the person writes about themselves,
 * in every bot's system prompt. Empty clears it.
 */
export const updatePersonAboutSchema = z.object({
  about: z.string().trim().max(PERSON_ABOUT_MAX),
});
export type UpdatePersonAboutDto = z.infer<typeof updatePersonAboutSchema>;

/** The most facts one page of `GET /bot-memory/person/facts` holds. */
export const PERSON_FACTS_PAGE_MAX = 100;
/** How many facts a page holds unless `limit` says otherwise. */
export const PERSON_FACTS_PAGE_DEFAULT = 50;

/**
 * `GET /bot-memory/person/facts?limit=&cursor=`: one page of the facts about
 * the caller that any bot of theirs keeps, newest first. `cursor` is the
 * previous page's `meta.nextCursor`, opaque; the walk goes by
 * `(createdAt, id)`, so a fact saved or forgotten between two pages is
 * neither skipped nor read twice.
 */
export const findPersonFactsSchema = z.object({
  limit: z.coerce
    .number<number>()
    .int()
    .min(1)
    .max(PERSON_FACTS_PAGE_MAX)
    .default(PERSON_FACTS_PAGE_DEFAULT),
  cursor: z.string().min(1).max(SHORT_LIST_CURSOR_MAX).optional(),
});
export type FindPersonFactsDto = z.infer<typeof findPersonFactsSchema>;

/** The most UTF-16 code units a reaction holds: the longest family or flag sequence, with room. */
export const BOT_REACTION_MAX = 32;

/** One pictograph, with what joins and modifies it (skin tones, ZWJ sequences, flags, subdivision flags, keycaps). */
const SINGLE_EMOJI =
  /^(?:\p{Regional_Indicator}{2}|[#*0-9]️?⃣|\p{Extended_Pictographic}️?\p{Emoji_Modifier}?(?:[\u{E0020}-\u{E007E}]+\u{E007F})?(?:‍\p{Extended_Pictographic}️?\p{Emoji_Modifier}?)*)$/u;

/**
 * Whether `text` is one emoji, as a reaction must be: a word, two emoji or
 * an emoji with text around it is not.
 */
export function isReactionEmoji(text: string): boolean {
  return text.length > 0 && text.length <= BOT_REACTION_MAX && SINGLE_EMOJI.test(text);
}

/**
 * `PUT /bots/:id/messages/:messageId/reaction`: your reaction to a message
 * of yours or of the bot's, one at a time; null takes it back.
 */
export const reactToBotMessageSchema = z.object({
  emoji: z.string().refine(isReactionEmoji, { message: 'A reaction is one emoji' }).nullable(),
});
export type ReactToBotMessageDto = z.infer<typeof reactToBotMessageSchema>;

/** The page `GET /bots` and `GET /bot-groups` answer when asked for no size. */
export const BOTS_PAGE_SIZE = 50;
/** The longest `q` `GET /bots` and `GET /bot-groups` take: a name is at most this long. */
export const BOTS_QUERY_MAX = 200;

/**
 * `GET /bots` and `GET /bot-groups`: one page of the workspace's bots in the
 * Employees order (or of its groups, in sidebar order), by page number, as a
 * reorder can move a row between pages. `q` keeps those whose name holds the
 * term, case-insensitive and literally (`%` and `_` are letters, not
 * wildcards).
 */
export const listBotsQuerySchema = z.object({
  // A NUL can come in a query string and Postgres refuses it in a text parameter.
  q: z
    .string()
    .transform((value) => value.replaceAll('\u0000', ''))
    .pipe(z.string().trim().max(BOTS_QUERY_MAX))
    .optional(),
  page: z.coerce.number<number>().int().min(1).max(10_000).default(1),
  limit: z.coerce.number<number>().int().min(1).max(PAGINATION.MAX_LIMIT).default(BOTS_PAGE_SIZE),
});

export type ListBotsQueryDto = z.infer<typeof listBotsQuerySchema>;
