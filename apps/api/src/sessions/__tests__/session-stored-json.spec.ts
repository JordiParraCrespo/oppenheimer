import { describe, expect, it } from 'vitest';
import {
  readDecision,
  readNotice,
  readSharedFiles,
  readWatchedPulls,
} from '../domain/session-state.policy';

const decision = {
  kind: 'permission',
  id: 'd1',
  title: 'Do you want to proceed?',
  detail: null,
  options: [{ label: 'Yes' }, { label: 'No' }],
};
const notice = { id: 'n1', text: 'Done', at: '2026-12-29T10:00:00.000Z' };
const shared = {
  id: 'f1',
  name: 'report.pdf',
  mediaType: 'application/pdf',
  size: 12,
  hasPreview: false,
  at: '2026-12-29T10:00:00.000Z',
};
const pull = { githubRepoId: '42', number: 7 };

/**
 * A `jsonb` column is only as typed as whatever wrote it. What breaks these:
 * trusting the column, which draws a shape the console cannot read, or
 * throwing on it, which takes the whole session list down with one row.
 */
describe('a session row read back', () => {
  it.each([
    ['decision', readDecision, decision],
    ['notice', readNotice, notice],
  ] as const)('keeps a %s it can read', (_name, read, stored) => {
    expect(read(stored)).toEqual(stored);
  });

  it.each([
    ['decision', readDecision, { ...decision, options: [] }],
    ['notice', readNotice, { ...notice, text: '' }],
  ] as const)('reads none, and a %s of another shape, as none', (_name, read, other) => {
    expect(read(null)).toBeNull();
    expect(read(undefined)).toBeNull();
    expect(read(other)).toBeNull();
  });

  it('keeps the watched pull requests it can read, and drops the rest one by one', () => {
    expect(readWatchedPulls([pull, { ...pull, number: 0 }, null])).toEqual([pull]);
    expect(readWatchedPulls(null)).toEqual([]);
  });

  it('keeps the shared files it can read, and drops the rest one by one', () => {
    expect(readSharedFiles([shared, { ...shared, at: 'yesterday' }])).toEqual([shared]);
    expect(readSharedFiles({ 0: shared })).toEqual([]);
  });
});
