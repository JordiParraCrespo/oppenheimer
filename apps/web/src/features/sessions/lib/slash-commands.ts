import { leadThenFollow, type SlashCommand } from '@oppenheimer/frontend-web';
import type { ChatCommand } from '@oppenheimer/shared/protocol';

/**
 * Claude Code's own commands the chat's `/` menu offers: the ones that act in
 * the terminal and answer in the transcript, so the chat shows what they did.
 * A command that opens a picker or an editor in the terminal is left out.
 */
const CLAUDE_BUILT_IN_COMMANDS = ['clear', 'compact', 'context', 'cost', 'init', 'review'] as const;

type BuiltIn = (typeof CLAUDE_BUILT_IN_COMMANDS)[number];

/** What each built-in says in the menu, by its translation key. */
const BUILT_IN_DESCRIPTIONS = {
  clear: 'sessions.chat.slash.builtIn.clear',
  compact: 'sessions.chat.slash.builtIn.compact',
  context: 'sessions.chat.slash.builtIn.context',
  cost: 'sessions.chat.slash.builtIn.cost',
  init: 'sessions.chat.slash.builtIn.init',
  review: 'sessions.chat.slash.builtIn.review',
} as const satisfies Record<BuiltIn, string>;

type BuiltInDescriptionKey = (typeof BUILT_IN_DESCRIPTIONS)[BuiltIn];

/**
 * A command being typed just before the caret: a `/` that starts the draft or
 * follows a space or a line break, then a name's characters
 * (`chatCommandSchema`), none or more. The slash in `and/or` follows a
 * character, so it opens nothing.
 */
const TYPED_COMMAND = /(?:^|\s)(\/([A-Za-z0-9_.:-]*))$/;

/**
 * What the person is typing after `/` at `caret` in `draft`, where its slash
 * is, and whether it starts the draft (`/rec`) or sits in a sentence
 * (`ask it to /rev`); null while the caret is not at the end of a command
 * being typed, or while it sits inside a word.
 */
export function sessionSlashQuery(
  draft: string,
  caret: number | null,
): { query: string; start: number; leading: boolean } | null {
  if (caret === null || caret > draft.length) return null;
  // Inside a word (`/revi|ew`) a pick would keep the rest of it: only at its end.
  if (/\S/.test(draft.charAt(caret))) return null;
  const match = TYPED_COMMAND.exec(draft.slice(0, caret));
  if (!match?.[1] || match[2] === undefined) return null;
  const start = caret - match[1].length;
  return { query: match[2], start, leading: start === 0 };
}

/**
 * The draft once `name` is picked: the `/query` before the caret gives way
 * to `/<name>` and a space (none when a space already follows), the caret
 * past that space, for the command's input to follow.
 */
export function insertCommand(
  draft: string,
  at: { start: number; caret: number },
  name: string,
): { text: string; caret: number } {
  const after = draft.slice(at.caret);
  const inserted = /^\s/.test(after) ? `/${name}` : `/${name} `;
  return {
    text: `${draft.slice(0, at.start)}${inserted}${after}`,
    // Past the space either way, so what is typed next is the command's input.
    caret: at.start + `/${name} `.length,
  };
}

/**
 * The menu's rows for what is typed: the project's skills and commands that
 * match first, since they are what the person cannot type from memory, then
 * Claude Code's built-ins, within the menu's cap. A project's command under a
 * built-in's name is left out, since `/<name>` runs the built-in. A command
 * in a sentence (`leading` false) offers no built-ins: Claude Code runs one
 * only as the whole message, while a skill named anywhere in it is read.
 */
export function sessionSlashRows(
  typed: { query: string; leading: boolean },
  project: readonly ChatCommand[],
  describe: (key: BuiltInDescriptionKey) => string,
): { project: SlashCommand[]; builtIns: SlashCommand[] } {
  const reserved: readonly string[] = CLAUDE_BUILT_IN_COMMANDS;
  const [own, builtIns] = leadThenFollow(
    project
      .filter((command) => !reserved.includes(command.name))
      .map((command) => ({
        id: `${command.kind}:${command.name}`,
        name: command.name,
        command: `/${command.name}`,
        description: command.description ?? '',
      })),
    (typed.leading ? CLAUDE_BUILT_IN_COMMANDS : []).map((name) => ({
      id: `built-in:${name}`,
      name,
      command: `/${name}`,
      description: describe(BUILT_IN_DESCRIPTIONS[name]),
    })),
    typed.query,
  );
  return { project: own, builtIns };
}
