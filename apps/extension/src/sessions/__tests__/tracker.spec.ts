import { describe, expect, it } from 'vitest';
import type { CloudSessionRecord } from '../session';
import { ingest, needsYouCount } from '../tracker';

const running = (id: string): CloudSessionRecord => ({ id, worker_status: 'running' });
const blocked = (id: string): CloudSessionRecord => ({ id, worker_status: 'requires_action' });
const done = (id: string): CloudSessionRecord => ({
  id,
  worker_status: 'idle',
  status_bucket: 'completed',
});

describe('ingest', () => {
  it('drops a session missing from a whole list, and keeps it after a single update', () => {
    const before = ingest({}, [running('a'), running('b')], true);
    expect(Object.keys(ingest(before, [running('a')], true))).toEqual(['a']);
    expect(Object.keys(ingest(before, [running('a')], false)).sort()).toEqual(['a', 'b']);
  });

  it('drops a session that comes back archived', () => {
    const before = ingest({}, [running('a')], true);
    expect(ingest(before, [{ id: 'a', status: 'archived' }], false)).toEqual({});
  });
});

describe('needsYouCount', () => {
  it('counts what needs input and what failed, nothing else', () => {
    const sessions = ingest(
      {},
      [
        blocked('a'),
        { id: 'b', worker_status: 'idle', status_bucket: 'failed' },
        running('c'),
        done('d'),
      ],
      true,
    );
    expect(needsYouCount(sessions)).toBe(2);
  });
});
