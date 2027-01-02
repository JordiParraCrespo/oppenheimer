import type {
  BotPermission,
  BotPermissionRuleEffect,
  BotToolDecision,
  BotToolGroup,
} from '@oppenheimer/shared/schemas/bot';

/** One tool as the bot's permissions list it. */
export interface BotToolSetting {
  name: string;
  group: BotToolGroup;
  /** What it does, in a sentence. */
  description: string;
  /** It reaches outside Oppenheimer: under Auto it asks by default. */
  asks: boolean;
  /** Every call is its own decision (merging): Allow is not offered. */
  perCallOnly: boolean;
  /** Where it stands now: the owner's setting, or the preset's default. */
  decision: BotToolDecision;
  /** The owner's setting; `null` while it follows the preset. */
  set: BotToolDecision | null;
  /** It asks, and Auto's reviewer may let a call run without a card. */
  reviewed: boolean;
}

/** One group of tools as one choice, which the API works out from its tools. */
export interface BotToolGroupSetting {
  group: BotToolGroup;
  /** Null while its tools stand apart. */
  decision: BotToolDecision | null;
  /** The same where the owner chose it; null while its tools follow the approval level. */
  set: BotToolDecision | null;
}

/** A group with the tools under it. */
export interface BotToolGroupTools extends BotToolGroupSetting {
  tools: BotToolSetting[];
  /** How many of its tools decided call by call raise a card whatever the group's choice. */
  stillAsking: number;
  /** How many of them Auto's reviewer may let run instead. */
  leftToAuto: number;
}

/** A standing yes for one tool on one thing ("Always allow for acme/docs"). */
export interface BotToolGrant {
  id: string;
  tool: string;
  subjectKind: string;
  subjectLabel: string;
  createdAt: Date;
}

/** A plain-language rule a reviewer reads before an asking call. */
export interface BotPermissionRule {
  id: string;
  effect: BotPermissionRuleEffect;
  text: string;
  createdAt: Date;
}

/** What a bot may do on its own: each group's choice, every tool, the standing grants, the rules. */
export class BotPermissionsEntity {
  constructor(
    public readonly preset: BotPermission,
    private readonly choices: readonly BotToolGroupSetting[],
    public readonly tools: readonly BotToolSetting[],
    /** Newest first. */
    public readonly grants: readonly BotToolGrant[],
    /** Oldest first. */
    public readonly rules: readonly BotPermissionRule[],
  ) {}

  /** The groups in the API's order, each with its choice and its tools. */
  get groups(): BotToolGroupTools[] {
    return this.choices.map((choice) => {
      const tools = this.tools.filter((tool) => tool.group === choice.group);
      const asking = tools.filter((tool) => tool.perCallOnly && tool.decision === 'ask');
      const leftToAuto = asking.filter((tool) => tool.reviewed).length;
      return { ...choice, tools, stillAsking: asking.length - leftToAuto, leftToAuto };
    });
  }

  /** The rules as they win: an asking one over an allowing one that also matches. */
  get rulesInOrder(): BotPermissionRule[] {
    return [...this.rulesOf('ask'), ...this.rulesOf('allow')];
  }

  rulesOf(effect: BotPermissionRuleEffect): BotPermissionRule[] {
    return this.rules.filter((rule) => rule.effect === effect);
  }
}
