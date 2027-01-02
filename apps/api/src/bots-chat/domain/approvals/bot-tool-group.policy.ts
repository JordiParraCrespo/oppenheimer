import { BOT_TOOL_GROUPS, type BotToolChoice, type BotToolDecision } from '@oppenheimer/shared';
import type { BotToolGroupRow, BotToolRow, BotToolTraits } from './bot-tool-permission.policy';

/** What a group's choice reads of a tool. */
type GroupedTool = Pick<BotToolTraits, 'name' | 'asks' | 'perCallOnly'>;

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
 * never covers a tool decided call by call. A tool the choice is not about,
 * which the owner had on Ask or Off (`set`), asks where its default would let
 * it run: one decided call by call under Allow, as Auto's reviewer could clear
 * the call, and one that only reads under Ask.
 */
export function groupSettings(
  tools: readonly GroupedTool[],
  decision: BotToolChoice,
  set: ReadonlyMap<string, BotToolDecision> = new Map(),
): { tool: string; decision: BotToolDecision }[] {
  if (decision === 'default') return [];
  const about = covers(tools, decision);
  const kept = tools.filter((tool) => {
    const held = set.get(tool.name);
    const restricted = held === 'ask' || held === 'off';
    return restricted && !about.includes(tool) && (decision === 'ask' || tool.perCallOnly);
  });
  return [
    ...about.map((tool) => ({ tool: tool.name, decision })),
    ...kept.map((tool) => ({ tool: tool.name, decision: 'ask' as const })),
  ];
}

/** The tools one of the three choices is about. */
function covers<T extends GroupedTool>(
  tools: readonly T[],
  decision: BotToolDecision,
): readonly T[] {
  if (decision === 'off') return tools;
  if (decision === 'ask') return asksAbout(tools);
  return tools.filter((tool) => tool.asks && !tool.perCallOnly);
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

/** The group's choice where its owner made it: every tool it is about is set to it. */
function groupSet(
  tools: readonly BotToolRow[],
  decision: BotToolDecision | null,
): BotToolDecision | null {
  if (decision === null) return null;
  const about = covers(tools, decision);
  return about.length > 0 && about.every((tool) => tool.set === decision) ? decision : null;
}

/** Every group that has a tool, in the order Permissions lists them. */
export function groupRows(rows: readonly BotToolRow[]): BotToolGroupRow[] {
  return BOT_TOOL_GROUPS.flatMap((group) => {
    const tools = rows.filter((row) => row.group === group);
    if (tools.length === 0) return [];
    const decision = groupDecision(tools);
    return [{ group, decision, set: groupSet(tools, decision) }];
  });
}
