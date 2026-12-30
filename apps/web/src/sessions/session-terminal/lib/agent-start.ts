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
 * glyph is on the screen (`drew`) and what it writes has gone quiet
 * (`wrote`, for every chunk). `onStarted` is called once.
 */
export function watchAgentStart(onStarted: () => void) {
  let quiet: ReturnType<typeof setTimeout> | null = null;
  let most: ReturnType<typeof setTimeout> | null = null;
  const stop = () => {
    if (quiet) clearTimeout(quiet);
    if (most) clearTimeout(most);
    quiet = null;
    most = null;
  };
  const started = () => {
    stop();
    onStarted();
  };
  return {
    drew(): void {
      quiet = setTimeout(started, DRAWN_QUIET_MS);
      most = setTimeout(started, DRAWN_MAX_MS);
    },
    wrote(): void {
      if (!quiet) return;
      clearTimeout(quiet);
      quiet = setTimeout(started, DRAWN_QUIET_MS);
    },
    stop,
  };
}
