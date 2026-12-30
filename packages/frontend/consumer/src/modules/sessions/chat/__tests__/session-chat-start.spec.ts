// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { startOf } from '../session-chat-start';

/** What the runner's own test holds it to for a conversation Claude Code wrote. */
const SAVED_CHAT = new URL(
  '../../../../../../../../../apps/runner/internal/sessions/adapters/agents/claude/testdata/chat.jsonl',
  import.meta.url,
);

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
    ).toEqual({ version: '2.1.358', model: null, folder: '/w/app' });
  });

  it('names the model it first answered on, not a later one or a line the CLI wrote itself', () => {
    const answer = (model: string) => ({ type: 'assistant', message: { model } });
    expect(
      started(answer('<synthetic>'), answer('claude-opus-5-6'), answer('claude-sonnet-5-6')),
    ).toEqual({ version: null, model: 'claude-opus-5-6', folder: null });
  });

  it('reads what the runner sends for a saved conversation', () => {
    // What breaks this: a runner that leaves out what the head is read from,
    // which specs that write the lines by hand cannot see.
    const saved = readFileSync(SAVED_CHAT, 'utf8').trim().split('\n');
    expect(started(...saved.map((line) => JSON.parse(line)))).toEqual({
      version: '2.1.358',
      model: 'claude-opus-5-6',
      folder: '/w/app',
    });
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
