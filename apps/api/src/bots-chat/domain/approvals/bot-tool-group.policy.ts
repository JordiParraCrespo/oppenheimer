import { BOT_TOOL_GROUPS, type BotToolDecision, type BotToolGroup } from '@oppenheimer/shared';
import type { BotToolRow, BotToolTraits } from './bot-tool-permission.policy';

/** What a group's choice reads of a tool. */
type GroupedTool = Pick<BotToolTraits, 'name' | 'asks' | 'perCallOnly'>;

/** One group of tools as one choice: what its tools do together. */
export interface BotToolGroupRow {
  group: BotToolGroup;
  /** Null while its tools stand apart, so that none of the three words is true of it. */
  decision: BotToolDecision | null;
}

/**
 * The tools Ask is about: the ones that reach outside Oppenheimer, so that a
 * bot asked about mail still reads it. In a group where no tool does, or only
 * ones that ask on every call anyway, Ask is about every tool.
 */
function asksAbout<T extends GroupedTool>(tools: readonly T[]): readonly T[] {
  return tools.some((tool) => tool.asks && !tool.perCallOnly)
    ? tools.filter((tool) => tool.asks || tool.perCallOnly)
    : tools;
}

/**
 * What setting a whole group writes: a decision for the tools the choice is
 * about, and for the rest nothing, so each goes back to its default. Allow
 * never covers a tool decided call by call, which keeps asking.
 */
export function groupSettings(
  tools: readonly GroupedTool[],
  decision: BotToolDecision | 'default',
): { tool: string; decision: BotToolDecision }[] {
  const covered = {
    allow: () => tools.filter((tool) => tool.asks && !tool.perCallOnly),
    ask: () => asksAbout(tools),
    off: () => tools,
  };
  if (decision === 'default') return [];
  return covered[decision]().map((tool) => ({ tool: tool.name, decision }));
}

/**
 * The one choice a group's tools amount to, or null when they stand apart. A
 * tool that asks on every call does not keep the rest from reading as Allow.
 */
export function groupDecision(tools: readonly BotToolRow[]): BotToolDecision | null {
  const off = tools.filter((tool) => tool.decision === 'off').length;
  if (off > 0) return off === tools.length ? 'off' : null;
  const standing = tools.filter((tool) => !tool.perCallOnly);
  if (standing.length > 0 && standing.every((tool) => tool.decision === 'allow')) return 'allow';
  return asksAbout(tools).every((tool) => tool.decision === 'ask') ? 'ask' : null;
}

/** Every group that has a tool, in the order Permissions lists them. */
export function groupRows(rows: readonly BotToolRow[]): BotToolGroupRow[] {
  return BOT_TOOL_GROUPS.flatMap((group) => {
    const tools = rows.filter((row) => row.group === group);
    return tools.length > 0 ? [{ group, decision: groupDecision(tools) }] : [];
  });
}
