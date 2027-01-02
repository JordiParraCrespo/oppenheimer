import {
  type ChatToolCall,
  humaniseToolName,
  isWebSearch,
  mcpServerLabel,
} from '@oppenheimer/frontend-consumer';
import { webSearchWords } from '@oppenheimer/frontend-web';
import { uncapitalised } from '@oppenheimer/shared';
import type { TFunction } from 'i18next';

/**
 * How a session's chat words a call: the words a bot's chat has for the same
 * call where both make it (`common.chat.tools`), and its own for the files a
 * coding agent works on.
 */

/** What a call reads as. A web call is a page opened or a search; a tool with no verb of its own is named. */
type WordKind =
  | 'command'
  | 'page'
  | 'webSearch'
  | 'read'
  | 'edit'
  | 'write'
  | 'search'
  | 'agent'
  | 'plan'
  | 'question'
  | 'tool';

function wordKindOf(call: ChatToolCall): WordKind {
  switch (call.kind) {
    case 'web':
      return isWebSearch(call) ? 'webSearch' : 'page';
    case 'todo':
      // One that only reads the list back is a tool by name.
      return call.task?.op === 'read' ? 'tool' : 'plan';
    case 'mcp':
    case 'plan':
    case 'other':
      return 'tool';
    default:
      return call.kind;
  }
}

/** A tool with no verb of its own, by name: a connected app's in words ("Get issue"), the CLI's as it names it. */
const nameOf = (call: ChatToolCall): string =>
  call.kind === 'mcp' ? humaniseToolName(call.name) : call.label;

function searchWords(call: ChatToolCall, tense: 'done' | 'live', t: TFunction): string {
  const { key, values } = webSearchWords(call.target, tense);
  return t(key, values);
}

/** The words of a call that ended: "Ran", "Read", "Searched the web for “x”", "Get issue". */
export function doneWords(call: ChatToolCall, t: TFunction): string {
  const kind = wordKindOf(call);
  switch (kind) {
    case 'command':
    case 'page':
    case 'plan':
      return t(`common.chat.tools.done.${kind}`);
    case 'webSearch':
      return searchWords(call, 'done', t);
    case 'tool':
      return nameOf(call);
    default:
      return t(`sessions.chat.verb.${kind}`);
  }
}

/** The words of a call in flight, in the present tense. */
export function liveWords(call: ChatToolCall, t: TFunction): string {
  const kind = wordKindOf(call);
  switch (kind) {
    case 'command':
    case 'page':
    case 'plan':
      return t(`common.chat.tools.live.${kind}`);
    case 'webSearch':
      return searchWords(call, 'live', t);
    case 'tool':
      return t('common.chat.tools.live.tool', { name: nameOf(call) });
    default:
      return t(`sessions.chat.verbLive.${kind}`);
  }
}

/** Whether a call's words already say what it acted on, so nothing is drawn after them. */
export const wordsNameTarget = (call: ChatToolCall): boolean => wordKindOf(call) === 'webSearch';

/** The words that count the calls of a kind; a kind with none here is counted by its connected app's name, or its tool's. */
const COUNT_WORDS = {
  command: 'common.chat.tools.group.command',
  page: 'common.chat.tools.group.page',
  webSearch: 'common.chat.tools.group.search',
  read: 'sessions.chat.summary.read',
  edit: 'sessions.chat.summary.edit',
  write: 'sessions.chat.summary.write',
  search: 'sessions.chat.summary.search',
  agent: 'common.chat.tools.group.agents',
} as const satisfies Partial<Record<WordKind, string>>;

const isCounted = (kind: WordKind): kind is keyof typeof COUNT_WORDS => kind in COUNT_WORDS;

/** How many sorts of work a group's line names before it only counts the rest. */
const NAMED_SORTS = 3;

/** What a call is counted under: its kind, its connected app, or its own tool. */
function sortOf(call: ChatToolCall): string {
  const kind = wordKindOf(call);
  if (isCounted(kind)) return kind;
  return `${kind}:${mcpServerLabel(call.name) ?? call.label}`;
}

/** The kinds whose words count files, where a file worked on twice is one. */
const FILE_KINDS: ReadonlySet<WordKind> = new Set(['read', 'edit', 'write']);

/** One sort of work in a group: the first call of it, which names it, and all of them. */
interface CallSort {
  first: ChatToolCall;
  calls: ChatToolCall[];
}

/** The sorts of work in a group, in the order the agent first came to each. */
function sortsOf(calls: readonly ChatToolCall[]): CallSort[] {
  const sorts = new Map<string, CallSort>();
  for (const call of calls) {
    const sort = sorts.get(sortOf(call));
    if (sort) sort.calls.push(call);
    else sorts.set(sortOf(call), { first: call, calls: [call] });
  }
  return [...sorts.values()];
}

/** What the calls of one sort did: "Ran 3 commands", "Called Claude in Chrome 2 times", "Used Skill". */
function countWords({ first, calls }: CallSort, t: TFunction): string {
  const kind = wordKindOf(first);
  const count = FILE_KINDS.has(kind)
    ? new Set(calls.map(({ target, id }) => target ?? id)).size
    : calls.length;
  if (isCounted(kind)) return t(COUNT_WORDS[kind], { count });
  const app = mcpServerLabel(first.name);
  return app
    ? t('sessions.chat.summary.called', { name: app, count })
    : t('sessions.chat.summary.used', { name: first.label, count });
}

/** Whether a group did one sort of work, and so wears that work's glyph. */
export const isOneSort = (calls: readonly ChatToolCall[]): boolean => sortsOf(calls).length === 1;

/**
 * What a group of calls says it did, each sort of work in turn: "Called Claude
 * in Chrome 2 times, ran 1 command". Past a few sorts the rest are a count.
 */
export function summaryOf(calls: readonly ChatToolCall[], t: TFunction): string {
  const sorts = sortsOf(calls);
  const words = sorts.slice(0, NAMED_SORTS).map((sort) => countWords(sort, t));
  const rest = sorts.slice(NAMED_SORTS).flatMap((sort) => sort.calls).length;
  if (rest > 0) words.push(t('sessions.chat.summary.more', { count: rest }));
  return words.map((part, index) => (index === 0 ? part : uncapitalised(part))).join(', ');
}
