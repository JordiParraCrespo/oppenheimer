import { SessionChat } from '@oppenheimer/frontend-consumer';
import { describe, expect, it } from 'vitest';
import { echoTranslator } from '@/__tests__/support/echo-translator';
import { doneWords, isOneSort, liveWords, summaryOf } from '../lib/chat-call-words';

/**
 * How a session's chat words an agent's calls. What breaks this: a search of
 * the web read as a page fetched, a connected app's tool under the name its
 * server gave it (`linear · get_issue`), or a group that says how many tools it
 * used and not what it did.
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
  [key, values?.query, values?.name, values?.count].filter((part) => part !== undefined).join(' '),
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

  const chrome = (tool: string): [string, Record<string, unknown>] => [
    `mcp__claude-in-chrome__${tool}`,
    {},
  ];

  it('counts each sort of work a group did, in the order the agent came to it', () => {
    expect(summaryOf(callsOf(bash, bash, bash), t)).toBe('common.chat.tools.group.command 3');
    expect(summaryOf(callsOf(bash, read, bash), t)).toBe(
      'common.chat.tools.group.command 2, sessions.chat.summary.read 1',
    );
    // A page and a search are both the web's, and not one sort of work.
    expect(summaryOf(callsOf(['WebSearch', {}], ['WebFetch', {}]), t)).toBe(
      'common.chat.tools.group.search 1, common.chat.tools.group.page 1',
    );
  });

  it('names the connected app once however many of its tools were called, and a tool of no app', () => {
    expect(summaryOf(callsOf(chrome('navigate'), chrome('find'), ['Skill', {}]), t)).toBe(
      'sessions.chat.summary.called Claude in Chrome 2, sessions.chat.summary.used Skill 1',
    );
  });

  // A line that named every sort would run past a phone's width and be cut.
  it('names three sorts and counts the calls of the rest', () => {
    const calls = callsOf(bash, read, chrome('find'), ['Skill', {}], ['Skill', {}], ['Other', {}]);
    expect(summaryOf(calls, t)).toMatch(/Claude in Chrome 1, sessions\.chat\.summary\.more 3$/);
  });

  // Breaks if a kind is counted tool by tool, or a mix wears one of its kinds' glyphs.
  it('counts two tools of one kind as one sort of work', () => {
    const edits = callsOf(['Edit', { file_path: 'a' }], ['MultiEdit', { file_path: 'b' }]);
    expect(summaryOf(edits, t)).toBe('sessions.chat.summary.edit 2');
    expect(isOneSort(edits)).toBe(true);
    expect(isOneSort(callsOf(bash, read))).toBe(false);
  });

  // Breaks if the line counts calls where it says files: the turn's own card lists one.
  it('counts a file worked on twice once, and every command', () => {
    const edit: Parameters<typeof callsOf>[0] = ['Edit', { file_path: 'a.ts' }];
    expect(summaryOf(callsOf(edit, edit, bash, bash), t)).toBe(
      'sessions.chat.summary.edit 1, common.chat.tools.group.command 2',
    );
    const write: typeof edit = ['Write', { file_path: 'b.ts' }];
    expect(summaryOf(callsOf(write, write), t)).toBe('sessions.chat.summary.write 1');
    // Two that name no file are not known to be one.
    expect(summaryOf(callsOf(['Edit', {}], ['Edit', {}]), t)).toBe('sessions.chat.summary.edit 2');
  });

  // Breaks if two apps, or two tools of no app, are counted as one.
  it('counts each connected app and each tool of no app on its own', () => {
    const apps = callsOf(['mcp__github__get_issue', {}], ['mcp__linear__get_issue', {}]);
    expect(summaryOf(apps, t)).toBe(
      'sessions.chat.summary.called GitHub 1, sessions.chat.summary.called Linear 1',
    );
    const tools = callsOf(['Skill', {}], ['Other', {}]);
    expect(summaryOf(tools, t)).toBe(
      'sessions.chat.summary.used Skill 1, sessions.chat.summary.used Other 1',
    );
    expect(isOneSort(tools)).toBe(false);
  });

  it('starts only the first sort with a capital', () => {
    const words = echoTranslator((key) => (key.includes('read') ? 'Read 1 file' : 'Ran 1 command'));
    expect(summaryOf(callsOf(bash, read), words)).toBe('Ran 1 command, read 1 file');
  });
});
