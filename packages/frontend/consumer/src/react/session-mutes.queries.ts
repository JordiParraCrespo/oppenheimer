import { accountStorage, deviceStorage } from '@oppenheimer/frontend-core';

('use client');

import { withCacheOnSuccess } from '@oppenheimer/frontend-core/react';
import {
  type QueryClient,
  type UseMutationOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { useEffect } from 'react';
import type { SessionEntity } from '../modules/sessions/session.entity';
import { settleEach } from '../modules/sessions/settle-each';
import { useConsumerApp } from './context';
import { sessionsKeys } from './sessions.keys';
import type { SessionsWriteResult } from './sessions.queries';

export interface SetSessionsMutedVariables {
  ids: readonly string[];
  muted: boolean;
}

/** The row as the reader sees it once muted or unmuted: a muted one is never unattended. */
function withMute(row: SessionEntity, muted: boolean): SessionEntity {
  if (row.muted === muted) return row;
  return row.with({ muted, unattended: muted ? null : row.unattended });
}

/** What a mute changes on a row, as it was before the click. */
type MuteSnapshot = Pick<SessionEntity, 'muted' | 'unattended'>;

/** Each mutation's rows before its click, so a refused write puts them back at once. */
const beforeMute = new WeakMap<SetSessionsMutedVariables, Map<string, MuteSnapshot>>();

/**
 * The last mute or unmute the reader chose for each session, by the mutation
 * that carries it: an earlier one's answer, arriving later, leaves the rows
 * to the choice made since.
 */
const latestMute = new Map<string, SetSessionsMutedVariables>();

/** Each session's last reserved mute write, settled when it is done; the next waits for it. */
const muteWrites = new Map<string, Promise<void>>();

/** A session's place in line for its mute writes: run one write in it, then release it. */
interface MuteTurn {
  run<T>(write: () => Promise<T>): Promise<T>;
  release(): void;
}

/**
 * Take a session's next place in line, at once, across every hook on the page:
 * a mute then an unmute reach the API in the order the reader chose them, so
 * the last choice is the one it keeps. Taken when the reader chooses, not when
 * a throttled bulk write reaches the row, or the fifth row of a bulk mute
 * would let a later unmute go first.
 */
function reserveTurn(sessionId: string): MuteTurn {
  const before = muteWrites.get(sessionId) ?? Promise.resolve();
  let release: () => void = () => {};
  const done = new Promise<void>((resolve) => {
    release = resolve;
  });
  muteWrites.set(sessionId, done);
  void done.then(() => {
    if (muteWrites.get(sessionId) === done) muteWrites.delete(sessionId);
  });
  return {
    async run(write) {
      await before;
      try {
        return await write();
      } finally {
        release();
      }
    },
    release,
  };
}

/** Each mutation's reserved turns, one per session, taken at the click. */
const reservedTurns = new WeakMap<SetSessionsMutedVariables, Map<string, MuteTurn>>();

/** Release whatever turns a mutation reserved and did not use, so nothing waits behind them. */
function releaseTurns(variables: SetSessionsMutedVariables): void {
  for (const turn of reservedTurns.get(variables)?.values() ?? []) turn.release();
  reservedTurns.delete(variables);
}

/**
 * What the API took for a session is what the reader's choice for it falls
 * back to if refused: the snapshot of whichever mute holds the row now, which
 * a later choice inherits. Recorded as the write lands, before its turn is
 * released, so a choice that runs and fails right after it never rolls back
 * past it. The mute that landed restores only the rows it failed, so moving
 * its own snapshot changes nothing for it.
 */
function confirmed(session: SessionEntity): SessionEntity {
  const holder = latestMute.get(session.id);
  if (holder) {
    beforeMute
      .get(holder)
      ?.set(session.id, { muted: session.muted, unattended: session.unattended });
  }
  return session;
}

/** The ids this mutation is still the reader's last choice for. */
function stillLatest(variables: SetSessionsMutedVariables, ids: readonly string[]): string[] {
  return ids.filter((id) => latestMute.get(id) === variables);
}

/** The `ids` among `current`. */
function among(current: readonly string[], ids: readonly string[]): string[] {
  return ids.filter((id) => current.includes(id));
}

/** Forget the choices this mutation made once it has settled, unless a later one replaced them. */
function settle(variables: SetSessionsMutedVariables): void {
  for (const id of stillLatest(variables, variables.ids)) latestMute.delete(id);
}

/**
 * Mute sessions for the reader, or unmute them (a row's menu, the selection
 * bar). The mute is the API's, per person, so every browser, device and client
 * follows it. Every list and detail takes it at the click; a write that fails
 * puts its rows back as they were, then reads them again. The mutation
 * resolves either way; the result names what landed and what did not.
 */
export function useSetSessionsMuted(
  options?: UseMutationOptions<SessionsWriteResult, Error, SetSessionsMutedVariables>,
) {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  const rewrite = (ids: readonly string[], change: (row: SessionEntity) => SessionEntity) => {
    const picked = new Set(ids);
    for (const id of picked) {
      queryClient.setQueryData<SessionEntity>(sessionsKeys.detail(id), (row) =>
        row ? change(row) : row,
      );
    }
    queryClient.setQueriesData<SessionEntity[]>({ queryKey: sessionsKeys.lists() }, (rows) =>
      rows?.map((row) => (picked.has(row.id) ? change(row) : row)),
    );
  };
  const snapshot = (ids: readonly string[]) => {
    const picked = new Set(ids);
    const rows = new Map<string, MuteSnapshot>();
    const keep = (row: SessionEntity | undefined) => {
      if (row && picked.has(row.id) && !rows.has(row.id)) {
        rows.set(row.id, { muted: row.muted, unattended: row.unattended });
      }
    };
    for (const id of picked) keep(queryClient.getQueryData<SessionEntity>(sessionsKeys.detail(id)));
    for (const [, list] of queryClient.getQueriesData<SessionEntity[]>({
      queryKey: sessionsKeys.lists(),
    })) {
      for (const row of list ?? []) keep(row);
    }
    return rows;
  };
  // A refused write shows what the API still holds at once, whether or not
  // the re-read after it gets through.
  const restore = (variables: SetSessionsMutedVariables, ids: readonly string[]) => {
    const rows = beforeMute.get(variables);
    if (!rows) return;
    rewrite(ids, (row) => {
      const was = rows.get(row.id);
      return was ? row.with(was) : row;
    });
  };

  return useMutation({
    mutationFn: async (variables: SetSessionsMutedVariables) => {
      const { ids, muted } = variables;
      const turns = reservedTurns.get(variables);
      const changed: SessionEntity[] = [];
      const { failed, reason } = await settleEach(ids, async (id) => {
        const write = async () => confirmed(await app.sessions.setMuted(id, muted));
        const turn = turns?.get(id);
        changed.push(await (turn ? turn.run(write) : write()));
      });
      return { changed, failed, reason };
    },
    ...withCacheOnSuccess(options, (result, variables) => {
      // Only rows this is still the last choice for: a later mute or unmute
      // has drawn the others already, and answers for them itself.
      const current = stillLatest(variables, variables.ids);
      settle(variables);
      restore(variables, among(current, result.failed));
      // What the API answered goes on every row it is still the choice for,
      // lists included, so a re-read that fails leaves the answer, not the guess.
      const landed = new Map(
        result.changed.filter((session) => current.includes(session.id)).map((s) => [s.id, s]),
      );
      rewrite([...landed.keys()], (row) => {
        const session = landed.get(row.id);
        return session ? row.with({ muted: session.muted, unattended: session.unattended }) : row;
      });
      for (const session of landed.values()) {
        queryClient.setQueryData(sessionsKeys.detail(session.id), session);
      }
      // A refused write puts back what the API holds; the rest are re-read
      // for what muting changed beside the flag (the session's `unattended`).
      return current.length > 0 ? rereadMuted(queryClient, current) : undefined;
    }),
    onMutate: async (variables, context) => {
      // Before anything waits: the place in line is the order of the clicks.
      reservedTurns.set(variables, new Map(variables.ids.map((id) => [id, reserveTurn(id)])));
      // A read already in flight answers from before the mute, and would put
      // it back.
      await queryClient.cancelQueries({
        queryKey: sessionsKeys.lists(),
        predicate: (query) => query.state.data !== undefined,
      });
      // A row another mute still holds shows that mute's guess, not what the
      // API has confirmed: keep the snapshot that mute took instead.
      const rows = snapshot(variables.ids);
      for (const id of variables.ids) {
        const was = latestMute.get(id);
        const confirmed = was && beforeMute.get(was)?.get(id);
        if (confirmed) rows.set(id, confirmed);
      }
      beforeMute.set(variables, rows);
      for (const id of variables.ids) latestMute.set(id, variables);
      rewrite(variables.ids, (row) => withMute(row, variables.muted));
      return options?.onMutate?.(variables, context);
    },
    onSettled: (data, error, variables, context, mutation) => {
      releaseTurns(variables);
      return options?.onSettled?.(data, error, variables, context, mutation);
    },
    onError: (error, variables, context, mutation) => {
      const current = stillLatest(variables, variables.ids);
      settle(variables);
      restore(variables, current);
      if (current.length > 0) void rereadMuted(queryClient, current);
      return options?.onError?.(error, variables, context, mutation);
    },
  });
}

/**
 * Re-read what a mute changes: the lists and the muted sessions' rows. Never
 * everything under `sessionsKeys.all`, whose previews mint a new ticket on a
 * refetch and so reload the Browser tab the person is using.
 */
function rereadMuted(queryClient: QueryClient, ids: readonly string[]): Promise<unknown> {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: sessionsKeys.lists() }),
    ...ids.map((id) => queryClient.invalidateQueries({ queryKey: sessionsKeys.detail(id) })),
  ]);
}

/** Where this browser kept the reader's mutes before the API held them. */
const DEVICE_MUTES_KEY = 'oppenheimer.sessions.muted';
/**
 * The accounts whose mutes this page already started handing over: once per
 * account per page, so account B's adoption (its 404s) never drops A's.
 */
const deviceMutesAdopted = new Set<string>();

/**
 * Hands the mutes this browser kept in localStorage, before the API held
 * them, to the API once, so no existing mute is lost; then the key is gone
 * and only the API's value is read. An id whose session no longer exists (404)
 * is dropped with the rest; one the API could not take for another reason
 * (offline, a 5xx) stays for the next load. Idempotent on the API, so two
 * tabs doing it at once mute nothing twice. Waits for the workspace the
 * sessions belong to, as the event feed does.
 */
export function useAdoptDeviceMutes(organizationId: string | undefined): void {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  // Synchronises localStorage, a store outside React, with the API.
  useEffect(() => {
    // The key as stored, fixed now: the write lands after the API answers,
    // by when the tab may be on another account.
    const at = accountStorage.keyOf(DEVICE_MUTES_KEY);
    if (organizationId === undefined || at === null || deviceMutesAdopted.has(at)) return;
    deviceMutesAdopted.add(at);
    const ids = readDeviceMutes(at);
    if (ids === null) return;
    if (ids.length === 0) {
      writeDeviceMutes(at, []);
      return;
    }
    const kept: string[] = [];
    const turns = new Map(ids.map((id) => [id, reserveTurn(id)]));
    // A request sent after the tab moved to another account would be asked as
    // that one, which cannot see these sessions and answers 404, read as a
    // deleted session: what is not sent by then stays for the next load.
    const switched = () => accountStorage.keyOf(DEVICE_MUTES_KEY) !== at;
    void settleEach(ids, async (id) => {
      try {
        await turns.get(id)?.run(async () => {
          if (switched()) {
            kept.push(id);
            return;
          }
          confirmed(await app.sessions.setMuted(id, true));
        });
      } catch (error) {
        if ((error as { status?: number }).status !== 404) kept.push(id);
      }
    }).then(() => {
      writeDeviceMutes(at, kept);
      if (!switched()) return rereadMuted(queryClient, ids);
    });
  }, [app, queryClient, organizationId]);
}

function readDeviceMutes(at: string): string[] | null {
  try {
    const raw = deviceStorage.getItem(at);
    if (raw === null || raw === undefined) return null;
    const stored: unknown = JSON.parse(raw);
    return Array.isArray(stored)
      ? [...new Set(stored.filter((id): id is string => typeof id === 'string'))]
      : [];
  } catch {
    return [];
  }
}

function writeDeviceMutes(at: string, ids: readonly string[]): void {
  try {
    if (ids.length === 0) deviceStorage.removeItem(at);
    else deviceStorage.setItem(at, JSON.stringify(ids));
  } catch {
    // Storage refused it: the next load hands the same ids over again, harmlessly.
  }
}
