import { HOME } from '@oppenheimer/shared/sessions';
import { record, text } from './transcript-values';

/**
 * What Claude Code prints beside its mascot when it starts, as far as its
 * transcript has it: each line of the conversation carries the CLI's version
 * and the folder it ran in. A log without them (a cloud session's) has none.
 */
export interface ChatStart {
  version: string | null;
  /** The folder, with the home directory as `~`, as the CLI shows it. */
  folder: string | null;
}

/** How far the first line that names them may be: a prompt comes within a few of the top. */
const LINES_READ = 40;

/** Where macOS and Linux keep a person's home: the transcript names the folder, never the home. */
const HOME_FOLDER = /^(?:\/Users\/[^/]+|\/home\/[^/]+|\/root)(?=\/|$)/;

/** The start of a conversation, off its first lines; none when no line says. */
export function startOf(lines: readonly { entry: unknown }[]): ChatStart | null {
  for (const line of lines.slice(0, LINES_READ)) {
    const entry = record(line.entry);
    const version = text(entry?.version);
    const folder = text(entry?.cwd)?.replace(HOME_FOLDER, HOME) ?? null;
    if (version || folder) return { version, folder };
  }
  return null;
}

/** The start as it was when a new reading says the same, so nothing redraws for it. */
export function sameStart(was: ChatStart | null, now: ChatStart | null): ChatStart | null {
  return was?.version === now?.version && was?.folder === now?.folder ? was : now;
}
