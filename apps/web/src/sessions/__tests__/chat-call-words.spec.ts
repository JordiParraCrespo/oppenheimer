import { SessionChat } from '@oppenheimer/frontend-consumer';
import { describe, expect, it } from 'vitest';
import { echoTranslator } from '@/__tests__/support/echo-translator';
import { doneWords, liveWords, summaryOf } from '../lib/chat-call-words';

/**
 * How a session's chat words an agent's calls. What breaks this: a search of
 * the web read as a page fetched, a connected app's tool under the name its
 * server gave it (`linear · get_issue`), a group of one kind saying only how
 * many tools it used, or a mix taking the words of one of its kinds.
 */

const callsOf = (...tools: [name: string, input: Record<string, unknown>][]) => {
  const chat = new SessionChat();
  chat.apply({
    reset: true,
    entries: [
      JSON.stringify({
        type: 'assistant',
        uuid: 'a',
        timestamp: '2026-10-21T09:01:13.000Z',
        message: {
          role: 'assistant',
          content: tools.map(([name, input], id) => ({
            type: 'tool_use',
            id: `${id}`,
            name,
            input,
          })),
        },
      }),
    ],
  });
  const [turn] = chat.snapshot().turns;
  return (turn?.steps ?? []).flatMap((step) => (step.kind === 'tool' ? [step.call] : []));
};

const t = echoTranslator((key, values) =>
  [key, values?.query ?? values?.name ?? values?.count]
    .filter((part) => part !== undefined)
    .join(' '),
);

describe('a call in words', () => {
  it('tells a search of the web from a page opened', () => {
    const [search, page] = callsOf(
      ['WebSearch', { query: 'bun' }],
      ['WebFetch', { url: 'https://bun.sh/docs' }],
    );
    expect(search && doneWords(search, t)).toBe('common.chat.tools.done.searchFor bun');
    expect(search && liveWords(search, t)).toBe('common.chat.tools.live.searchFor bun');
    expect(page && doneWords(page, t)).toBe('common.chat.tools.done.page');
    expect(page && liveWords(page, t)).toBe('common.chat.tools.live.page');
  });

  it('says the plan was updated by a call that wrote it, and names one that did not', () => {
    const todos = [{ content: 'Run the tests', status: 'pending' }];
    const [wrote, read, got, made, moved] = callsOf(
      ['TodoWrite', { todos }],
      ['TaskList', {}],
      ['TaskGet', { taskId: '1' }],
      ['TaskCreate', { subject: 'Run the tests' }],
      ['TaskUpdate', { taskId: '1', status: 'completed' }],
    );
    expect(wrote && doneWords(wrote, t)).toBe('common.chat.tools.done.plan');
    expect(wrote && liveWords(wrote, t)).toBe('common.chat.tools.live.plan');
    expect(read && doneWords(read, t)).toBe('TaskList');
    expect(got && doneWords(got, t)).toBe('TaskGet');
    expect(made && doneWords(made, t)).toBe('common.chat.tools.done.plan');
    expect(moved && doneWords(moved, t)).toBe('common.chat.tools.done.plan');
  });

  it('names a connected app’s tool in words, and one of the CLI’s as it names it', () => {
    const [issue, skill] = callsOf(['mcp__linear__get_issue', { id: 'WEB-214' }], ['Skill', {}]);
    expect(issue && doneWords(issue, t)).toBe('Get issue');
    expect(issue && liveWords(issue, t)).toBe('common.chat.tools.live.tool Get issue');
    expect(skill && doneWords(skill, t)).toBe('Skill');
  });
});

describe('summaryOf', () => {
  const bash: [string, Record<string, unknown>] = ['Bash', { command: 'ls' }];
  const read: [string, Record<string, unknown>] = ['Read', { file_path: 'a' }];

  it('says what a group of one kind did, and how many tools a mix used', () => {
    expect(summaryOf(callsOf(bash, bash, bash), t)).toBe('common.chat.tools.group.command 3');
    expect(summaryOf(callsOf(read, read), t)).toBe('sessions.chat.summary.read 2');
    expect(summaryOf(callsOf(bash, read), t)).toBe('common.chat.tools.group.tools 2');
    // A page and a search are both the web's, and not one kind of work.
    expect(summaryOf(callsOf(['WebSearch', {}], ['WebFetch', {}]), t)).toBe(
      'common.chat.tools.group.tools 2',
    );
    expect(summaryOf(callsOf(['Skill', {}], ['Skill', {}]), t)).toBe(
      'common.chat.tools.group.tools 2',
    );
  });
});
