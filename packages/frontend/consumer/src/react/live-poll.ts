import type { QueryKey } from '@tanstack/react-query';
import { useStreamCovers } from './workspace-stream-status';

/**
 * Every poll the console runs against the API: how often it asks, and whether
 * it keeps asking while the tab is hidden. A query hook in this package spreads
 * {@link usePollWhile} with its query key; nothing else names an interval, and
 * a feature asks for the hook that already polls (`useHostPresence`). A poll
 * stands down while the workspace event stream carries its fact, and only a
 * kind that says so (`streamCanCover: true`) whose read the stream announces
 * in full (`workspace-events.ts`): a new kind keeps polling until someone has
 * checked that the stream carries every change it waits on.
 *
 * `inBackground` keeps TanStack Query's interval running on a hidden document,
 * where it pauses by default. A poll that watches something finish keeps going:
 * the reader leaves the tab while it runs, and each stops once the thing
 * settles. Presence never settles, so it pauses.
 *
 * - `sessionStarting`: the session list, where a row is still being built or a
 *   deleted row stays `open` until its host answers the close (watched for at
 *   most {@link CLOSE_WATCH_MS}). One pace: the list is a sidebar, not the
 *   thing a reader is waiting on.
 * - `sessionOpening`: **one** session's own row, while it is starting. It is
 *   the only poll with an `opening` phase, because it is the only one someone
 *   is watching. A host builds the terminal *before* it clones, so the answer
 *   is usually there within a second, and asking every two seconds spent most
 *   of that second waiting for a tick with a stepper drawn over a pane that was
 *   already live. After `openingForMs` what is left is a clone, or a restart a
 *   host may answer only when it is back, and two seconds is pace enough.
 *
 *   The opening phase belongs here and not on the list because its clock is
 *   kept per query, and the list is **one** query for every session: a second
 *   session started while the first was still cloning would inherit the first
 *   one's settled tick. A detail query is per session, so each gets its own.
 * - `pairing`: whether a pairing token has been spent and its machine is online.
 * - `liveRun`: an automation run, queued for seconds and running for minutes.
 * - `chatgptLogin`: whether the person approved a ChatGPT sign-in code on
 *   OpenAI's page, which they do in another tab: it keeps going in the
 *   background. Five seconds is the pace ChatGPT's device flow usually asks
 *   for; when it asks for a slower one, the API answers the faster polls
 *   "pending" without asking ChatGPT, so this interval never sets the pace.
 * - `whatsappPairing`: Settings → WhatsApp while a number pairs: the host
 *   issues a new QR code every twenty seconds or so, and the phone that scans
 *   one is told so at once, so two seconds keeps the code drawn current. It
 *   keeps going in the background, where the reader has their phone out. The
 *   workspace stream carries no device state.
 * - `telegramConnecting`: Settings → Telegram while an online host checks a
 *   bot's token with Telegram, which takes a second or two, or reconnects.
 *   Not in the background: nothing waits on the reader there.
 * - `sessionPorts`: the ports a session listens on, while its Browser tab is
 *   open: a dev server the agent just started shows within a few seconds.
 *   Not in the background, and the workspace stream carries no such fact.
 * - `sessionWindows`: the shells a session has, while its side pane is open:
 *   one opened or ended on another device shows, and a host back online
 *   offers Terminal again. Each read asks the host, so it is slower than the
 *   ports'. Not in the background, and the workspace stream carries no such
 *   fact.
 * - `hostPresence`: a host going on or offline (Settings → Hosts), or coming
 *   back while a session's terminal waits on it. A reader who left the tab is
 *   redialled by the terminal's own visibility wake, so it still pauses.
 * - `cloudSession`: the session list while a cloud session's run is working
 *   at its vendor, for minutes. A list read is what asks the vendor (a few
 *   sessions, none more than once in thirty seconds, whatever this asks), so
 *   five seconds costs the vendor nothing more. It keeps going on a hidden
 *   tab, the one a reader leaves while an agent works. The workspace stream
 *   carries no vendor's news, so it never stands this poll down.
 */
export const LIVE_POLL = {
  sessionStarting: { interval: 2000, inBackground: true, streamCanCover: true },
  sessionOpening: {
    interval: 2000,
    openingInterval: 300,
    openingForMs: 3000,
    inBackground: true,
    streamCanCover: true,
  },
  pairing: { interval: 3000, inBackground: true, streamCanCover: true },
  liveRun: { interval: 5000, inBackground: true },
  chatgptLogin: { interval: 5000, inBackground: true },
  whatsappPairing: { interval: 2000, inBackground: true },
  telegramConnecting: { interval: 2000, inBackground: false },
  hostPresence: { interval: 15_000, inBackground: false },
  cloudSession: { interval: 5000, inBackground: true },
  sessionPorts: { interval: 3000, inBackground: false },
  sessionWindows: { interval: 10_000, inBackground: false },
  /**
   * The PR queue while a watched repository is still being read from GitHub
   * whole (`syncing`): the API's reconciling read is queued as the repository
   * is watched and takes seconds, and the rows land as it answers. Not in the
   * background: nobody is watching a page they left. The stream has no event
   * for "the read has finished", so it never stands this poll down.
   */
  pullRequestsSyncing: { interval: 4000, inBackground: false },
  /**
   * A bot's dream after Settings → Memory's Tidy now, until a dream newer
   * than the ask lands (a few minutes at most: one with nothing to tidy
   * writes none). A model call of seconds to a minute. Not in the background,
   * and the workspace stream carries no dream.
   */
  memoryDream: { interval: 5000, inBackground: false },
  /**
   * Every read the Inbox draws, while the Inbox is open, so what changed
   * where the stream does not reach (GitHub's queues, a vendor's session)
   * lands without a click on Refresh. A minute: the queues spend GitHub's
   * budget. Not in the background, and never stood down by the stream, which
   * carries none of GitHub's news.
   */
  inbox: { interval: 60_000, inBackground: false },
  /**
   * The workspace's pending approvals behind the sidebar's and the rail's
   * amber dots, while the workspace stream is down or turned off: a card
   * raised or answered elsewhere lands within this. Not in the background,
   * and stood down while the stream announces `botApproval.changed`.
   */
  botApprovals: { interval: 15_000, inBackground: false, streamCanCover: true },
  /**
   * Which bots are working and which wait on you, behind the sidebar's
   * shimmering names and amber dots. A turn queued or ended and a card raised
   * are announced (`botTurn.changed`, `botApproval.changed`), but a chat read
   * on another device, which takes a failure's amber dot off, is not, so this
   * keeps running while the stream is live. Not in the background.
   */
  botActivity: { interval: 15_000, inBackground: false, streamCanCover: true },
  /**
   * The health of the Gmail accounts a routine's card shows, while it shows
   * them: the API's poll reads each watched account once a minute and records
   * how it went, so a disconnect, a failing read or a recovery lands on the
   * card within that minute. Not in the background, and the workspace stream
   * carries no mail health, so it never stands this poll down.
   */
  gmailWatch: { interval: 60_000, inBackground: false },
  /**
   * Analytics while it is open: a runner reports tokens and tool calls as an
   * agent works, and another tab records attended time, so the range on
   * screen, which always ends today, keeps filling in. A minute, the pace the
   * time is recorded at. Not in the background, and the workspace stream
   * announces none of those measurements.
   */
  analytics: { interval: 60_000, inBackground: false },
  /**
   * A session's windows while its agent is not installed on its host, so the
   * pane that says how to install it gives way to the agent within seconds
   * of an install. Each read asks the host, which looks the agent up. In the
   * background too: a reader installs in another window and comes back. The
   * workspace stream carries no window, so it never stands this poll down.
   */
  agentInstall: { interval: 3000, inBackground: true },
} as const;

export type LivePollKind = keyof typeof LIVE_POLL;

/** The two TanStack options a poll is, so a hook can leave them out of what it accepts. */
export type PollKeys = 'refetchInterval' | 'refetchIntervalInBackground';

export interface Poll<TData> {
  refetchInterval: number | false | ((query: PollQuery<TData>) => number | false);
  refetchIntervalInBackground: boolean;
}

/** What {@link pollWhile} reads off the query TanStack hands its interval callback. */
export interface PollQuery<TData> {
  queryHash: string;
  state: { data?: TData };
}

/**
 * When each polling query started asking, so a poll with an `opening` phase
 * knows whether it is still in it. Keyed by the query's hash and dropped the
 * moment that query stops polling, which is also what makes a later start —
 * a second session, a restart — open fast again rather than inherit the first
 * one's clock.
 */
const askingSince = new Map<string, number>();

/** The interval this tick, for a poll that opens faster than it settles. */
function intervalFor(kind: LivePollKind, queryHash: string): number {
  const poll = LIVE_POLL[kind];
  if (!('openingInterval' in poll)) return poll.interval;
  const now = Date.now();
  let began = askingSince.get(queryHash);
  if (began === undefined) {
    began = now;
    askingSince.set(queryHash, began);
  }
  return now - began < poll.openingForMs ? poll.openingInterval : poll.interval;
}

/** The interval a query polls at while `active` holds, and `false` once it does not. */
function intervalWhile<TData>(
  kind: LivePollKind,
  active: boolean | ((data: TData | undefined) => boolean),
): Poll<TData>['refetchInterval'] {
  const poll = LIVE_POLL[kind];
  const opens = 'openingInterval' in poll;
  // A poll with no opening phase stays a number, which is what it means: one
  // pace, whoever asks.
  const paced = (query: PollQuery<TData>) =>
    opens ? intervalFor(kind, query.queryHash) : poll.interval;
  if (typeof active === 'function') {
    return (query) => {
      if (!active(query.state.data)) {
        // Settled: forget when it started, so the next thing this query
        // waits on opens fast rather than continuing an old clock.
        if (opens) askingSince.delete(query.queryHash);
        return false;
      }
      return paced(query);
    };
  }
  if (!active) return false;
  return opens ? paced : poll.interval;
}

/**
 * The options that make a query poll as `kind` says, while `active` holds:
 * `true` for as long as the query is mounted, or a predicate over the rows the
 * query holds that says whether the thing is still moving.
 *
 * Spread it after the caller's options, so the catalog decides and a caller
 * cannot hand a different interval or turn the hidden-tab bit off.
 */
export function pollWhile<TData>(
  kind: LivePollKind,
  active: boolean | ((data: TData | undefined) => boolean),
): Poll<TData> {
  return {
    refetchInterval: intervalWhile(kind, active),
    refetchIntervalInBackground: LIVE_POLL[kind].inBackground,
  };
}

/**
 * Two polls over one query as one: whichever asks sooner sets the pace, and
 * it keeps going on a hidden tab when either would. For a query that waits
 * on two kinds of thing at once (the session list: a row being built, and a
 * vendor's run), each with its own kind and its own reason to stop.
 */
export function eitherPoll<TData>(a: Poll<TData>, b: Poll<TData>): Poll<TData> {
  const at = (poll: Poll<TData>, query: PollQuery<TData>) =>
    typeof poll.refetchInterval === 'function' ? poll.refetchInterval(query) : poll.refetchInterval;
  return {
    refetchInterval: (query) => {
      const first = at(a, query);
      const second = at(b, query);
      if (first === false) return second;
      if (second === false) return first;
      return Math.min(first, second);
    },
    refetchIntervalInBackground: a.refetchIntervalInBackground || b.refetchIntervalInBackground,
  };
}

/**
 * How long the session list keeps watching a deleted session's row. A host
 * that is online answers a close in seconds; one that is offline answers only
 * when it is back, and the list stops asking after this.
 */
export const CLOSE_WATCH_MS = 60_000;

/**
 * How long a session's detail keeps watching a restart it asked for.
 *
 * A restart records a request, not an outcome: the row stays stopped until the
 * host says it brought the terminal back, which is a clone-free relaunch and
 * takes seconds. Without the watch the pane sits on "the turn has ended" until
 * something else refetches, which is a reload the reader should not have to
 * think of. A host that is offline never answers, and the watch stops asking.
 */
export const RESTART_WATCH_MS = 60_000;

/**
 * `pollWhile` for a query the workspace event stream may cover: while the
 * stream is live and announces every change to `queryKey`
 * (`workspace-events.ts`), the poll stands down; the moment it is not, it
 * polls again. A query the stream does not cover polls as `pollWhile` says.
 */
export function usePollWhile<TData>(
  kind: LivePollKind,
  queryKey: QueryKey,
  active: boolean | ((data: TData | undefined) => boolean),
): Poll<TData> {
  const poll = LIVE_POLL[kind];
  const streamCanCover = 'streamCanCover' in poll && poll.streamCanCover;
  // Called unconditionally: it is a hook, and whether the answer is used is
  // the poll kind's business, not the render's.
  const covered = useStreamCovers(queryKey);
  if (covered && streamCanCover) {
    return { refetchInterval: false, refetchIntervalInBackground: poll.inBackground };
  }
  return pollWhile(kind, active);
}
