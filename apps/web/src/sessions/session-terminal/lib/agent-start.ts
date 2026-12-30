/**
 * How long the screen stays still, once the agent has drawn, before the agent
 * is taken to read what is typed: `agy` 1.6 throws away the first keys that
 * reach it while it still draws its first screen.
 */
const DRAWN_QUIET_MS = 500;
/** The longest that is waited for: an agent already at work never goes still. */
const DRAWN_MAX_MS = 3000;

/**
 * Tells when the agent on a terminal just attached to takes input: its first
 * glyph is on the screen (`drew`), what it writes has gone quiet
 * (`wrote`, for every chunk) and it is `ready`: not on a question it opens
 * with (an API key to use, a folder to trust), which would take a message for
 * its answer. That one is waited for however long it stands. `onStarted` is called once.
 */
export function watchAgentStart(onStarted: () => void, ready: () => boolean = () => true) {
  let drawn = false;
  let quiet: ReturnType<typeof setTimeout> | null = null;
  let most: ReturnType<typeof setTimeout> | null = null;
  const stop = () => {
    drawn = false;
    if (quiet) clearTimeout(quiet);
    if (most) clearTimeout(most);
  };
  const look = () => {
    if (!ready()) return;
    stop();
    onStarted();
  };
  const settle = () => {
    if (quiet) clearTimeout(quiet);
    quiet = setTimeout(look, DRAWN_QUIET_MS);
  };
  return {
    drew(): void {
      drawn = true;
      settle();
      most = setTimeout(look, DRAWN_MAX_MS);
    },
    wrote(): void {
      if (drawn) settle();
    },
    stop,
  };
}
