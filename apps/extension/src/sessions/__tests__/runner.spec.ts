import { describe, expect, it } from 'vitest';
import {
  type RunnerSessionRow,
  runnerSessionPage,
  runnerSessionsUrl,
  waitingCount,
} from '../runner';

/**
 * The sessions on the person's own hosts, read from their Oppenheimer API,
 * counted on the badge while they wait on the person. Before, the extension
 * counted only Claude Code cloud sessions, so a Codex approval on the
 * person's laptop waited unseen unless the console was open.
 */
const row = (id: string, patch: Partial<RunnerSessionRow> = {}): RunnerSessionRow => ({
  id,
  state: 'working',
  cloudSessionId: null,
  ...patch,
});
const waiting = (id: string) => row(id, { state: 'waiting-on-you' });
const connection = { apiUrl: 'https://api.example.com', token: 't' };

describe('what the badge counts of the runner sessions', () => {
  it('a session waiting on the person, not a working one nor a cloud run tracked from claude.ai', () => {
    expect(
      waitingCount([waiting('a'), row('b'), { ...waiting('c'), cloudSessionId: 'session_01x' }]),
    ).toBe(1);
  });
});

describe('the API', () => {
  it('reads the open sessions, a hundred a page, from the origin connected', () => {
    expect(runnerSessionsUrl({ ...connection, apiUrl: 'https://api.example.com/x' }, 'c1')).toBe(
      'https://api.example.com/api/v1/sessions?resolved=false&limit=100&cursor=c1',
    );
  });

  it('takes a page of rows and its cursor, and refuses what is not a list', () => {
    expect(runnerSessionPage({ data: [row('a'), { nope: 1 }], meta: { nextCursor: 'n' } })).toEqual(
      {
        rows: [row('a')],
        nextCursor: 'n',
      },
    );
    expect(runnerSessionPage({ data: [], meta: { nextCursor: null } })?.nextCursor).toBeNull();
    expect(runnerSessionPage({ type: 'about:blank', status: 401 })).toBeNull();
  });
});
