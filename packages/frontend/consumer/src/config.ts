import { Duration } from '@oppenheimer/shared/time';

/**
 * The console's tunables: the decisions about time and paging the product
 * package and the console make. The generic ones (query freshness, clock
 * ticks, retries) are the kernel's `CORE_CONFIG`; every poll is `LIVE_POLL`
 * (`src/react/live-poll.ts`), the catalog `pollWhile()` reads. Units, protocol
 * facts and small single-use values stay where they are used.
 */
export const CONSUMER_CONFIG = {
  sessions: {
    /** Entries per page of a session's start log. */
    startLogPageSize: 50,
    /** How many pages of start log a start may span before the reader stops asking. */
    maxStartLogPages: 20,
    /**
     * How long reads of the start log may keep failing before the pane says
     * so, over its steps or its chat. Each read retries once and the log is polled every 0.3–2s, so a
     * blip is cleared a tick later; this is two or three failed ticks in a row.
     */
    startLogStallMs: 6000,
  },
  /**
   * A Claude Code cloud session's chat, read from what its hook sent the API.
   */
  cloudChat: {
    /**
     * How often the open chat reads on from where it stopped. The hook posts
     * as the agent writes, so this is how far behind the chat may draw it;
     * each read is the lines since the last one, so it costs little.
     */
    readEveryMs: 1500,
  },
  /** The terminal's link to the host. */
  stream: {
    /** The delays between reconnect attempts, with jitter on top. */
    reconnectLadderMs: [500, 1_000, 2_000, 5_000, 10_000, 30_000],
    /**
     * How old the first key typed on a lost connection may be for the typing to
     * be sent once it is back. The link drops for seconds at a time; an
     * answer older than this could land on a question the reader never saw.
     */
    heldTypingMs: 30_000,
    /**
     * How much typing is kept to send again. More than this is a paste, and
     * part of one is worse than none.
     */
    heldTypingBytes: 256 * 1024,
  },
  /** A session's device in the Simulator pane (`device-stream.ts`). */
  device: {
    /**
     * How long a tap or swipe made while the device's socket redials is kept
     * to send once it is back. The link drops for one to eight seconds at a
     * time; input older than this would land on a screen the reader no
     * longer sees, so it is dropped rather than replayed.
     */
    heldInputMs: 4_000,
  },
  /** The workspace event stream (`src/react/workspace-events.ts`). */
  workspaceEvents: {
    /**
     * The shortest gap between two refetches of one read the stream asks for.
     * A burst of events (a working agent reports each state and each rewording
     * of its status, each one naming the session and host lists) is one
     * refetch at its start and one at its end. The API's per-route limit
     * (`RATE_LIMIT_DEFAULT_LIMIT`, 100 a minute) is one budget for every tab of
     * a signed-in browser; two seconds is the session list's own poll pace, so
     * a busy workspace costs a tab at most 30 list reads a minute, as it did
     * before the stream.
     */
    refetchGapMs: 2000,
  },
  automations: {
    /** How long a GitHub trigger's "would have matched" preview stays fresh. */
    triggerPreviewStaleMs: 30_000,
  },
  permissions: {
    /** How long the permission catalog stays fresh: it only changes when someone's roles change. */
    catalogStaleMs: Duration.minutes(5).toMilliseconds(),
  },
  organizations: {
    /**
     * How long the workspace-address field waits after a keystroke before it
     * asks the API, so a word costs one request rather than one per letter.
     */
    addressCheckDebounceMs: 400,
    /**
     * How long an address-availability answer is kept once nothing reads it.
     * Never fresh (an address is free until somebody takes it); kept only so
     * typing back to a word just checked does not flash.
     */
    slugCheckGcMs: 30_000,
  },
} as const;
