import { type StoredTexts, storedTexts } from '@oppenheimer/frontend-web';

/**
 * What is being written in New session's composer, kept while you are away
 * from the screen (the kit's `storedTexts`), so opening a session and coming
 * back, or reloading the page, keeps a half-written task. The files held
 * beside it are not kept. Two tabs here are two tasks, so neither follows the
 * other; the one written last is what a new visit finds.
 */
export const newSessionTexts: StoredTexts = storedTexts('oppenheimer.new-session.', {
  follow: false,
});

/** The task New session keeps, under `oppenheimer.new-session.task`. */
export const NEW_SESSION_TASK = 'task';

/**
 * The session's name typed beside the project, under
 * `oppenheimer.new-session.name`: kept with the task it belongs to while you
 * are away, and forgotten with it once the session is started.
 */
export const NEW_SESSION_NAME = 'name';

/** The task being written. */
export function newSessionTask(): string {
  return newSessionTexts.read(NEW_SESSION_TASK);
}

export function setNewSessionTask(text: string): void {
  newSessionTexts.write(NEW_SESSION_TASK, text);
}

/**
 * Forgets the task once a session has started from it: only when what was
 * sent is what is still held. A blank terminal sent no task, and a task
 * rewritten while the request was in flight was not sent, so both stay.
 */
export function forgetSentTask(sent: string | undefined): void {
  if (sent && newSessionTask().trim() === sent) setNewSessionTask('');
}

/** The name being typed, as it will be sent: trimmed, and empty for none. */
export function newSessionName(): string {
  return newSessionTexts.read(NEW_SESSION_NAME).trim();
}

export function setNewSessionName(text: string): void {
  newSessionTexts.write(NEW_SESSION_NAME, text);
}

/**
 * Forgets the name once a session has started with it, on the same terms as
 * the task: only when what was sent is what is still held.
 */
export function forgetSentName(sent: string | undefined): void {
  if (sent && newSessionName() === sent) setNewSessionName('');
}
