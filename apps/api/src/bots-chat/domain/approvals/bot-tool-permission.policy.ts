import type {
  BotApprovalDecision,
  BotApprovalReach,
  BotPermission,
  BotPermissionRuleEffect,
  BotToolDecision,
  BotToolGroup,
} from '@oppenheimer/shared';
import { currentToolCall, RENAMED_BOT_TOOLS } from '../tools/bot-tool-names.policy';
import type { BotPermissionRuleEntity } from './bot-permission-rule.entity';
import type { BotToolPermissionEntity, BotToolSubject } from './bot-tool-permission.entity';

/**
 * What a bot's owner set for its tools, read once per
 * turn: each tool's decision where one was set, the standing grants for
 * single things, and the plain-language rules.
 */
export interface BotPermissions {
  decisions: ReadonlyMap<string, BotToolDecision>;
  grants: readonly { tool: string; subject: BotToolSubject }[];
  rules: readonly { id: string; effect: BotPermissionRuleEffect; text: string }[];
}

/** A bot nobody has set anything for: every tool follows the preset. */
export const NO_PERMISSIONS: BotPermissions = { decisions: new Map(), grants: [], rules: [] };

/**
 * The tools whose permission is kept apart for each place a call runs, by
 * the input field that names the place: an Allow, a grant or an Off for
 * `sessions_start` in the cloud says nothing of a start on a host, as when
 * they were `start_cloud_session` and `start_session`.
 */
export const BOT_TOOL_PLACES = {
  sessions_start: { field: 'where', places: ['cloud', 'host'] },
} as const satisfies Readonly<Record<string, { field: string; places: readonly string[] }>>;

type PlacedTool = keyof typeof BOT_TOOL_PLACES;

function isPlaced(tool: string): tool is PlacedTool {
  return Object.hasOwn(BOT_TOOL_PLACES, tool);
}

/** The name a placed tool's permission is kept under for one place: `sessions_start:cloud`. */
// allow(repeated-function): two words with a colon between them name another thing in each place, and one may change alone.
export function placedPermissionName(tool: string, place: string): string {
  return `${tool}:${place}`;
}

/** Every name a tool's permission is kept under: one per place, or the tool's own. */
export function permissionNamesOf(tool: string): string[] {
  return isPlaced(tool)
    ? BOT_TOOL_PLACES[tool].places.map((place) => placedPermissionName(tool, place))
    : [tool];
}

/**
 * The name a call's permission is kept under, from its tool and its input
 * as today's tool takes it: the tool's own name, or for a placed tool its
 * name at the place the input names. Null for a placed tool's call that
 * names no place it has, which nothing standing may cover.
 */
export function permissionNameOf(tool: string, input: Record<string, unknown>): string | null {
  if (!isPlaced(tool)) return tool;
  const { field, places } = BOT_TOOL_PLACES[tool];
  const place = input[field];
  return typeof place === 'string' && (places as readonly string[]).includes(place)
    ? placedPermissionName(tool, place)
    : null;
}

/**
 * The names a stored setting holds for: a row under a tool's old name holds
 * for the tool that does its work now, at the place the old tool ran
 * (`start_session` is `sessions_start:host`). A row under a placed tool's
 * bare name, from before its places were kept apart, holds for every place.
 */
function settingNames(stored: string): string[] {
  const current = currentToolCall({ tool: stored, input: {} });
  return [permissionNameOf(current.tool, current.input) ?? permissionNamesOf(current.tool)].flat();
}

/**
 * Every name a stored setting for one of `names` may be under: today's, and
 * the old and the bare ones that still hold for it. What replaces a whole
 * group's settings clears them all, or the old row would go on deciding.
 */
export function storedNamesOf(names: readonly string[]): string[] {
  const older = [...Object.keys(RENAMED_BOT_TOOLS), ...Object.keys(BOT_TOOL_PLACES)];
  const holding = older.filter((stored) =>
    settingNames(stored).some((name) => names.includes(name)),
  );
  return [...names, ...holding];
}

export function permissionsOf(
  settings: readonly BotToolPermissionEntity[],
  rules: readonly BotPermissionRuleEntity[],
): BotPermissions {
  const decisions = new Map<string, BotToolDecision>();
  const grants: { tool: string; subject: BotToolSubject }[] = [];
  for (const setting of settings) {
    const names = settingNames(setting.tool);
    // A bare placed name standing for several places only ever narrows: its Allow opens none.
    const widens = names.length > 1 && setting.decision === 'allow';
    for (const tool of names) {
      if (widens) continue;
      if (setting.subject) grants.push({ tool, subject: setting.subject });
      else decisions.set(tool, setting.decision);
    }
  }
  return {
    decisions,
    grants,
    rules: rules.map((rule) => ({ id: rule.id, effect: rule.effect, text: rule.text })),
  };
}

/** What the permission layer needs to know of a tool. */
export interface BotToolTraits {
  name: string;
  /** It reaches outside Oppenheimer, so the catalog's default is to ask. */
  asks: boolean;
  /** Every call is decided on its own: no Allow in Settings, no standing grant. */
  perCallOnly: boolean;
  /** It asks under Auto too, past the reviewer, until the owner allows it (trashing mail). */
  always?: boolean;
  /**
   * It runs only as `normalize` pinned the call (a send's stored plan), never
   * the model's input as given: under Full access too, where it raises no card.
   */
  pinned?: boolean;
}

/**
 * What the catalog says for a tool on its own, under the bot's preset: one
 * that reaches outside Oppenheimer asks under Ask for approval and Approve
 * for me (where the reviewer reads the call before its card,
 * `autoReviews`); one that stays inside runs. Full access runs every tool,
 * the ones that always ask under the other two included (sending mail,
 * submitting in a browser, sharing a page): it is the bots' "skip
 * permissions", and raises no card the owner did not set themselves.
 */
export function defaultDecision(tool: BotToolTraits, preset: BotPermission): 'allow' | 'ask' {
  return tool.asks && preset !== 'full' ? 'ask' : 'allow';
}

/**
 * Where a tool stands before any call: the owner's
 * decision for it, else the catalog's under the preset. `off` takes the tool
 * away. A per-call tool set to Allow by hand (a row written before it was
 * per call) still asks: nothing makes it standing.
 */
export function toolDecision(
  permissions: BotPermissions,
  tool: BotToolTraits,
  preset: BotPermission,
): BotToolDecision {
  const set = permissions.decisions.get(tool.name);
  if (set === 'off') return 'off';
  if (set === 'ask') return 'ask';
  if (set === 'allow') return tool.perCallOnly ? defaultDecision(tool, preset) : 'allow';
  return defaultDecision(tool, preset);
}

/**
 * The standing grant that covers this call, if one does: a grant for the
 * tool on the very thing the call acts on, kind and key alike. A per-call
 * tool has none.
 */
export function grantFor(
  permissions: BotPermissions,
  tool: BotToolTraits,
  subject: BotToolSubject | null,
): BotToolSubject | null {
  if (!subject || tool.perCallOnly) return null;
  const grant = permissions.grants.find(
    (candidate) =>
      candidate.tool === tool.name &&
      candidate.subject.kind === subject.kind &&
      candidate.subject.key === subject.key,
  );
  return grant ? grant.subject : null;
}

/**
 * The decisions a card offers, in the order it draws them (Codex's
 * `available_decisions`): a yes to this call; the yes that stands for the
 * call's subject and the one that stands for the tool, where the card's
 * reaches allow them; a no the bot carries on from; and a no that stops the
 * turn. The decide endpoint accepts these and nothing else.
 */
export function decisionsFor(reaches: readonly BotApprovalReach[]): BotApprovalDecision[] {
  const decisions: BotApprovalDecision[] = ['approve'];
  if (reaches.includes('subject')) decisions.push('approve_for_subject');
  if (reaches.includes('tool')) decisions.push('approve_always');
  decisions.push('deny', 'stop');
  return decisions;
}

/** Which ways a yes may reach for this tool and call (`BOT_APPROVAL_REACHES`). */
export function reachesFor(
  tool: BotToolTraits,
  subject: BotToolSubject | null,
): BotApprovalReach[] {
  if (tool.perCallOnly) return ['once'];
  return subject ? ['once', 'subject', 'tool'] : ['once', 'tool'];
}

/** One tool as Settings → Permissions lists it. */
export interface BotToolRow {
  name: string;
  group: BotToolGroup;
  /** Its description's first sentence: what it does. */
  description: string;
  asks: boolean;
  perCallOnly: boolean;
  /** Where it stands now: the owner's setting, or the preset's default. */
  decision: BotToolDecision;
  /** The owner's setting; null when the tool follows the preset. */
  set: BotToolDecision | null;
  /** It asks, and Auto's reviewer may let the call run without a card. */
  reviewed: boolean;
}

/**
 * Whether a call that stands at Ask goes to the reviewer before its card:
 * only under Auto, and only when it asks because of the catalog.
 * The owner's own Ask on a tool, and a tool that asks under every preset
 * until the owner allows it, keep their card: the owner's word stands, as an
 * ask rule keeps Claude Code's prompt in auto mode.
 */
export function autoReviews(
  permissions: BotPermissions,
  tool: BotToolTraits,
  preset: BotPermission,
): boolean {
  return preset === 'auto' && !tool.always && permissions.decisions.get(tool.name) !== 'ask';
}

/** Every tool, as Settings lists it, with where each stands for this bot. */
export function toolRows(
  tools: readonly {
    group: BotToolGroup;
    description: string;
    traits: BotToolTraits;
  }[],
  permissions: BotPermissions,
  preset: BotPermission,
): BotToolRow[] {
  return tools.map(({ group, description, traits }) => {
    const decision = toolDecision(permissions, traits, preset);
    return {
      name: traits.name,
      group,
      description: firstSentence(description),
      asks: traits.asks,
      perCallOnly: traits.perCallOnly,
      decision,
      set: permissions.decisions.get(traits.name) ?? null,
      reviewed: decision === 'ask' && autoReviews(permissions, traits, preset),
    };
  });
}

function firstSentence(text: string): string {
  const match = /^(.+?[.!?])(\s|$)/s.exec(text.trim());
  return (match ? match[1] : text).trim();
}

/** One group of tools as one choice: what its tools do together. */
export interface BotToolGroupRow {
  group: BotToolGroup;
  /** Null while its tools stand apart, so that none of the three words is true of it. */
  decision: BotToolDecision | null;
  /**
   * The same where it is the owner's own choice. Null while the tools it is
   * about follow the preset, whose Ask, under Auto, a reviewer may answer.
   */
  set: BotToolDecision | null;
}

/** A bot's permissions as one read: the preset, each group's choice, every tool's row, the grants, the rules. */
export interface BotPermissionsView {
  preset: BotPermission;
  groups: BotToolGroupRow[];
  rows: BotToolRow[];
  /** Newest first. */
  grants: BotToolPermissionEntity[];
  /** Oldest first. */
  rules: BotPermissionRuleEntity[];
}
