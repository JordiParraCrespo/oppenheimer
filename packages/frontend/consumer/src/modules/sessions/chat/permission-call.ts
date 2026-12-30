import type { ChatPermissionPrompt } from './permission-prompt';
import type { ChatToolCall } from './session-chat-types';

// Which call a permission dialog asks about, by its words alone: how each agent
// draws a dialog is its spec's (`permissionPromptOf`), read before this.

/** Words without the spaces a dialog wraps and indents them with. */
const bare = (text: string) => text.replace(/\s+/gu, '');

/** What a command's dialog calls it, in its head, its question or its first line. */
const COMMAND = /\bcommand\b|^Allow execution of: |^Approval required: Bash$/iu;
/** The shell prompt a dialog may draw a command after; what is over it says why it runs. */
const PROMPT = /^\$\s/u;

const asksCommand = ({ title, head, detail }: ChatPermissionPrompt) =>
  [title, head ?? '', detail[0]?.startsWith('#') ? detail[0] : ''].some((said) =>
    COMMAND.test(said),
  ) || detail.some((line) => PROMPT.test(line));

/** What a dialog about a file or a page calls it. One about a tool is neither's, whatever its arguments name. */
const FILE = /\b(?:file|files|edits?|write|create|changes?)\b/iu;
const LOOK = /\b(?:file|read|(?:web)?fetch|url|web|search|access)\b/iu;
const TOOL = /\btools?\b/iu;

/** Whether the dialog, by what it calls itself, can be about a call of this kind. */
function canBeAbout(prompt: ChatPermissionPrompt, { kind }: ChatToolCall): boolean {
  if (asksCommand(prompt)) return kind === 'command';
  const said = `${prompt.title} ${prompt.head ?? prompt.detail[0] ?? ''}`;
  if (TOOL.test(said)) return false;
  if (kind === 'edit' || kind === 'write') return FILE.test(said);
  return (kind === 'read' || kind === 'web' || kind === 'search') && LOOK.test(said);
}

/** Whether a dialog that hides lines of its command shows this one's others, and hides as many as it has. */
function hidesRestOf({ detail, hidden }: ChatPermissionPrompt, command: string): boolean {
  if (!hidden) return false;
  const { at } = hidden;
  const lines = command.split('\n').filter((line) => line.trim() !== '');
  const after = detail.length - at - 1;
  const shown = [...lines.slice(0, at), ...(after > 0 ? lines.slice(-after) : [])];
  const said = detail.filter((_, index) => index !== at);
  return (
    lines.length === said.length + hidden.lines &&
    shown.every((line, index) => bare(line) === bare(said[index] ?? ''))
  );
}

/** The command a dialog asks about, spaces aside: all it says but why it runs. */
function commandOf({ detail }: ChatPermissionPrompt, description: string | null): string {
  const from = detail.findIndex((line) => PROMPT.test(line));
  if (from >= 0) return bare(detail.slice(from).join(' ').replace(PROMPT, ''));
  const said = bare(detail.join(' '));
  const why = bare(description ?? '');
  return why !== '' && said.startsWith(why) ? said.slice(why.length) : said;
}

/** Whether the dialog says it is about this file, by its path or its name, before what it would put there. */
function namesFile({ title, head, detail }: ChatPermissionPrompt, path: string): boolean {
  const said = [title, head ?? '', detail[0] ?? ''];
  if (said.some((line) => bare(line).includes(bare(path)))) return true;
  const name = path.split('/').at(-1) ?? '';
  return said.some((line) =>
    line.split(/[\s/"'`()]+/u).some((word) => word === name || word === `${name}?`),
  );
}

/** Whether the dialog's words are this call's, and all of it: a part of a command is another command. */
function asksAbout(prompt: ChatPermissionPrompt, call: ChatToolCall): boolean {
  const { kind, target } = call;
  if (!target) return false;
  if (kind === 'command') {
    return commandOf(prompt, call.description) === bare(target) || hidesRestOf(prompt, target);
  }
  if (kind === 'edit' || kind === 'write') return namesFile(prompt, target);
  return bare([prompt.title, prompt.head ?? '', ...prompt.detail].join(' ')).includes(bare(target));
}

/** A file's path in a call's input as JSON, cut before it ends. */
const PATH_START = /^\{"file_path":"([^"]+)$/u;

/** Whether the dialog draws the start of this command, or of this file's path, and stops. */
function goesOn(
  prompt: ChatPermissionPrompt,
  { kind, target, description }: ChatToolCall,
): boolean {
  const path = PATH_START.exec(prompt.detail[0] ?? '')?.[1];
  if (path) return bare(target ?? '').startsWith(bare(path));
  const said = commandOf(prompt, description);
  const command = bare(target ?? '');
  return (
    kind === 'command' &&
    prompt.startsOnly === true &&
    said !== '' &&
    command !== said &&
    command.startsWith(said)
  );
}

/**
 * Which open call the dialog asks about, by its own words: an agent that
 * makes several calls at once asks about them one after another, in any
 * order, with every one of them open. Two it could be are none, unless they
 * are the same command. A lone call is it too where the dialog says nothing of
 * its own, or shows only part of the command.
 */
export function askedCall(
  prompt: ChatPermissionPrompt,
  open: readonly ChatToolCall[],
): ChatToolCall | null {
  const [only] = open;
  if (!only) return null;
  if (prompt.cut === 'top') {
    if (only.kind !== 'command' || open.length > 1) return null;
    const target = bare(only.target ?? '');
    return prompt.detail.every((line) => target.includes(bare(line))) ? only : null;
  }
  const calls = open.filter((call) => canBeAbout(prompt, call));
  if (prompt.detail.length === 0) return open.length === 1 ? (calls[0] ?? null) : null;
  const named = calls.filter((call) => asksAbout(prompt, call) || goesOn(prompt, call));
  const [first] = named;
  if (!first) return null;
  const same = named.every((call) => call.kind === 'command' && call.target === first.target);
  return named.length === 1 || same ? first : null;
}
