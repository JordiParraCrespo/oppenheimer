/**
 * What Claude Code's transcript puts around the words a person typed, as the CLI
 * writes it: a slash command, a system reminder, a paste. The API reads them to
 * name a session from its first prompt, and the console to draw that prompt.
 */

/** The name of a slash command, `/name`. */
export const COMMAND_NAME = /<command-name>([^<]*)<\/command-name>/;

/** What the person typed after the command's name. */
export const COMMAND_ARGS = /<command-args>([\s\S]*?)<\/command-args>/;

/** System reminders the CLI puts before the person's words, in a block of their own or the same one. */
export const LEADING_REMINDERS = /^(?:\s*<system-reminder>[\s\S]*?<\/system-reminder>)+/;

/** The tags Claude Code wraps around a paste; the words inside are the person's. */
export const PASTED_CONTENT = /<\/?pasted_content(?:\s[^>]*)?>/g;
