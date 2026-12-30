import type { SessionEntity } from '@oppenheimer/frontend-consumer';
import {
  RESTART_WATCH_MS,
  useHostPresence,
  useRestartSession,
} from '@oppenheimer/frontend-consumer/react';
import { useOncePer, useTimeout } from '@oppenheimer/frontend-core/react';
import { useRef, useState } from 'react';
import {
  asksOnOpen,
  type RestartFacts,
  type RestartStatus,
  restartRequest,
  restartStatus,
} from '../lib/restart-status';

type RestartOnOpenSession = Pick<
  SessionEntity,
  | 'id'
  | 'hostId'
  | 'isLive'
  | 'isResolved'
  | 'isProvisioning'
  | 'lifecycle'
  | 'cloud'
  | 'isCloud'
  | 'stoppedAt'
>;

/** A stopped session's way back, for the pane that draws it. */
export type SessionComeback = {
  status: RestartStatus;
  /** This pane has asked for it back, also once it is: what it waits for next is part of that. */
  asked: boolean;
  /** Restart now: the button, and what opening the session does on its own. */
  restart: () => void;
};

/**
 * A stopped session comes back when it is opened. The pane that draws a
 * stopped session calls this with `auto` when it is what the reader
 * navigated to, so only opening a session does it: hovering its row,
 * prefetching its route or listing it mounts no pane, and so wakes nothing.
 * Nor does opening one that was stopped before it ever started: that would
 * run the task its stop called off, so it waits for the button.
 * What it asks and what the pane says are `restartStatus`'s; this gathers the
 * facts (the session, its host, the request, the watch) and asks.
 */
export function useRestartOnOpen(
  session: RestartOnOpenSession,
  restartOnOpen: boolean,
): SessionComeback {
  // Held for as long as the pane is open: its host's late word that it started
  // makes the session `open`, and still nobody has asked for the task to run.
  const [startedWhenOpened] = useState(session.lifecycle !== 'starting');
  const auto = restartOnOpen && startedWhenOpened;
  const { mutate, isPending, isSuccess, error } = useRestartSession();
  const { id } = session;
  const qualifies =
    !session.isLive &&
    !session.isResolved &&
    !session.isProvisioning &&
    session.lifecycle !== 'failed' &&
    !session.cloud &&
    !session.isCloud &&
    session.hostId !== null;
  const [qualifiedWhenOpened] = useState(qualifies);
  const { data: online, isError: hostsUnread } = useHostPresence({
    enabled: auto && qualifiedWhenOpened && qualifies,
    watching: false,
    select: (hosts) => hosts.find((host) => host.id === session.hostId)?.online ?? false,
  });
  const [answered, setAnswered] = useState<number | null>(null);
  const [timedOut, setTimedOut] = useState(false);
  const stoppedAt = session.stoppedAt?.getTime() ?? null;
  const request = restartRequest({ isPending, isSuccess, error }, answered);
  const facts: RestartFacts = {
    auto,
    qualifies,
    qualifiedWhenOpened,
    hostOnline: hostsUnread ? false : online,
    stoppedAt,
    request,
    timedOut,
  };
  const status = restartStatus(facts);
  const ask = () => {
    setTimedOut(false);
    setAnswered(stoppedAt);
    mutate(id);
  };

  // The host is the outside system: an open asks it once to bring the
  // terminal back, the moment it is known to be online. Once for the pane, not
  // for each time it falls due.
  const asked = useRef(false);
  const due = asksOnOpen(facts);
  useOncePer(due ? true : null, () => {
    if (asked.current) return;
    asked.current = true;
    ask();
  });

  // A timer on the host's answer: one that never comes is a failure.
  const waiting = request.state === 'sent' && status.kind === 'restarting';
  useTimeout(waiting ? true : null, RESTART_WATCH_MS, () => setTimedOut(true));

  return { status, asked: request.state !== 'none', restart: ask };
}
