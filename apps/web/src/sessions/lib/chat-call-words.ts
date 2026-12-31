import { type ChatToolCall, humaniseToolName, isWebSearch } from '@oppenheimer/frontend-consumer';
import { webSearchWords } from '@oppenheimer/frontend-web';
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

/** The words over a group of only this kind; a kind with none here says how many tools were used. */
const GROUP_WORDS = {
  command: 'common.chat.tools.group.command',
  page: 'common.chat.tools.group.page',
  webSearch: 'common.chat.tools.group.search',
  read: 'sessions.chat.summary.read',
  edit: 'sessions.chat.summary.edit',
  write: 'sessions.chat.summary.write',
  search: 'sessions.chat.summary.search',
} as const satisfies Partial<Record<WordKind, string>>;

/** The one kind every call shares; none for a mix, or for tools known only by name. */
function sharedWords(calls: readonly ChatToolCall[]): keyof typeof GROUP_WORDS | null {
  const [kind, ...others] = new Set(calls.map(wordKindOf));
  return kind && others.length === 0 && kind in GROUP_WORDS
    ? (kind as keyof typeof GROUP_WORDS)
    : null;
}

/** Whether a group says what its one kind did, and so wears that kind's glyph too. */
export const isOneKind = (calls: readonly ChatToolCall[]): boolean => sharedWords(calls) !== null;

/** What a group of calls says it did: "Ran 3 commands", or "Used 4 tools" for a mix. */
export function summaryOf(calls: readonly ChatToolCall[], t: TFunction): string {
  const kind = sharedWords(calls);
  return t(kind ? GROUP_WORDS[kind] : 'common.chat.tools.group.tools', { count: calls.length });
}
