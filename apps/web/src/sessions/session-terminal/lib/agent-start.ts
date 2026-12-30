/**
 * How long the screen stays still, once the agent has drawn, before the agent
 * is taken to read what is typed: `agy` 1.6 throws away the first keys that
 * reach it while it still draws its first screen.
 */
const DRAWN_QUIET_MS = 500;
/**
 * The longest the screen is waited on to go still: an agent already at work
 * never does. It runs again past a question the agent opens on.
 */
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
  const cap = () => {
    most = setTimeout(() => {
      look();
      if (drawn) cap();
    }, DRAWN_MAX_MS);
  };
  const settle = () => {
    if (quiet) clearTimeout(quiet);
    quiet = setTimeout(look, DRAWN_QUIET_MS);
  };
  return {
    drew(): void {
      drawn = true;
      settle();
      cap();
    },
    wrote(): void {
      if (drawn) settle();
    },
    stop,
  };
}
