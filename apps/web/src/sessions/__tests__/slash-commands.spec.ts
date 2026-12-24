import type { ChatCommand } from '@oppenheimer/shared/protocol';
import { describe, expect, it } from 'vitest';
import {
  insertCommand,
  sessionSlashQuery,
  sessionSlashRows,
} from '../session-chat/session-chat-send/lib/slash-commands';

const skill = { kind: 'skill', name: 'full-review', description: 'Review it all' } as ChatCommand;

/**
 * The chat's `/` menu opens on a command typed anywhere in the draft, not only
 * at its start (a skill named mid-sentence, "ask it to /full"); a regression
 * that reads only a whole-draft `/name` closes it again, and one that offers
 * Claude Code's built-ins mid-sentence offers commands that would not run.
 */
describe('the chat composer slash menu', () => {
  it('reads a command at the start of the draft or after a space, at the caret', () => {
    expect(sessionSlashQuery('/rev', 4)).toEqual({ query: 'rev', start: 0, leading: true });
    expect(sessionSlashQuery('Buddy version 30 /full', 22)).toEqual({
      query: 'full',
      start: 17,
      leading: false,
    });
    expect(sessionSlashQuery('ask\n/', 5)).toEqual({ query: '', start: 4, leading: false });
    expect(sessionSlashQuery('use /full then fix', 9)?.query).toBe('full');
  });

  it('opens nothing for a slash inside a word, or with the caret past or inside the command', () => {
    expect(sessionSlashQuery('and/or', 6)).toBeNull();
    expect(sessionSlashQuery('use /full then', 14)).toBeNull();
    expect(sessionSlashQuery('/full', null)).toBeNull();
    // Picking there would keep the rest of the word (`/review ew`).
    expect(sessionSlashQuery('/review', 5)).toBeNull();
    expect(sessionSlashQuery('run /full-review now', 9)).toBeNull();
  });

  it("offers Claude Code's built-ins only when the command starts the draft", () => {
    const describe = () => '';
    const leading = sessionSlashRows({ query: '', leading: true }, [skill], describe);
    const inline = sessionSlashRows({ query: '', leading: false }, [skill], describe);
    expect(leading.builtIns.length).toBeGreaterThan(0);
    expect(inline.builtIns).toEqual([]);
    expect(inline.project.map((row) => row.name)).toEqual(['full-review']);
  });

  it('writes the picked command in place of what was typed, keeping the rest', () => {
    expect(insertCommand('Buddy /fu', { start: 6, caret: 9 }, 'full-review')).toEqual({
      text: 'Buddy /full-review ',
      caret: 19,
    });
    expect(insertCommand('run /fu now', { start: 4, caret: 7 }, 'full-review')).toEqual({
      text: 'run /full-review now',
      caret: 17,
    });
  });
});
