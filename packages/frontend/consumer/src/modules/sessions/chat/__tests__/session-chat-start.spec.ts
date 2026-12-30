import { describe, expect, it } from 'vitest';
import { startOf } from '../session-chat-start';

const started = (...entries: unknown[]) => startOf(entries.map((entry) => ({ entry })));

describe('startOf', () => {
  it('reads the first line that names the version or the folder, past the ones that do not', () => {
    expect(
      started(
        { type: 'file-history-snapshot' },
        null,
        { type: 'user', version: '2.1.358', cwd: '/w/app' },
        { type: 'user', version: '2.1.400', cwd: '/w/other' },
      ),
    ).toEqual({ version: '2.1.358', folder: '/w/app' });
    expect(started({ type: 'user', cwd: '/w/app' })).toEqual({ version: null, folder: '/w/app' });
  });

  it('says nothing for a log that names neither', () => {
    expect(started()).toBeNull();
    expect(started({ type: 'user' }, { type: 'assistant', version: 3, cwd: '' })).toBeNull();
  });

  it('shows the home directory as ~, and only a whole one', () => {
    const folder = (cwd: string) => started({ cwd })?.folder;
    expect(folder('/Users/sam/code/atlas')).toBe('~/code/atlas');
    expect(folder('/home/sam')).toBe('~');
    expect(folder('/root/atlas')).toBe('~/atlas');
    expect(folder('/rooted/atlas')).toBe('/rooted/atlas');
    expect(folder('/srv/home/sam')).toBe('/srv/home/sam');
  });
});
