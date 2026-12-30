import { describe, expect, it } from 'vitest';
import { startOf } from '../session-chat-start';

/**
 * The first lines the runner sends for a conversation Claude Code wrote, copied
 * from what its own test holds it to (`agents/claude/testdata/chat.jsonl`).
 */
const FROM_THE_RUNNER = [
  '{"cwd":"/w/app","message":{"content":"Fix the wallet","role":"user"},"timestamp":"2026-12-24T17:12:31.974Z","type":"user","uuid":"6ec2d4af-2c58-4001-9b91-283531e96517","version":"2.1.358"}',
  '{"message":{"content":[{"text":"I will read it first.","type":"text"}],"id":"msg_1798132352047","model":"claude-opus-5-6","role":"assistant","usage":{"cache_read_input_tokens":600,"input_tokens":1200,"output_tokens":40}},"timestamp":"2026-12-24T17:12:32.054Z","type":"assistant","uuid":"13b5991d-2cd1-4c15-8d57-57fdcf70ea56"}',
];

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

  it('reads the lines as the runner sends them', () => {
    // What breaks this: reading a field the runner leaves out of the line it
    // rebuilds from the transcript's.
    expect(started(...FROM_THE_RUNNER.map((line) => JSON.parse(line)))).toEqual({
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
