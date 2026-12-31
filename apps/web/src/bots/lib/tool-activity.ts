import {
  type BotToolStep,
  humaniseBotToolName,
  sharedKind,
  type ToolAction,
  toolAction,
} from '@oppenheimer/frontend-consumer';
import { webSearchWords } from '@oppenheimer/frontend-web';
import type { BotSubagentProgress } from '@oppenheimer/shared/schemas/bot';

/**
 * How the chat words a bot's tool calls (`toolAction`): in plain verbs, and,
 * while one runs, what it is doing now ("Searching the web for …").
 */

/** The translation key for a group of calls' folded line, its `count` the number of calls: commands say so, anything else is tools used. */
export const groupSummary = (actions: readonly ToolAction[]) =>
  sharedKind(actions) === 'command'
    ? ('common.chat.tools.group.command' as const)
    : ('common.chat.tools.group.tools' as const);

/**
 * What a call that is only on a card says, so it never reads as done: "Asked
 * to run", with the command after it, or "Asked to use Send mail".
 */
export function askedWords(step: Pick<BotToolStep, 'name'>, action: ToolAction) {
  if (action.kind === 'command' || action.kind === 'page') {
    return { key: `bots.chat.activity.asked.${action.kind}`, values: {} } as const;
  }
  const name = humaniseBotToolName(step.name);
  return { key: 'bots.chat.activity.asked.tool', values: { name } } as const;
}

/**
 * What a running call is doing, as the turn's live line says it: the
 * translation key for its kind and what the words take ("Searching the web
 * for …", "Running 3 subagents", "Using Get session"). What a command or a
 * page call acts on is drawn after the words (`target` in `STEP_VIEWS`). A new kind's
 * words are a case here.
 */
export function liveWords(action: ToolAction) {
  switch (action.kind) {
    case 'search':
      return webSearchWords(action.query, 'live');
    case 'page':
      return { key: 'common.chat.tools.live.page', values: {} } as const;
    case 'command':
      return { key: 'common.chat.tools.live.command', values: {} } as const;
    case 'plan':
      return { key: 'common.chat.tools.live.plan', values: {} } as const;
    case 'delegate':
      return { key: 'common.chat.tools.live.agents', values: { count: action.tasks } } as const;
    case 'tool':
      return { key: 'common.chat.tools.live.tool', values: { name: action.label } } as const;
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
      key: 'common.chat.tools.live.agentsDone',
      values: { count: subagents.length, done },
    } as const;
  }
  if (step) return liveWords(toolAction(step));
  return writing
    ? ({ key: 'bots.chat.turn.writing', values: {} } as const)
    : ({ key: `bots.chat.turn.musing.${musing(seed)}`, values: {} } as const);
}
