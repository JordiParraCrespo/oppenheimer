import {
  COMMAND_NAME,
  commandArgsOf,
  LEADING_REMINDERS,
  withoutPasteTags,
} from '@oppenheimer/shared/text';

/**
 * What the person typed, read out of a user line of Claude Code's transcript.
 * The CLI writes more than the person's words on those lines: wrappers around
 * what they typed, and lines of its own. Each is one entry below, so the next
 * one the CLI adds is a line here, not a branch in the turn builder.
 */

/**
 * What the CLI puts before or after the person's words on the same line, as a
 * text block of its own or in the same string: a system reminder. It goes,
 * contents and all, before the line is read. Only the ends are cut, so a
 * paste that quotes one keeps it.
 */
const SURROUNDING: readonly RegExp[] = [
  LEADING_REMINDERS,
  /(?:<system-reminder>(?:(?!<system-reminder>)[\s\S])*?<\/system-reminder>\s*)+$/,
];

/**
 * A user line without the system reminders at either end: what is read for
 * everything else, a background task's end and an interrupt among it.
 */
export function withoutReminders(raw: string): string {
  return SURROUNDING.reduce((text, around) => text.replace(around, ''), raw);
}

/** Tags the CLI wraps around part of what was typed; the words inside stay. */
const UNWRAPPED: readonly ((text: string) => string)[] = [
  // Text pasted into the prompt.
  withoutPasteTags,
];

/** How a line the CLI writes for the person reads as typed. */
const REWRITES: readonly { readonly prefix: string; readonly read: (value: string) => string }[] = [
  {
    // A slash command: `/name arguments`.
    prefix: '<command-',
    read: (value) => {
      const name = COMMAND_NAME.exec(value)?.[1]?.trim() ?? '';
      const args = commandArgsOf(value);
      return [name, args].filter(Boolean).join(' ');
    },
  },
  {
    // A shell command run from the prompt: `! command`.
    prefix: '<bash-input>',
    read: (value) => `! ${value.replace(/<\/?bash-input>/g, '').trim()}`,
  },
];

/** Lines that are the CLI's own, not the person's: a caveat, a command's output. */
const CLI_LINES: readonly string[] = [
  'Caveat:',
  '<local-command-',
  '<bash-stdout',
  '<bash-stderr',
  // A reminder left unclosed: the CLI's, whatever follows.
  '<system-reminder>',
];

/**
 * Whether a user line is the host's: Oppenheimer types it into the agent's
 * prompt in a frame of its own (a pull request's event, a wake the agent
 * set, a child session's report). The agent wakes on it; the chat does not
 * show it. Read as written, so a paste of one stays the person's.
 */
export function isHostWake(raw: string): boolean {
  return withoutReminders(raw).trim().startsWith('<oppenheimer from=');
}

/**
 * The person's words as they typed them, or `null` for a line that is the
 * CLI's own. The line is told apart as written, wrappers and all, so pasted
 * text that happens to start like one of the CLI's lines stays the person's.
 */
export function typedPrompt(raw: string): string | null {
  const value = withoutReminders(raw).trim();
  if (CLI_LINES.some((prefix) => value.startsWith(prefix))) return null;
  const rewrite = REWRITES.find(({ prefix }) => value.startsWith(prefix));
  const typed = UNWRAPPED.reduce(
    (text, withoutTags) => withoutTags(text),
    rewrite ? rewrite.read(value) : value,
  ).trim();
  return typed === '' ? null : typed;
}
