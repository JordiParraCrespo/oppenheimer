import '@xterm/xterm/css/xterm.css';
import type { SessionStream, StreamEnd } from '@oppenheimer/frontend-consumer';
import { useFeatureFlag, useLatest, useSubscription } from '@oppenheimer/frontend-core/react';
import { useRef, useState } from 'react';
import { identityKey } from '../../lib/identity-key';
import { chatWatchers, connectChat, type TerminalChat } from '../lib/terminal-chat';
import { mountSessionTerminal } from '../lib/terminal-runtime';
import { keepTerminalSnapshot, readTerminalSnapshot } from '../lib/terminal-snapshots';
import type { WatcherHistoryState } from '../lib/watcher-history';
import { useTerminalLink } from './use-terminal-link';
import { type TerminalRequests, useTerminalRequests } from './use-terminal-requests';

/**
 * Mounts a session terminal (`mountSessionTerminal`) in `containerRef` for the
 * component's lifetime. This hook owns the stream and the grid on it; how the
 * link stands and what redials it is `useTerminalLink`, input asked from
 * outside is `useTerminalRequests`, and what passes between the stream and the
 * chat over it is `terminal-chat.ts`.
 *
 * The grid's size is deliberately not state: a refit runs once per animation
 * frame during a resize, and state there re-rendered the pane sixty times a
 * second; the runtime hands the size straight to the PTY.
 *
 * The stream is *created* here so one subscription owns one lifetime: a
 * stream held in state and closed by a second one does not survive
 * StrictMode's remount, and the next terminal renders blank in development.
 * `createStream`, and the `chat` in `options.chat`, must be stable references.
 *
 * `retryNow` dials at once between reconnects and opens a new stream after an
 * end.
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
    /** The host to watch for while the link is away; none for a shared pane. */
    hostId?: string;
    /** A watcher's pane: no input (`SessionTerminalOptions.readOnly`). */
    readOnly?: boolean;
    /** Which session window's picture to keep and restore; none without it. */
    snapshotKey?: string;
    /** The chat view this stream feeds and types for (0.7). */
    chat?: TerminalChat;
    /** The session and window whose asked-for input (`requestTerminal`) this terminal runs once live. */
    requests?: TerminalRequests;
    /** The session is still starting, or coming back from a stop: nothing is attached until it is up. */
    held?: boolean;
  } = {},
) {
  const { agentWindow = false, readOnly = false, held = false, snapshotKey, chat } = options;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const streamRef = useRef<SessionStream | null>(null);
  const redial = () => streamRef.current?.reconnectNow();
  const { follow, ...link } = useTerminalLink(options.hostId, redial, { held });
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
  // A watcher's scrollback page, open over the grid or failed (`bindWatcherHistory`).
  const [history, setHistory] = useState<WatcherHistoryState>(null);
  // Bumped to open a new stream after an end.
  const [generation, setGeneration] = useState(0);
  // Read as they are when called, so a new callback identity never rebuilds
  // the terminal. The flag too: flags arrive after the first mount, and one is
  // no reason to rebuild a live terminal.
  const latest = useLatest({
    follow,
    onEnd: options.onEnd,
    onFiles: options.onFiles,
    typeahead: useFeatureFlag('terminal_typeahead'),
  });

  useTerminalRequests(options.requests, link.status === 'live' && hostWrote, (input) =>
    streamRef.current?.send(input),
  );

  // Everything the terminal is built from: a change to any of it is a new one.
  const builtFrom = identityKey(
    createStream,
    agentWindow,
    readOnly,
    snapshotKey,
    generation,
    chat?.chat,
    chat?.clear,
    chat?.bracketed,
    chat?.stop,
    chat?.stopAgainMs,
    chat?.stopQuitsMs,
    chat?.permission,
    chat?.agent,
  );
  useSubscription(held ? null : builtFrom, () => {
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
    chat?.chat.setStarting(true);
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
      ...(chat ? chatWatchers(chat) : {}),
    });
    const offStatus = stream.onStatus((next) => latest.current.follow(next));
    const releaseChat = chat ? connectChat(chat, stream) : undefined;
    const offEnd = stream.onEnd((reason) => {
      setEnded(reason);
      latest.current.onEnd?.(reason);
    });

    return () => {
      setHistory(null);
      offStatus();
      releaseChat?.();
      chat?.chat.setStarting(false);
      offEnd();
      unmount();
      stream.dispose();
      if (streamRef.current === stream) streamRef.current = null;
    };
  });

  const retryNow = () => {
    if (!ended) return redial();
    setEnded(null);
    setHasOutput(false);
    setGeneration((current) => current + 1);
  };

  return {
    ...link,
    containerRef,
    /** A watcher's scrollback page, open or failed; null on the live grid. */
    history,
    hasOutput,
    hostWrote,
    ended,
    retryNow,
  };
}
