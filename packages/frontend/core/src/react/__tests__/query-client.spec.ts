import { describe, expect, it } from 'vitest';
import { createAuthStore } from '../../modules/auth/auth.state';
import { AppError } from '../../modules/core/errors';
import { createQueryClient, SIGNS_IN, shouldRetryQuery } from '../query-client';
import { authKeys } from '../query-keys';
import { usersKeys } from '../users.queries';

const FAILED = { code: 'X_CLIENT_001', message: 'Failed' };

/** A product list the previous account had on screen. */
const SOMEONE_ELSES = ['organizations', 'list'] as const;

function setup(isAuthenticated: boolean) {
  const store = createAuthStore();
  store.setState({ isAuthenticated });
  const reported: { error: unknown; context?: unknown }[] = [];
  const app = {
    errors: {
      capture: (error: unknown, context?: unknown) => reported.push({ error, context }),
    },
    auth: {
      expireSession: () => {
        if (!store.getState().isAuthenticated) return false;
        store.setState({ isAuthenticated: false });
        return true;
      },
    },
  };
  const client = createQueryClient(app, 0);
  client.setQueryData(SOMEONE_ELSES, ['someone else']);
  client.setQueryData(authKeys.session(), 'user-1');
  return { store, client, reported };
}

const refuse = (status: number) => () => Promise.reject(new AppError(FAILED, { status }));

describe('createQueryClient', () => {
  it('a query answered 401 signs the user out and forgets their cached data', async () => {
    const { store, client } = setup(true);

    await client.fetchQuery({ queryKey: usersKeys.me(), queryFn: refuse(401) }).catch(() => {});

    expect(store.getState().isAuthenticated).toBe(false);
    expect(client.getQueryData(SOMEONE_ELSES)).toBeUndefined();
    expect(client.getQueryData(authKeys.session())).toBe('user-1');
  });

  it('a mutation answered 401 does the same', async () => {
    const { store, client } = setup(true);

    await client
      .getMutationCache()
      .build(client, { mutationFn: refuse(401) })
      .execute(undefined)
      .catch(() => {});

    expect(store.getState().isAuthenticated).toBe(false);
    expect(client.getQueryData(SOMEONE_ELSES)).toBeUndefined();
  });

  it('keeps the signed-in account when a sign-in it is adding is refused: a 401 there is a wrong password', async () => {
    const { store, client, reported } = setup(true);

    await client
      .getMutationCache()
      .build(client, { mutationFn: refuse(401), meta: SIGNS_IN })
      .execute(undefined)
      .catch(() => {});

    expect(store.getState().isAuthenticated).toBe(true);
    expect(client.getQueryData(SOMEONE_ELSES)).toEqual(['someone else']);
    expect(reported).toEqual([]);
  });

  it('reads the status off any failure that carries one, not only an AppError', async () => {
    const { store, client } = setup(true);

    await client
      .fetchQuery({
        queryKey: usersKeys.me(),
        queryFn: () => Promise.reject(Object.assign(new Error('auth'), { status: 401 })),
      })
      .catch(() => {});

    expect(store.getState().isAuthenticated).toBe(false);
  });

  it('leaves a signed-out store and its cache alone: a 401 there is a wrong password', async () => {
    const { client } = setup(false);

    await client.fetchQuery({ queryKey: usersKeys.me(), queryFn: refuse(401) }).catch(() => {});

    expect(client.getQueryData(SOMEONE_ELSES)).toEqual(['someone else']);
  });

  it('leaves the store alone for any other failure', async () => {
    const { store, client } = setup(true);

    await client.fetchQuery({ queryKey: usersKeys.me(), queryFn: refuse(403) }).catch(() => {});

    expect(store.getState().isAuthenticated).toBe(true);
  });
});

describe('shouldRetryQuery', () => {
  it('does not retry a refusal the server explained', () => {
    for (const status of [400, 401, 403, 404, 409]) {
      expect(shouldRetryQuery(0, new AppError(FAILED, { status }))).toBe(false);
    }
    expect(shouldRetryQuery(0, Object.assign(new Error('x'), { status: 404 }))).toBe(false);
  });

  it('retries a server error or a request that got no answer, once', () => {
    expect(shouldRetryQuery(0, new AppError(FAILED, { status: 503 }))).toBe(true);
    expect(shouldRetryQuery(0, new AppError(FAILED))).toBe(true);
    expect(shouldRetryQuery(0, new TypeError('Failed to fetch'))).toBe(true);
    expect(shouldRetryQuery(1, new AppError(FAILED))).toBe(false);
  });

  // Regression: a response that no longer parses, or a hook that throws in a
  // query, showing the reader an error that nobody hears about.
  it('hands every failure but a 401 to error reporting, saying whether a query or a mutation saw it', async () => {
    const { client, reported } = setup(true);
    const drift = new TypeError("Cannot read properties of undefined (reading 'id')");

    await client
      .fetchQuery({ queryKey: usersKeys.me(), queryFn: () => Promise.reject(drift) })
      .catch(() => {});
    await client
      .getMutationCache()
      .build(client, { mutationFn: refuse(500) })
      .execute(undefined)
      .catch(() => {});
    await client.fetchQuery({ queryKey: usersKeys.me(), queryFn: refuse(401) }).catch(() => {});

    expect(reported).toEqual([
      { error: drift, context: { tags: { 'query.kind': 'query' } } },
      {
        error: expect.objectContaining({ status: 500 }),
        context: { tags: { 'query.kind': 'mutation' } },
      },
    ]);
  });
});
