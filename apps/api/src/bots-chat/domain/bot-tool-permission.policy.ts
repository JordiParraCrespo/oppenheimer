import type {
  BotApprovalDecision,
  BotApprovalReach,
  BotPermission,
  BotPermissionRuleEffect,
  BotToolDecision,
  BotToolGroup,
} from '@oppenheimer/shared';
import type { BotPermissionRuleEntity } from './bot-permission-rule.entity';
import { currentToolName } from './bot-tool-names.policy';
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

export function permissionsOf(
  settings: readonly BotToolPermissionEntity[],
  rules: readonly BotPermissionRuleEntity[],
): BotPermissions {
  const decisions = new Map<string, BotToolDecision>();
  const grants: { tool: string; subject: BotToolSubject }[] = [];
  for (const setting of settings) {
    // A setting stored under a tool's old name holds for the tool that does its work now.
    const tool = currentToolName(setting.tool);
    if (setting.subject) grants.push({ tool, subject: setting.subject });
    else decisions.set(tool, setting.decision);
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
  /** It runs only from a yes on its card, under Full access too (sending mail: keyed on the approval). */
  cardOnly?: boolean;
}

/**
 * What the catalog says for a tool on its own, under the bot's preset: one
 * that reaches outside Oppenheimer asks under Ask for approval and Approve
 * for me (where the reviewer reads the call before its card,
 * `autoReviews`); one that stays inside runs. Full access runs every tool,
 * the ones that always ask under the other two included: it is the bots'
 * "skip permissions", and raises no card the owner did not set themselves,
 * but for a tool that runs only from its card (`cardOnly`).
 */
export function defaultDecision(tool: BotToolTraits, preset: BotPermission): 'allow' | 'ask' {
  return tool.asks && (preset !== 'full' || tool.cardOnly) ? 'ask' : 'allow';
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
): ('once' | 'tool' | 'subject')[] {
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
  return tools.map(({ group, description, traits }) => ({
    name: traits.name,
    group,
    description: firstSentence(description),
    asks: traits.asks,
    perCallOnly: traits.perCallOnly,
    decision: toolDecision(permissions, traits, preset),
    set: permissions.decisions.get(traits.name) ?? null,
  }));
}

function firstSentence(text: string): string {
  const match = /^(.+?[.!?])(\s|$)/s.exec(text.trim());
  return (match ? match[1] : text).trim();
}

/** Settings → Permissions as one read: the preset, every tool's row, the grants, the rules. */
export interface BotPermissionsView {
  preset: BotPermission;
  rows: BotToolRow[];
  /** Newest first. */
  grants: BotToolPermissionEntity[];
  /** Oldest first. */
  rules: BotPermissionRuleEntity[];
}
