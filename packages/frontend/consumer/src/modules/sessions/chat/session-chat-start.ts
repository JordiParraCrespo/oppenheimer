import { HOME } from '@oppenheimer/shared/sessions';
import { modelOf } from './session-chat-entries';
import { record, text } from './transcript-values';

/**
 * What Claude Code prints beside its mascot when it starts, as far as its
 * transcript has it: the runner sends the CLI's version and folder with each
 * message of the person, and an answer names its model. A runner from before
 * it did, and a log that never had them, leave them out.
 */
export interface ChatStart {
  version: string | null;
  /** The model the agent first answered on; none before it has. */
  model: string | null;
  /** The folder, with the home directory as `~`, as the CLI shows it. */
  folder: string | null;
}

/** How far down each is looked for: past the local commands that can come before the first answer. */
const LINES_READ = 200;

/** Where macOS and Linux keep a person's home: the transcript names the folder, never the home. */
const HOME_FOLDER = /^(?:\/Users\/[^/]+|\/home\/[^/]+|\/root)(?=\/|$)/;

/** The start of a conversation, the first of each its lines say; none when they say nothing. */
export function startOf(lines: readonly { entry: unknown }[]): ChatStart | null {
  const start: ChatStart = { version: null, model: null, folder: null };
  for (const line of lines.slice(0, LINES_READ)) {
    const entry = record(line.entry);
    start.version ??= text(entry?.version);
    start.folder ??= text(entry?.cwd)?.replace(HOME_FOLDER, HOME) ?? null;
    if (entry?.type === 'assistant') start.model ??= modelOf(record(entry.message)?.model);
    if (start.version && start.folder && start.model) break;
  }
  return start.version || start.folder || start.model ? start : null;
}

/** The start as it was when a new reading says the same, so nothing redraws for it. */
export function sameStart(was: ChatStart | null, now: ChatStart | null): ChatStart | null {
  const isSame =
    was?.version === now?.version && was?.folder === now?.folder && was?.model === now?.model;
  return isSame ? was : now;
}
