import type { SessionTranscriptEntry } from '@oppenheimer/shared';
import { sessionPromptText } from './session-prompt-text.policy';

/**
 * What a session is called once its first prompt exists: a model's title, cleaned
 * by {@link cleanModelTitle}, or {@link titleFromPrompt} when no model is configured
 * or its answer does not arrive in time. As the conversation goes on
 * ({@link conversationRenameDue}), a model titles it again from
 * {@link conversationTitleRequest}.
 */

/** Six words is the brief; forty characters is what a sidebar row can show. */
export const SESSION_NAME_MAX_LENGTH = 40;
const MAX_WORDS = 6;

/**
 * The openings that say nothing about the task. Stripped from the front, in any
 * order and more than once ("ok so can you please …"), so the title starts at
 * the verb.
 */
const FILLER = [
  /^(?:hey|hi|hello|ok(?:ay)?|so|well|now|right|claude)\b[\s,!.:-]*/i,
  /^please\b[\s,]*/i,
  /^(?:can|could|would|will) you\b[\s,]*/i,
  /^i(?:'d| would) like (?:you )?to\b\s*/i,
  /^i (?:want|need) (?:you )?to\b\s*/i,
  /^(?:we|you) (?:need|have) to\b\s*/i,
  /^let(?:'|’)?s\b\s*/i,
  /^help me\b\s*/i,
];

/** What a model is asked to title: a request, in the shape every LLM client takes. */
export interface SessionTitleRequest {
  system: string;
  messages: { role: 'user'; content: string }[];
  maxTokens: number;
  temperature: number;
}

/** The prompt is capped on the wire; this is what is worth sending of it. */
const PROMPT_MAX_CHARS = 2_000;

/**
 * The person's words as something to name, not something to do: a request
 * that reads as an instruction ("translate the settings page") is otherwise
 * carried out by the model instead of named.
 */
function quoted(text: string): string {
  return `<request>\n${text}\n</request>`;
}

/**
 * The length a name is asked for: under the row's hard cut
 * ({@link SESSION_NAME_MAX_LENGTH}), so a model that runs a little long is
 * still not cut mid-word.
 */
const ASKED_MIN_WORDS = 3;
const ASKED_MAX_WORDS = 4;
const ASKED_MAX_CHARS = 32;

/** What the model is told: what it reads, then what a good name is. */
function titleInstruction(id: 'system/title.first-prompt' | 'system/title.conversation'): string {
  return `${sessionPromptText(id)}\n\n${sessionPromptText('system/title.rules', RULE_SLOTS)}`;
}

const RULE_SLOTS = {
  minWords: String(ASKED_MIN_WORDS),
  maxWords: String(ASKED_MAX_WORDS),
  maxChars: String(ASKED_MAX_CHARS),
};

/**
 * The request that asks a model for this prompt's title. Strict, because the
 * answer goes straight into a column; a 32-token budget, because a title is a
 * handful of words; temperature 0, because the same prompt naming two sessions
 * two different things is noise.
 */
export function sessionTitleRequest(prompt: string): SessionTitleRequest {
  return {
    system: titleInstruction('system/title.first-prompt'),
    messages: [{ role: 'user', content: quoted(prompt.slice(0, PROMPT_MAX_CHARS)) }],
    maxTokens: 32,
    temperature: 0,
  };
}

/**
 * How many of the person's prompts a conversation needs before its title is
 * written from them. The first prompt alone often says too little ("fix the
 * bug", "continue"); by the second the task has usually shown where it is going.
 */
export const CONVERSATION_RENAME_MIN_PROMPTS = 2;

/*
 * A conversation is titled again each time its length crosses a power of two
 * ({@link conversationLevel}): the number of titles a session ever gets is the
 * logarithm of its length (a session a thousand times longer than its first
 * title gets about ten more), and the name follows the work while it is young,
 * when it moves most.
 */

/**
 * How far a conversation had gone when it was titled: its length in whatever
 * unit its reader counts (bytes of a host's transcript, lines of a cloud
 * session's copy), and which conversation it was (a host's agent opens a new
 * one on `/clear`; a cloud session has one).
 */
export interface ConversationMark {
  extent: number;
  conversation: string | null;
}

/**
 * How many times over a conversation has doubled: its length's power of two,
 * or -1 before it has any. Titles are written at most once per level
 * ({@link conversationRenameDue}), so the level also keys the title's entry,
 * and two checks that race on one level write one title.
 */
export function conversationLevel(extent: number): number {
  return extent >= 1 ? Math.floor(Math.log2(extent)) : -1;
}

/**
 * Whether a conversation is due a new title: it has enough of the person's
 * prompts, and it was never titled, or it is a new conversation, or it has
 * doubled into a level ({@link conversationLevel}) past the one it was last
 * titled at. `prompts` may be a lower bound (a
 * long conversation is not read whole); a caller that has not counted them yet
 * passes `Infinity` to ask only whether the conversation has grown enough.
 */
export function conversationRenameDue(
  last: ConversationMark | null,
  now: ConversationMark,
  prompts: number,
): boolean {
  if (prompts < CONVERSATION_RENAME_MIN_PROMPTS) return false;
  if (!last || last.conversation !== now.conversation) return true;
  return conversationLevel(now.extent) > conversationLevel(last.extent);
}

/**
 * The mark a `session.named` entry from the conversation carries, or `null`
 * for any other entry. One written before marks were recorded counts as made
 * at the very start, so it is due again at the next answer, once.
 */
export function conversationMarkOf(payload: unknown): ConversationMark | null {
  if (typeof payload !== 'object' || payload === null) return null;
  if (Reflect.get(payload, 'source') !== 'conversation') return null;
  const extent = Reflect.get(payload, 'extent');
  const conversation = Reflect.get(payload, 'conversation');
  return {
    extent: typeof extent === 'number' && Number.isFinite(extent) && extent > 0 ? extent : 0,
    conversation: typeof conversation === 'string' ? conversation : null,
  };
}

/** At most this many of the person's first prompts are sent: they say what the session set out to do. */
const CONVERSATION_FIRST_PROMPTS = 2;
/** And at most this many of their latest: they say what it is about now. */
const CONVERSATION_LATEST_PROMPTS = 4;
/** Each is cut here: a prompt's opening carries what it is about. */
const CONVERSATION_PROMPT_MAX_CHARS = 600;

/** The prompts a title is written from, and after how many of them some were left out (`null`: none). */
export interface PromptsToTitle {
  prompts: string[];
  gapAfter: number | null;
}

/**
 * The prompts a conversation's title is written from, out of what two reads of
 * it found: `head` from its start, `tail` from its end. All of them when there
 * are few; else the first and the latest, with the gap marked between.
 *
 * `met` says the reads left nothing unread between them. `overlap` says they
 * may have read the same stretch twice (a host's transcript is read by byte
 * offset, not by entry): the tail's prompts that the head already ends with
 * (the longest such run) are counted once. A cloud chat's reads are cut apart
 * by line number and never overlap.
 */
export function promptsToTitle(
  head: readonly string[],
  tail: readonly string[] = [],
  { met = true, overlap = false }: { met?: boolean; overlap?: boolean } = {},
): PromptsToTitle {
  if (!met) {
    const first = head.slice(0, CONVERSATION_FIRST_PROMPTS);
    const latest = tail.slice(-CONVERSATION_LATEST_PROMPTS);
    return { prompts: [...first, ...latest], gapAfter: first.length };
  }
  const all = [...head, ...tail.slice(overlap ? sharedRun(head, tail) : 0)];
  if (all.length <= CONVERSATION_FIRST_PROMPTS + CONVERSATION_LATEST_PROMPTS) {
    return { prompts: all, gapAfter: null };
  }
  return {
    prompts: [
      ...all.slice(0, CONVERSATION_FIRST_PROMPTS),
      ...all.slice(-CONVERSATION_LATEST_PROMPTS),
    ],
    gapAfter: CONVERSATION_FIRST_PROMPTS,
  };
}

/** How many prompts `head` ends with that `tail` opens with: the longest such run. */
function sharedRun(head: readonly string[], tail: readonly string[]): number {
  for (let run = Math.min(head.length, tail.length); run > 0; run -= 1) {
    const end = head.slice(head.length - run);
    if (end.every((prompt, index) => prompt === tail[index])) return run;
  }
  return 0;
}

/** Lines of the CLI's own that open the person's turn: nothing the person typed. */
const CLI_LINES = [
  'Caveat:',
  '[Request interrupted',
  '<local-command-',
  '<task-notification>',
  '<system-reminder>',
  '<bash-',
];
const COMMAND_NAME = /<command-name>([^<]*)<\/command-name>/;
const COMMAND_ARGS = /<command-args>([\s\S]*?)<\/command-args>/;
/** System reminders the CLI puts before the person's words, in a block of their own or the same one. */
const LEADING_REMINDERS = /^(?:\s*<system-reminder>[\s\S]*?<\/system-reminder>)+/;
const REMINDER_OPEN = '<system-reminder>';
const REMINDER_CLOSE = '</system-reminder>';
/** The tags Claude Code wraps around a paste; the words inside are the person's. */
const PASTED_CONTENT = /<\/?pasted_content(?:\s[^>]*)?>/g;

/**
 * A `user` entry's text as the person typed it, or `''` when it is the CLI's
 * own: the runner's `typedText`, which names a session from its first prompt,
 * so both count the same lines as prompts. Both are held to the cases in the
 * runner's `transcript/testdata/typed-prompts.json`; a change to either is a
 * case added there. A slash command reads as
 * `/name arguments` (and is nothing without arguments); reminders around the
 * words go; a paste loses its tags, after the line is told apart, so a paste
 * that starts like one of the CLI's lines stays the person's.
 */
export function typedText(text: string): string {
  const words = withoutTrailingReminders(text.replace(LEADING_REMINDERS, '')).trim();
  return classified(words).replace(PASTED_CONTENT, '').trim();
}

function classified(text: string): string {
  if (!text || CLI_LINES.some((prefix) => text.startsWith(prefix))) return '';
  if (!text.startsWith('<command-')) return text;
  const args = COMMAND_ARGS.exec(text)?.[1]?.trim();
  if (!args) return '';
  const name = COMMAND_NAME.exec(text)?.[1]?.trim();
  return name ? `${name} ${args}` : args;
}

/** Cuts the reminders that end the text, one at a time, so one quoted inside a paste stays. */
function withoutTrailingReminders(text: string): string {
  let rest = text;
  for (;;) {
    const trimmed = rest.trimEnd();
    if (!trimmed.endsWith(REMINDER_CLOSE)) return rest;
    const open = trimmed.lastIndexOf(REMINDER_OPEN);
    if (open < 0) return rest;
    rest = trimmed.slice(0, open);
  }
}

/**
 * A block the chat page cut (`truncated`) without the reminder it was in the
 * middle of: one opened and never closed can only run to the cut, so it goes
 * from its opening to the end. What came before it stays.
 */
function withoutCutReminder(text: string): string {
  const open = text.lastIndexOf(REMINDER_OPEN);
  if (open < 0 || text.indexOf(REMINDER_CLOSE, open) >= 0) return text;
  return text.slice(0, open);
}

/**
 * The person's prompts in a conversation, oldest first: the {@link typedText}
 * of each `user` entry. One that carries a tool's result is the agent's
 * bookkeeping, not a prompt, as the runner reads it. The runner reads the
 * whole line; the chat page this reads has long blocks cut, so a reminder cut
 * there is taken off first ({@link withoutCutReminder}).
 */
export function promptsOf(entries: readonly SessionTranscriptEntry[]): string[] {
  return entries.flatMap((entry) => {
    if (entry.role !== 'user') return [];
    if (entry.parts.some((part) => part.kind === 'tool_result')) return [];
    const text = typedText(
      entry.parts
        .filter((part) => part.kind === 'text' && part.text)
        .map((part) => (part.truncated ? withoutCutReminder(part.text ?? '') : (part.text ?? '')))
        .join('\n'),
    );
    return text ? [text] : [];
  });
}

/**
 * The request that asks a model for a conversation's title, from the person's
 * prompts alone: what leaves the host is still only what the person wrote,
 * never the agent's answers or the code it read. `gapAfter` marks prompts left
 * out between the first and the latest ({@link promptsToTitle}); the
 * session's `current` name is sent so a name that still fits is kept rather
 * than reworded. Strict and deterministic for the same reasons as
 * {@link sessionTitleRequest}.
 */
export function conversationTitleRequest(
  prompts: readonly string[],
  options: { gapAfter?: number | null; current?: string | null } = {},
): SessionTitleRequest {
  const listed = prompts.map(
    (prompt, index) => `${index + 1}. ${codePoints(prompt, CONVERSATION_PROMPT_MAX_CHARS)}`,
  );
  const { gapAfter } = options;
  if (typeof gapAfter === 'number' && gapAfter > 0 && gapAfter < listed.length) {
    listed.splice(gapAfter, 0, '(…)');
  }
  const current = options.current?.trim();
  const request = quoted(listed.join('\n\n'));
  return {
    system: titleInstruction('system/title.conversation'),
    messages: [
      {
        role: 'user',
        content: current ? `${request}\n\n<current-name>${current}</current-name>` : request,
      },
    ],
    maxTokens: 32,
    temperature: 0,
  };
}

/** The first `max` code points of `text`, so no emoji is cut in half. */
function codePoints(text: string, max: number): string {
  const points = Array.from(text);
  return points.length <= max ? text : points.slice(0, max).join('');
}

/**
 * A title made from the prompt's own words, or `null` when it has none worth
 * using (only a code block, only a link).
 *
 * Deterministic on purpose: it is the fallback for a model that did not answer,
 * so it must not need one, and the same prompt naming two sessions two
 * different things would be noise.
 */
export function titleFromPrompt(prompt: string): string | null {
  const firstLine = prompt
    // A pasted code block or stack trace is context, not the task.
    .replace(/```[\s\S]*?(?:```|$)/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .split('\n')
    .map((line) => line.replace(/^\s*(?:#+|[-*>]|\d+[.)])\s*/, '').trim())
    .find((line) => /[\p{L}\p{N}]/u.test(line));
  if (!firstLine) return null;

  let text = firstLine.replace(/\s+/g, ' ');
  for (let changed = true; changed; ) {
    changed = false;
    for (const filler of FILLER) {
      const next = text.replace(filler, '');
      if (next !== text && /[\p{L}\p{N}]/u.test(next)) {
        text = next;
        changed = true;
      }
    }
  }

  // The first sentence is the task; what follows is usually how.
  const sentence = text.split(/(?<=[.!?])\s/)[0] ?? text;
  const title = fitWords(sentence.split(' ').slice(0, MAX_WORDS));
  return title ? capitalise(title) : null;
}

/**
 * A model's answer, as a title: the first line that is not empty, without a
 * reasoning block, quotes or a trailing period, and within the length a sidebar
 * shows. `null` when nothing is left.
 *
 * The open-weights models this is usually asked of are the ones that answer
 * with a `<think>` block first; that is removed rather than truncated into the
 * name.
 */
export function cleanModelTitle(answer: string): string | null {
  const line = answer
    .replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, '')
    .split('\n')
    .map((candidate) => candidate.trim())
    .find((candidate) => candidate.length > 0);
  if (!line) return null;
  const text = line
    .replace(/^(?:title|name)\s*:\s*/i, '')
    // The conversation is sent as a numbered list, and a model may echo a number.
    .replace(/^(?:\d+[.)]|[-*•])\s+/, '')
    // A model that answers with a quoted or bolded title is answering correctly enough.
    .replace(/^["'`*_]+|["'`*_.]+$/g, '')
    .trim();
  if (!text) return null;
  return text.length <= SESSION_NAME_MAX_LENGTH ? text : fitWords(text.split(' '));
}

/** As many whole words as fit, or the first word cut when even it does not. */
function fitWords(words: readonly string[]): string {
  let title = '';
  for (const word of words) {
    const next = title ? `${title} ${word}` : word;
    if (next.length > SESSION_NAME_MAX_LENGTH) break;
    title = next;
  }
  if (!title) title = (words[0] ?? '').slice(0, SESSION_NAME_MAX_LENGTH);
  return title.replace(/[\s,;:.!?-]+$/, '');
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
