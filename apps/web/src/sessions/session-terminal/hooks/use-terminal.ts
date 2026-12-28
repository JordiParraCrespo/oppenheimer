import type { CodingAgentClear } from '@oppenheimer/shared/agents';
import type { PermissionPromptSpec } from '@oppenheimer/shared/sessions';
import '@xterm/xterm/css/xterm.css';
import type {
  SessionChat,
  SessionStream,
  StreamEnd,
  StreamStatus,
} from '@oppenheimer/frontend-consumer';
import { useHostPresence } from '@oppenheimer/frontend-consumer/react';
import {
  useFeatureFlag,
  useLatest,
  useOncePer,
  useSubscription,
  useTimeout,
} from '@oppenheimer/frontend-core/react';
import { useRef, useState } from 'react';
import { DIAL_GRACE_MS, RECONNECTED_FOR_MS } from '../../lib/host-link-phase';
import { identityKey } from '../../lib/identity-key';
import { onTerminalRequest, takeTerminalInput } from '../../lib/terminal-requests';
import { mountSessionTerminal } from '../lib/terminal-runtime';
import { keepTerminalSnapshot, readTerminalSnapshot } from '../lib/terminal-snapshots';
import type { WatcherHistoryState } from '../lib/watcher-history';

/**
 * Mounts a session terminal (`mountSessionTerminal`) in `containerRef` for the
 * component's lifetime and reports the link status.
 *
 * The grid's size is deliberately not state: a refit runs once per animation
 * frame during a resize, and state there re-rendered the pane sixty times a
 * second; the runtime hands the size straight to the PTY.
 *
 * The stream is *created* here so one subscription owns one lifetime: a
 * stream held in state and closed by a second one does not survive
 * StrictMode's remount, and the next terminal renders blank in development.
 * `createStream` must be a stable reference.
 *
 * `retryNow` dials at once between reconnects and opens a new stream after an
 * end. Coming back online or visible does the first on its own, so a waking
 * laptop does not sit out a thirty-second rung of the ladder.
 *
 * With `hostId`, an `offline` link also watches the host list, and a poll that
 * finds the host online redials the same way, so a reader who has just brought
 * the runner back is not left on that rung either. Only a poll answered after
 * the link went away counts: the list read before it is the one that still
 * called the host online, and redialling on it would only meet `host_offline`
 * again. Not an offline→online edge either, because the API calls a host
 * online for thirty seconds after its last heartbeat, so a runner restarted
 * inside that window never reads offline at all.
 *
 * What the pane draws of all this (`hostLinkPhaseOf`) is read off the rest of
 * the return: `awaySince`, when the link went offline and until it is live
 * again; `reconnected`, the link came back from being away a moment ago;
 * `slowDial`, the current dial has outlasted `DIAL_GRACE_MS`;
 * `hostName`, the list's name for it.
 *
 * With `chat`, the stream feeds the chat view (`SessionChat`) the agent's
 * transcript as it arrives and lends it its input, so the chat types into
 * the same PTY the grid does. `chat` must be a stable reference.
 *
 * With `snapshotKey`, the pane keeps its last picture under that key when it
 * unmounts and opens on it next time (`terminal-snapshots.ts`), so switching
 * back to a session shows its screen at once rather than the waiting state.
 */
export function useTerminal(
  createStream: () => SessionStream,
  options: {
    onEnd?: (reason: StreamEnd) => void;
    agentWindow?: boolean;
    onFiles?: (files: File[]) => void;
    hostId?: string;
    /** A watcher's pane: no input (`SessionTerminalOptions.readOnly`). */
    readOnly?: boolean;
    /** Which session window's picture to keep and restore; none without it. */
    snapshotKey?: string;
    /** The chat view this stream feeds and types for (0.7). */
    chat?: SessionChat;
    /** The agent whose screen the chat reads its working line off (`readAgentActivity`). */
    chatAgent?: string;
    /** How the agent's prompt is emptied before the chat types into it (`clearOf`). */
    chatClear?: CodingAgentClear;
    /** Whether the chat types every message to the agent as a paste (`bracketedOf`). */
    chatBracketed?: boolean;
    /** When the chat's Stop presses its key a second time (`stopAgainMsOf`). */
    chatStopAgainMs?: number;
    /** How the agent's permission dialog reads, for the chat to answer it (`permissionPromptOf`). */
    chatPermission?: PermissionPromptSpec;
    /** The session and window whose asked-for input (`requestTerminal`) this terminal runs once live. */
    requests?: { sessionId: string; window: number };
  } = {},
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<StreamStatus>('connecting');
  // Whether the far end has said anything on this attachment. A live link with
  // nothing on it is an agent still starting, and that is not the same picture
  // as a terminal — see `onFirstOutput`.
  const [hasOutput, setHasOutput] = useState(false);
  // Whether this stream's host has written to it: the relay says `live` once
  // it has asked the host to attach, and input sent before the host has
  // opened the terminal is lost. A kept picture does not count.
  const [hostWrote, setHostWrote] = useState(false);
  // Why the stream ended, if it has; cleared by a retry that opens a new one.
  const [ended, setEnded] = useState<StreamEnd | null>(null);
  // When the link went offline, held until it is live again; the ref is what
  // the status listener reads, the state what the pane draws.
  const awayRef = useRef<number | null>(null);
  const [awaySince, setAwaySince] = useState<number | null>(null);
  // The link came back from being away, for the moment the pane says so.
  const [reconnected, setReconnected] = useState(false);
  // A watcher's scrollback page, open over the grid or failed (`bindWatcherHistory`).
  const [history, setHistory] = useState<WatcherHistoryState>(null);
  // Bumped to open a new stream after an end.
  const [generation, setGeneration] = useState(0);
  const streamRef = useRef<SessionStream | null>(null);
  // Read as they are when called, so a new callback identity never rebuilds
  // the terminal. The flag too: flags arrive after the first mount, and one is
  // no reason to rebuild a live terminal.
  const latest = useLatest({
    onEnd: options.onEnd,
    onFiles: options.onFiles,
    typeahead: useFeatureFlag('terminal_typeahead'),
  });
  const agentWindow = options.agentWindow ?? false;
  const readOnly = options.readOnly ?? false;
  const snapshotKey = options.snapshotKey;
  const chat = options.chat;
  const chatClear = options.chatClear;
  const chatBracketed = options.chatBracketed ?? false;
  const chatStopAgainMs = options.chatStopAgainMs;
  const chatPermission = options.chatPermission;
  const chatAgent = options.chatAgent;
  const requestSession = options.requests?.sessionId;
  const requestWindow = options.requests?.window;

  // Input asked of this terminal from outside it (`requestTerminal`), run
  // once its host has written to it, and again whenever one is asked after.
  const hearing =
    requestSession !== undefined && requestWindow !== undefined && status === 'live' && hostWrote;
  useSubscription(hearing ? identityKey(requestSession, requestWindow) : null, () => {
    if (requestSession === undefined || requestWindow === undefined) return;
    const run = () => {
      const input = takeTerminalInput(requestSession, requestWindow);
      if (input) streamRef.current?.send(input);
    };
    run();
    return onTerminalRequest((asked) => {
      if (asked === requestSession) run();
    });
  });

  // Everything the terminal is built from: a change to any of it is a new one.
  const builtFrom = identityKey(
    createStream,
    agentWindow,
    readOnly,
    snapshotKey,
    generation,
    chat,
    chatClear,
    chatBracketed,
    chatStopAgainMs,
    chatPermission,
    chatAgent,
  );
  useSubscription(builtFrom, () => {
    const container = containerRef.current;
    if (!container) return;

    const stream = createStream();
    streamRef.current = stream;
    // A new stream has not ended: one opened because the inputs changed (a
    // shared session narrowed to watching) must not keep the last one's end.
    setEnded(null);
    const snapshot = snapshotKey ? readTerminalSnapshot(snapshotKey) : undefined;
    // A kept picture is something on screen: the waiting state has nothing
    // to say over it. The pane may be a new session's, so this is set either way.
    setHasOutput(snapshot !== undefined);
    setHostWrote(false);
    const unmount = mountSessionTerminal(container, stream, {
      agentWindow,
      readOnly,
      snapshot,
      keepSnapshot: snapshotKey
        ? (picture) => keepTerminalSnapshot(snapshotKey, picture)
        : undefined,
      onFiles: (files) => latest.current.onFiles?.(files),
      typeahead: () => latest.current.typeahead,
      // A reconnect replays the scrollback, so a session that has already run
      // answers this on its first frame and the waiting state never shows.
      onFirstOutput: () => {
        setHasOutput(true);
        setHostWrote(true);
      },
      onHistory: setHistory,
      // The chat over the grid says what the agent's spinner says.
      activity:
        chat && chatAgent
          ? { agent: chatAgent, onActivity: (activity) => chat.setActivity(activity) }
          : undefined,
      // and what it suggests sending next, which the composer offers.
      onSuggestion: chat ? (suggestion) => chat.setSuggestion(suggestion) : undefined,
      // and the feedback it drafted, whose keys the chat offers.
      onFeedback: chat ? (feedback) => chat.setFeedback(feedback) : undefined,
      // and the permission dialog it waits on, which the chat answers.
      permission:
        chat && chatPermission
          ? { spec: chatPermission, onPermission: (prompt) => chat.setPermission(prompt) }
          : undefined,
    });
    const offStatus = stream.onStatus((next) => {
      setStatus(next);
      if (next === 'offline' && awayRef.current === null) {
        awayRef.current = Date.now();
        setAwaySince(awayRef.current);
      } else if (next === 'live' && awayRef.current !== null) {
        awayRef.current = null;
        setAwaySince(null);
        setReconnected(true);
      } else if (next === 'closed') {
        awayRef.current = null;
        setAwaySince(null);
      }
    });
    const offChat = chat ? stream.onChat?.((batch) => chat.apply(batch)) : undefined;
    const releaseChat = chat?.connect(
      (data) => stream.send(data),
      stream.askOlderChat ? (before) => stream.askOlderChat?.(before) : undefined,
      { clear: chatClear, bracketed: chatBracketed, stopAgainMs: chatStopAgainMs },
    );
    const offEnd = stream.onEnd((reason) => {
      setEnded(reason);
      latest.current.onEnd?.(reason);
    });
    const wake = () => {
      if (document.visibilityState === 'visible') stream.reconnectNow();
    };
    window.addEventListener('online', wake);
    document.addEventListener('visibilitychange', wake);

    return () => {
      setHistory(null);
      window.removeEventListener('online', wake);
      document.removeEventListener('visibilitychange', wake);
      offStatus();
      offChat?.();
      releaseChat?.();
      offEnd();
      unmount();
      stream.dispose();
      if (streamRef.current === stream) streamRef.current = null;
    };
  });

  const hostId = options.hostId;
  // No host, no list to watch: a shared pane's holder may not be signed in,
  // and the hosts are not theirs to read.
  const presence = useHostPresence({
    enabled: hostId !== undefined,
    watching: hostId !== undefined && status === 'offline',
    select: (hosts) => hosts.find((host) => host.id === hostId),
  });
  const hostOnline = presence.data?.online ?? false;
  const answeredAt = presence.dataUpdatedAt;
  const hostBack =
    status === 'offline' && hostOnline && awaySince !== null && answeredAt > awaySince;
  useOncePer(hostBack ? true : null, () => streamRef.current?.reconnectNow());

  useTimeout(reconnected ? true : null, RECONNECTED_FOR_MS, () => setReconnected(false));

  // A dial says so only once it is slow; the one a pane opens with lands first.
  // The clock lives here because something has to re-render when the grace
  // runs out; what the grace means is `hostLinkPhaseOf`'s.
  const [slowDial, setSlowDial] = useState(false);
  useSubscription(status === 'connecting' ? true : null, () => {
    const timer = setTimeout(() => setSlowDial(true), DIAL_GRACE_MS);
    return () => {
      clearTimeout(timer);
      setSlowDial(false);
    };
  });

  const retryNow = () => {
    if (ended) {
      setEnded(null);
      setHasOutput(false);
      setGeneration((current) => current + 1);
      return;
    }
    streamRef.current?.reconnectNow();
  };

  return {
    containerRef,
    /** A watcher's scrollback page, open or failed; null on the live grid. */
    history,
    status,
    hasOutput,
    ended,
    retryNow,
    hostName: presence.data?.name,
    awaySince,
    reconnected,
    slowDial,
  };
}
