import {
  type BotToolStep,
  looksAround,
  sharedKind,
  type ToolAction,
  toolAction,
} from '@oppenheimer/frontend-consumer';
import type { BotSubagentProgress } from '@oppenheimer/shared/schemas/bot';

/**
 * How the chat words a bot's tool calls (`toolAction`): in plain verbs, and,
 * while one runs, what it is doing now ("Searching the web for …").
 */

/**
 * The words over calls made together, by kind: a run of one kind says what
 * it did ("Searched the web 3 times"); a kind with no entry, or a mix, says
 * "Used 4 tools".
 */
const GROUP_SUMMARY = {
  search: 'bots.chat.activity.groupSearched',
} as const satisfies Partial<Record<ToolAction['kind'], string>>;

/** The translation key for a group of calls' folded line; its `count` is the number of calls. */
export function groupSummary(
  actions: readonly ToolAction[],
): (typeof GROUP_SUMMARY)[keyof typeof GROUP_SUMMARY] | 'bots.chat.activity.group' {
  const kind = sharedKind(actions);
  return kind !== undefined && kind in GROUP_SUMMARY
    ? GROUP_SUMMARY[kind as keyof typeof GROUP_SUMMARY]
    : 'bots.chat.activity.group';
}

/**
 * What a running call is doing, as the turn's live line says it: the
 * translation key for its kind and what the words take ("Searching the web
 * for …", "Running 3 subagents", "Using Get session"). A new kind's words
 * are a case here.
 */
export function liveWords(action: ToolAction) {
  switch (action.kind) {
    case 'search':
      return action.query
        ? ({ key: 'bots.chat.activity.searchingFor', values: { query: action.query } } as const)
        : ({ key: 'bots.chat.activity.searching', values: {} } as const);
    case 'plan':
      return { key: 'bots.chat.activity.planning', values: {} } as const;
    case 'delegate':
      return { key: 'bots.chat.activity.delegating', values: { count: action.tasks } } as const;
    case 'tool':
      return { key: 'bots.chat.activity.using', values: { name: action.label } } as const;
  }
}

/**
 * The words the live line thinks in, one per turn ("Pondering",
 * "Percolating"), so a long wait does not read as the same stuck word.
 */
export const MUSINGS = [
  'pondering',
  'mulling',
  'musing',
  'noodling',
  'ruminating',
  'cogitating',
  'brewing',
  'percolating',
  'scheming',
  'puzzling',
  'tinkering',
  'conjuring',
] as const;

/**
 * The turn's thinking word, picked from when it started: the same for the
 * whole turn, wherever it is drawn, and a different one from turn to turn.
 */
export function musing(seed: number): (typeof MUSINGS)[number] {
  const index = Math.abs(Math.trunc(seed)) % MUSINGS.length;
  return MUSINGS[index] ?? MUSINGS[0];
}

/**
 * What the turn's live line says, as a translation key and what its words
 * take: Waiting while it queues; a running `delegate` call whose children
 * have started ending, with how many are done; what the running call is
 * doing; Writing while its words stream; otherwise the turn's thinking word,
 * picked by `seed` (when it started).
 */
export function liveLabel({
  queued,
  step,
  subagents,
  writing,
  seed,
}: {
  queued: boolean;
  step: BotToolStep | undefined;
  subagents: readonly BotSubagentProgress[] | undefined;
  writing: boolean;
  seed: number;
}) {
  if (queued) return { key: 'bots.chat.turn.queued', values: {} } as const;
  const done = (subagents ?? []).filter(
    (run) => run.state !== 'queued' && run.state !== 'running',
  ).length;
  if (subagents && done > 0) {
    return {
      key: 'bots.chat.activity.delegatingDone',
      values: { count: subagents.length, done },
    } as const;
  }
  if (step) return liveWords(toolAction(step));
  return writing
    ? ({ key: 'bots.chat.turn.writing', values: {} } as const)
    : ({ key: `bots.chat.turn.musing.${musing(seed)}`, values: {} } as const);
}

/**
 * Which animation the live line's orb plays: the searching globe while the
 * running call only looks around (`looksAround`, the same calls an
 * "Explored" run folds), the solving one otherwise, waiting and writing included.
 */
export function liveOrb(step: BotToolStep | undefined): 'searching' | 'solving' {
  return step && looksAround(step) ? 'searching' : 'solving';
}

/** A call's output for reading: JSON indented, anything else as it came. */
export function readableOutput(output: string): string {
  const text = output.trim();
  if (!text.startsWith('{') && !text.startsWith('[')) return output;
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return output;
  }
}
