import { bracketedOf, stopAgainMsOf, stopOf, stopQuitsMsOf } from '@oppenheimer/shared/agents';
import { permissionPromptOf, questionPickerOf } from '@oppenheimer/shared/sessions';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ChatPicker, readAgentPicker } from '../agent-screens';
import { speedOf } from '../chat-timing';
import type { ChatFeedbackAction, ChatFeedbackDraft } from '../feedback-draft';
import { type ChatPermissionPrompt, readPermissionPrompt } from '../permission-prompt';
import { SessionChat } from '../session-chat';
import { classify } from '../session-chat-entries';
import { endLeftTurns } from '../session-chat-rest';
import { latestTodos } from '../session-chat-tasks';
import { toTurns } from '../session-chat-turns';
import type { ChatStep } from '../session-chat-types';
import * as zcodeScreens from './zcode-screens';

/**
 * The chat view's reading of a Claude Code transcript: prompts open turns,
 * tool calls are classified and paired with their results, the CLI's own
 * lines stay out, and a reset starts over. The entries are the runner's
 * compacted lines (`agents/claude/entries.go`), in Claude Code's own names.
 */

const user = (uuid: string, content: unknown, extra: Record<string, unknown> = {}) => ({
  type: 'user',
  uuid,
  timestamp: '2026-10-21T09:00:00.000Z',
  message: { role: 'user', content },
  ...extra,
});

const assistant = (uuid: string, content: unknown[], at = '2026-10-21T09:00:30.000Z') => ({
  type: 'assistant',
  uuid,
  timestamp: at,
  message: { role: 'assistant', model: 'claude-opus-5-5', content },
});

const kinds = (steps: ChatStep[]) =>
  steps.map((step) => (step.kind === 'tool' ? `${step.kind}:${step.call.kind}` : step.kind));

describe('toTurns', () => {
  it('opens a turn at each prompt and settles it on a reply', () => {
    const turns = toTurns([
      user('u1', 'Fix the flaky test'),
      assistant('a1', [{ type: 'thinking', thinking: 'Look at the spec first.' }]),
      assistant('a2', [
        {
          type: 'tool_use',
          id: 't1',
          name: 'Bash',
          input: { command: 'pnpm test', description: 'Run tests' },
        },
      ]),
      user('r1', [{ type: 'tool_result', tool_use_id: 't1', content: '1 failed', is_error: true }]),
      assistant(
        'a3',
        [{ type: 'text', text: 'It was a race. **Fixed.**' }],
        '2026-10-21T09:01:13.000Z',
      ),
      user('u2', [{ type: 'text', text: 'Now ship it' }, { type: 'image' }]),
    ]);

    expect(turns).toHaveLength(2);
    const [first, second] = turns;
    expect(first?.prompt?.text).toBe('Fix the flaky test');
    expect(kinds(first?.steps ?? [])).toEqual(['thinking', 'tool:command', 'reply']);
    expect(first?.model).toBe('claude-opus-5-5');
    expect(first?.working).toBe(false);
    expect(first?.lastAt?.toISOString()).toBe('2026-10-21T09:01:13.000Z');
    const call = first?.steps[1];
    expect(call?.kind === 'tool' && call.call).toMatchObject({
      target: 'pnpm test',
      description: 'Run tests',
      status: 'failed',
      output: '1 failed',
    });
    // The last prompt has no answer yet: the agent is on it.
    expect(second?.prompt).toMatchObject({ text: 'Now ship it', files: 1 });
    expect(second?.working).toBe(true);
  });

  it("shows the previews the host sent of a prompt's images and a result's, as data URLs", () => {
    const jpeg = { type: 'base64', media_type: 'image/jpeg', data: '/9j/4AAQSkZJRg==' };
    const turns = toTurns([
      user('u1', [
        { type: 'text', text: 'Match this' },
        { type: 'image', source: jpeg },
        // Only named: no room on the link, or a host from before previews.
        { type: 'image' },
        // Never drawn: a type an img could run, or bytes that are not base64.
        { type: 'image', source: { ...jpeg, media_type: 'image/svg+xml' } },
        { type: 'image', source: { ...jpeg, data: 'not base64"><script>' } },
      ]),
      assistant('a1', [
        { type: 'tool_use', id: 't1', name: 'Read', input: { file_path: '/tmp/shot.png' } },
      ]),
      user('r1', [
        {
          type: 'tool_result',
          tool_use_id: 't1',
          content: '[image]',
          images: [{ source: jpeg }, {}],
        },
      ]),
    ]);

    expect(turns[0]?.prompt?.files).toBe(4);
    expect(turns[0]?.prompt?.images).toEqual([
      { src: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==', asked: null },
      { src: null, asked: null },
      { src: null, asked: null },
      { src: null, asked: null },
    ]);
    const read = turns[0]?.steps[0];
    expect(read?.kind === 'tool' && read.call.images).toEqual([
      { src: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==', asked: null },
      { src: null, asked: null },
    ]);
  });

  it('keeps a call running until its result lands, and the turn with it', () => {
    const turns = toTurns([
      user('u1', 'Read it'),
      assistant('a1', [{ type: 'tool_use', id: 't1', name: 'Read', input: { file_path: 'a.ts' } }]),
    ]);
    const step = turns[0]?.steps[0];
    expect(step?.kind === 'tool' && step.call.status).toBe('running');
    expect(turns[0]?.working).toBe(true);
  });

  it('counts the lines an edit changes, and reads todos and plans as their own cards', () => {
    const turns = toTurns([
      user('u1', 'Go'),
      assistant('a1', [
        {
          type: 'tool_use',
          id: 'e',
          name: 'MultiEdit',
          input: {
            file_path: 'a.ts',
            edits: [
              { old_string: 'a\nb', new_string: 'a\nb\nc' },
              { old_string: 'x', new_string: 'y' },
            ],
          },
        },
        {
          type: 'tool_use',
          id: 'w',
          name: 'Write',
          input: { file_path: 'b.ts', content: '1\n2\n' },
        },
        {
          type: 'tool_use',
          id: 'todo',
          name: 'TodoWrite',
          input: {
            todos: [
              { content: 'Read', status: 'completed' },
              { content: 'Fix', status: 'in_progress' },
              { content: '', status: 'pending' },
            ],
          },
        },
        { type: 'tool_use', id: 'p', name: 'ExitPlanMode', input: { plan: '1. Do it' } },
        { type: 'tool_use', id: 'm', name: 'mcp__github__get_issue', input: {} },
      ]),
    ]);
    const calls = (turns[0]?.steps ?? []).flatMap((step) =>
      step.kind === 'tool' ? [step.call] : [],
    );
    expect(calls.map((call) => call.kind)).toEqual(['edit', 'write', 'todo', 'plan', 'mcp']);
    expect(calls[0]?.diff).toEqual({ additions: 4, deletions: 3 });
    expect(calls[1]?.diff).toEqual({ additions: 2, deletions: 0 });
    // What breaks this: the chat's file viewer has nothing to show once a
    // call keeps the counts and drops the text they were counted off.
    expect(calls[0]?.edits).toEqual([
      { before: 'a\nb', after: 'a\nb\nc' },
      { before: 'x', after: 'y' },
    ]);
    expect(calls[1]?.edits).toEqual([{ before: '', after: '1\n2\n' }]);
    expect(calls[2]?.todos).toEqual([
      { text: 'Read', status: 'completed' },
      { text: 'Fix', status: 'in_progress' },
    ]);
    expect(calls[3]?.plan).toBe('1. Do it');
  });

  it('reads the questions a call asks and, once answered, the answers out of its result', () => {
    const ask = (id: string) => ({
      type: 'tool_use',
      id,
      name: 'AskUserQuestion',
      input: {
        questions: [
          {
            header: 'Scope',
            question: 'What should the design system cover?',
            multiSelect: false,
            options: [
              { label: 'Tokens only', description: 'Colours, type, radii' },
              { label: 'Everything' },
            ],
          },
          { question: 'Which platforms?', multiSelect: true, options: [{ label: 'Web' }] },
          { header: 'Empty', options: [] },
        ],
      },
    });
    // Claude Code's own words for the two outcomes, as its transcript keeps them.
    const turns = toTurns([
      user('u1', 'Set it up'),
      assistant('a1', [ask('q1'), ask('q2')]),
      user('r1', [
        {
          type: 'tool_result',
          tool_use_id: 'q1',
          content:
            'Your questions have been answered: "What should the design system cover?"="Everything", "Which platforms?"="Web, Linux". You can now continue with these answers in mind.',
        },
        {
          type: 'tool_result',
          tool_use_id: 'q2',
          is_error: true,
          content: "The user doesn't want to proceed with this tool use.",
        },
      ]),
    ]);
    const [answered, declined] = (turns[0]?.steps ?? []).flatMap((step) =>
      step.kind === 'tool' ? [step.call] : [],
    );
    expect(answered?.kind).toBe('question');
    expect(answered?.questions).toEqual([
      {
        header: 'Scope',
        question: 'What should the design system cover?',
        multiSelect: false,
        options: [
          { label: 'Tokens only', description: 'Colours, type, radii' },
          { label: 'Everything', description: null },
        ],
      },
      {
        header: null,
        question: 'Which platforms?',
        multiSelect: true,
        options: [{ label: 'Web', description: null }],
      },
    ]);
    expect(answered?.answers).toEqual({
      'What should the design system cover?': 'Everything',
      'Which platforms?': 'Web, Linux',
    });
    expect(declined?.status).toBe('failed');
    expect(declined?.answers).toBeNull();
  });

  // What breaks this: an answered question that says it has no answer, for an
  // agent whose answers its host's reader hands over as data (Qwen).
  it('reads whose dialog asks, and answers handed over as data, quotes and all', () => {
    const question = 'What does "empty" add up to?';
    const turns = toTurns([
      user('u1', 'Fix it'),
      assistant('a1', [
        {
          type: 'tool_use',
          id: 'q1',
          name: 'AskUserQuestion',
          input: { dialog: 'qwen', questions: [{ question, options: [{ label: 'Zero' }] }] },
        },
      ]),
      user('r1', [
        {
          type: 'tool_result',
          tool_use_id: 'q1',
          content: JSON.stringify({ answers: { [question]: 'Say "none"' } }),
        },
      ]),
    ]);
    const [step] = turns[0]?.steps ?? [];
    expect(step?.kind === 'tool' && step.call).toMatchObject({
      dialog: 'qwen',
      answers: { [question]: 'Say "none"' },
    });
  });

  it("leaves out the CLI's own lines and subagents, and reads a slash command as typed", () => {
    const turns = toTurns([
      user(
        'c',
        'Caveat: The messages below were generated by the user while running local commands.',
        {
          isMeta: true,
        },
      ),
      user('m', '<command-name>/review</command-name>\n<command-args>142</command-args>'),
      user('o', '<local-command-stdout></local-command-stdout>'),
      { ...assistant('s', [{ type: 'text', text: 'subagent' }]), isSidechain: true },
      { type: 'attachment', attachment: {} },
      'not an object',
    ]);
    expect(turns).toHaveLength(1);
    expect(turns[0]?.prompt?.text).toBe('/review 142');
    expect(turns[0]?.steps).toEqual([]);
  });

  it("leaves out the lines the host types to wake the agent, and keeps the agent's answer", () => {
    const turns = toTurns([
      user('u1', 'Open the pull request'),
      assistant('a1', [{ type: 'text', text: 'Opened #1115.' }]),
      user(
        'w',
        '<oppenheimer from="github" event="comment" repo="acme/app" pull="1115">Pull request #1115 of acme/app: new comment by @pau-g. Read it with gh pr view 1115 --repo acme/app --comments before you act on it.</oppenheimer>',
      ),
      assistant('a2', [{ type: 'text', text: 'Nothing to act on.' }]),
      user('c', '<oppenheimer from="k2x7" state="done"></oppenheimer>'),
    ]);
    expect(turns).toHaveLength(1);
    expect(turns[0]?.prompt?.text).toBe('Open the pull request');
    expect(kinds(turns[0]?.steps ?? [])).toEqual(['reply', 'reply']);
  });

  it('keeps the wait before a wake out of the turn: its clock is the time the agent worked', () => {
    const turns = toTurns([
      user('u1', 'Open the pull request'),
      assistant('a1', [{ type: 'text', text: 'Opened #1115.' }], '2026-10-21T09:00:30.000Z'),
      // Three hours later, a review: the turn sat settled all that time.
      user('w', '<oppenheimer from="github" event="review" pull="1115">Review</oppenheimer>', {
        timestamp: '2026-10-21T12:00:30.000Z',
      }),
      assistant('a2', [{ type: 'text', text: 'Addressed it.' }], '2026-10-21T12:01:00.000Z'),
    ]);
    expect(turns[0]?.idleMs).toBe(3 * 60 * 60 * 1000);
    // A wake that lands while the agent is still at work adds no wait.
    const busy = toTurns([
      user('u1', 'Open the pull request'),
      assistant('a1', [
        { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'gh pr create' } },
      ]),
      user('w', '<oppenheimer from="github" event="comment" pull="1115">Comment</oppenheimer>', {
        timestamp: '2026-10-21T09:05:00.000Z',
      }),
    ]);
    expect(busy[0]?.idleMs).toBeUndefined();
    // Nor does a second wake before the agent wrote anything since the first.
    const twice = toTurns([
      user('u1', 'Open the pull request'),
      assistant('a1', [{ type: 'text', text: 'Opened #1115.' }], '2026-10-21T09:00:30.000Z'),
      user('w1', '<oppenheimer from="github" event="comment" pull="1115">One</oppenheimer>', {
        timestamp: '2026-10-21T10:00:30.000Z',
      }),
      user('w2', '<oppenheimer from="github" event="comment" pull="1115">Two</oppenheimer>', {
        timestamp: '2026-10-21T10:00:50.000Z',
      }),
    ]);
    expect(twice[0]?.idleMs).toBe(60 * 60 * 1000);
  });

  it('reads the agent as working from the moment the host wakes it, before it writes', () => {
    const turns = toTurns([
      user('u1', 'Open the pull request'),
      assistant('a1', [{ type: 'text', text: 'Opened #1115.' }]),
      user('w', '<oppenheimer from="schedule" wake="3f9a">Check the deploy</oppenheimer>'),
    ]);
    expect(turns).toHaveLength(1);
    expect(turns[0]?.working).toBe(true);
  });

  it('reads pasted text without the tags the CLI wraps it in', () => {
    const turns = toTurns([
      user(
        'p',
        'Here it is:\n<pasted_content id="0ef4">\nStep 1, api.env\n</pasted_content>\nThoughts?',
      ),
    ]);
    expect(turns[0]?.prompt?.text).toBe('Here it is:\n\nStep 1, api.env\n\nThoughts?');
  });

  it('keeps a paste that starts like one of the CLI lines as the prompt', () => {
    const turns = toTurns([
      user('p', '<pasted_content id="x">Caveat: a sample log</pasted_content>\nExplain this.'),
    ]);
    expect(turns[0]?.prompt?.text).toBe('Caveat: a sample log\nExplain this.');
  });

  it('leaves out the system reminders the CLI puts before or after the words', () => {
    const reminder = '<system-reminder>\nThe date changed.\n</system-reminder>';
    const text = (value: string) => ({ type: 'text', text: value });
    const turns = toTurns([
      user('a', [text(reminder), text('Fix the picker')]),
      user('b', [text('Fix the list'), text(reminder)]),
      user('c', `Fix the menu\n\n${reminder}`),
      user('d', reminder),
    ]);
    expect(turns.map((turn) => turn.prompt?.text)).toEqual([
      'Fix the picker',
      'Fix the list',
      'Fix the menu',
    ]);
  });

  it("reads the CLI's own lines as before when a reminder comes first", () => {
    const reminder = '<system-reminder>r</system-reminder>';
    const text = (value: string) => ({ type: 'text', text: value });
    const turns = toTurns([
      user('u1', 'Go'),
      assistant('a1', [{ type: 'text', text: 'Starting' }]),
      user('i', [text(reminder), text('[Request interrupted by user]')]),
      user('t', [
        text(reminder),
        text(
          '<task-notification>\n<status>completed</status>\n<summary>Done</summary>\n</task-notification>',
        ),
      ]),
    ]);
    expect(turns).toHaveLength(1);
    expect(kinds(turns[0]?.steps ?? [])).toEqual(['reply', 'notice', 'task']);
  });

  it('keeps a reminder quoted inside a paste', () => {
    const turns = toTurns([
      user(
        'p',
        '<pasted_content id="x">log: <system-reminder>r</system-reminder></pasted_content>\nWhy?',
      ),
    ]);
    expect(turns[0]?.prompt?.text).toBe('log: <system-reminder>r</system-reminder>\nWhy?');
  });

  it('marks an interrupted turn and a compaction where they happened', () => {
    const turns = toTurns([
      user('u1', 'Go'),
      assistant('a1', [{ type: 'text', text: 'Starting' }]),
      user('i', [{ type: 'text', text: '[Request interrupted by user]' }]),
      user('k', 'This session is being continued…', { isCompactSummary: true }),
    ]);
    expect(kinds(turns[0]?.steps ?? [])).toEqual(['reply', 'notice', 'notice']);
    expect(turns[0]?.working).toBe(false);
  });

  it('marks where the agent moved to another model, before what it wrote on it, and never for the first one', () => {
    const on = (model: string, entry: ReturnType<typeof assistant>) => ({
      ...entry,
      message: { ...entry.message, model },
    });
    const turns = toTurns([
      user('u1', 'Plan it'),
      assistant('a1', [{ type: 'text', text: 'Here is the plan' }]),
      user('u2', 'Go'),
      on('claude-sonnet-5', assistant('a2', [{ type: 'text', text: 'On it' }])),
      // What Claude Code writes itself (an API error) names no model it moved to.
      on('<synthetic>', assistant('a3', [{ type: 'text', text: 'API Error' }])),
      on('claude-sonnet-5', assistant('a4', [{ type: 'text', text: 'Done' }])),
    ]);
    expect(kinds(turns[0]?.steps ?? [])).toEqual(['reply']);
    expect(kinds(turns[1]?.steps ?? [])).toEqual(['model', 'reply', 'reply', 'reply']);
    expect(turns[1]?.steps[0]).toMatchObject({ kind: 'model', model: 'claude-sonnet-5' });
    expect(turns[1]?.model).toBe('claude-sonnet-5');
    // The change opens the turn; it does not keep it working.
    expect(turns[1]?.working).toBe(false);
  });

  it("folds Claude Code's task calls into the list each one left, by the number the CLI gave back", () => {
    // What breaks this: a `TaskUpdate` read on its own, so the chat shows one
    // task (or none) where Claude Code shows the whole list.
    const created = (id: string, n: number, subject: string) =>
      user(`r${id}`, [
        {
          type: 'tool_result',
          tool_use_id: id,
          content: `Task #${n} created successfully: ${subject}`,
        },
      ]);
    const turns = toTurns([
      user('u1', 'Ship it'),
      assistant('a1', [
        {
          type: 'tool_use',
          id: 'c1',
          name: 'TaskCreate',
          input: { subject: 'Write the spec', description: 'x' },
        },
        {
          type: 'tool_use',
          id: 'c2',
          name: 'TaskCreate',
          input: { subject: 'Fix the bug', description: 'x' },
        },
        {
          type: 'tool_use',
          id: 'c3',
          name: 'TaskCreate',
          input: { subject: 'Scratch', description: 'x' },
        },
      ]),
      created('c1', 1, 'Write the spec'),
      created('c2', 2, 'Fix the bug'),
      created('c3', 3, 'Scratch'),
      assistant('a2', [
        {
          type: 'tool_use',
          id: 'u1',
          name: 'TaskUpdate',
          input: { taskId: '1', status: 'completed' },
        },
        {
          type: 'tool_use',
          id: 'u2',
          name: 'TaskUpdate',
          input: { taskId: '2', status: 'in_progress' },
        },
        {
          type: 'tool_use',
          id: 'u3',
          name: 'TaskUpdate',
          input: { taskId: '3', status: 'deleted' },
        },
        {
          type: 'tool_use',
          id: 'u4',
          name: 'TaskUpdate',
          input: { taskId: '1', status: 'pending' },
        },
        { type: 'tool_use', id: 'l', name: 'TaskList', input: {} },
      ]),
      user('ru4', [
        { type: 'tool_result', tool_use_id: 'u4', content: 'No such task', is_error: true },
      ]),
    ]);
    const calls = (turns[0]?.steps ?? []).flatMap((step) =>
      step.kind === 'tool' ? [step.call] : [],
    );
    expect(calls.every((call) => call.kind === 'todo')).toBe(true);
    expect(calls[2]?.todos).toHaveLength(3);
    // A failed update changed nothing; a deleted task leaves the list.
    expect(calls.at(-1)?.todos).toEqual([
      { text: 'Write the spec', status: 'completed' },
      { text: 'Fix the bug', status: 'in_progress' },
    ]);
  });

  it('draws no task list while an update names a task made before the lines held', () => {
    // What breaks this: a long session opened on its last turns, where the
    // ledger dropped the update to an earlier task and drew the tasks it
    // had seen as the whole list.
    const turns = toTurns([
      user('u1', 'Go on'),
      assistant('a1', [
        { type: 'tool_use', id: 'c3', name: 'TaskCreate', input: { subject: 'Third' } },
      ]),
      user('r3', [
        { type: 'tool_result', tool_use_id: 'c3', content: 'Task #3 created successfully: Third' },
      ]),
      assistant('a2', [
        {
          type: 'tool_use',
          id: 'up',
          name: 'TaskUpdate',
          input: { taskId: '1', status: 'completed' },
        },
      ]),
    ]);
    const calls = (turns[0]?.steps ?? []).flatMap((step) =>
      step.kind === 'tool' ? [step.call] : [],
    );
    expect(calls[0]?.todos).toEqual([{ text: 'Third', status: 'pending' }]);
    expect(calls[1]?.todos).toBeNull();
  });

  it('draws no task list while the lines held start after the conversation began', () => {
    // What breaks this: a long session opened on its last turns, which hold
    // only task #3 made and done, drawn as a whole list with nothing open,
    // so the composer hid the two tasks made earlier and still pending.
    const line = (entry: unknown) => JSON.stringify(entry);
    const entries = [
      line(user('u1', 'Go on')),
      line(
        assistant('a1', [
          { type: 'tool_use', id: 'c3', name: 'TaskCreate', input: { subject: 'Third' } },
        ]),
      ),
      line(
        user('r3', [
          {
            type: 'tool_result',
            tool_use_id: 'c3',
            content: 'Task #3 created successfully: Third',
          },
        ]),
      ),
      line(
        assistant('a2', [
          {
            type: 'tool_use',
            id: 'up',
            name: 'TaskUpdate',
            input: { taskId: '3', status: 'completed' },
          },
        ]),
      ),
    ];
    const tail = new SessionChat();
    tail.apply({ reset: true, history: 'end', before: 5000, entries });
    expect(latestTodos(tail.snapshot().turns)).toBeNull();

    const whole = new SessionChat();
    whole.apply({ reset: true, history: 'end', entries });
    expect(latestTodos(whole.snapshot().turns)).toEqual([{ text: 'Third', status: 'completed' }]);
  });

  it('keeps the task list the turns before held when a later turn is built on its own', () => {
    // What breaks this: the ledger started empty for the open turn, so an
    // update after a new prompt found no task to move.
    const chat = new SessionChat();
    const line = (entry: unknown) => JSON.stringify(entry);
    chat.apply({
      reset: true,
      history: 'end',
      entries: [
        line(user('u1', 'One')),
        line(
          assistant('a1', [
            { type: 'tool_use', id: 'c1', name: 'TaskCreate', input: { subject: 'Plan' } },
          ]),
        ),
        line(
          user('r1', [
            {
              type: 'tool_result',
              tool_use_id: 'c1',
              content: 'Task #7 created successfully: Plan',
            },
          ]),
        ),
        line(user('u2', 'Two')),
      ],
    });
    chat.snapshot();
    chat.apply({
      entries: [
        line(
          assistant('a2', [
            {
              type: 'tool_use',
              id: 'up',
              name: 'TaskUpdate',
              input: { taskId: '7', status: 'in_progress' },
            },
          ]),
        ),
      ],
    });
    const step = chat.snapshot().turns[1]?.steps[0];
    expect(step?.kind === 'tool' && step.call.todos).toEqual([
      { text: 'Plan', status: 'in_progress' },
    ]);
  });

  it('sees a model change in a turn that arrives after the earlier ones were built', () => {
    const chat = new SessionChat();
    const line = (entry: unknown) => JSON.stringify(entry);
    chat.apply({
      reset: true,
      history: 'end',
      // The second prompt closes the first turn: the next batch builds the second alone.
      entries: [
        line(user('u1', 'One')),
        line(assistant('a1', [{ type: 'text', text: 'Ok' }])),
        line(user('u2', 'Two')),
      ],
    });
    chat.snapshot();
    chat.apply({
      entries: [
        line({
          ...assistant('a2', [{ type: 'text', text: 'Ok' }]),
          message: { role: 'assistant', model: 'claude-haiku-5', content: [] },
        }),
        line(assistant('a3', [{ type: 'text', text: 'Back' }])),
      ],
    });
    const [, second] = chat.snapshot().turns;
    expect(kinds(second?.steps ?? [])).toEqual(['model', 'model', 'reply']);
    expect(second?.steps.map((step) => (step.kind === 'model' ? step.model : null))).toEqual([
      'claude-haiku-5',
      'claude-opus-5-5',
      null,
    ]);
  });

  it("reads a background task's end as a step of the turn, not a prompt", () => {
    const turns = toTurns([
      user('u1', 'Merge it once CI is green'),
      assistant('a1', [{ type: 'text', text: 'Waiting in the background.' }]),
      user(
        'n',
        '<task-notification>\n<task-id>bpnz5h6eb</task-id>\n<output-file>/tmp/x.output</output-file>\n<status>completed</status>\n<summary>Background command "Wait for CI" completed (exit code 0)</summary>\n</task-notification>',
      ),
      user('f', [
        {
          type: 'text',
          text: '<task-notification><status>failed</status></task-notification>',
        },
      ]),
      assistant('a2', [{ type: 'text', text: 'Merged.' }]),
    ]);
    expect(turns).toHaveLength(1);
    const steps = turns[0]?.steps ?? [];
    expect(kinds(steps)).toEqual(['reply', 'task', 'task', 'reply']);
    expect(steps[1]).toMatchObject({
      status: 'completed',
      summary: 'Background command "Wait for CI" completed (exit code 0)',
    });
    expect(steps[2]).toMatchObject({ status: 'failed', summary: null });
  });

  it('never reads a status it does not know as a success', () => {
    const [turn] = toTurns([
      user('u1', 'Go'),
      user('n', '<task-notification><status>paused</status></task-notification>'),
    ]);
    expect(turn?.steps[0]).toMatchObject({ kind: 'task', status: 'unknown' });
  });

  it('is working again when a task wakes the agent after a command the CLI answered', () => {
    const turns = toTurns([
      user('c', '<command-name>/cost</command-name>\n<command-args></command-args>'),
      user('o', '<local-command-stdout>Total cost: $0.42</local-command-stdout>'),
      user('n', '<task-notification><status>completed</status></task-notification>'),
      assistant('a1', [
        { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'gh pr merge' } },
      ]),
    ]);
    expect(turns).toHaveLength(1);
    expect(kinds(turns[0]?.steps ?? [])).toEqual(['output', 'task', 'tool:command']);
    expect(turns[0]?.working).toBe(true);
  });

  const at = (time: string) => ({ timestamp: `2026-10-21T${time}.000Z` });
  const taskEnd = (uuid: string, status: string, time: string) =>
    user(
      uuid,
      `<task-notification><status>${status}</status><summary>Dev server</summary></task-notification>`,
      at(time),
    );
  const recap = (uuid: string, time: string) => ({
    type: 'system',
    subtype: 'away_summary',
    uuid,
    ...at(time),
    message: { role: 'system', content: 'All pushed. Next is a final test.' },
  });
  const pushed = [
    user('u1', 'Have we pushed everything?'),
    assistant('a1', [{ type: 'text', text: 'Yes.' }], '2026-10-21T09:00:13.000Z'),
  ];
  const call = assistant('a1', [
    { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'pnpm test' } },
  ]);

  // Regression: a session opened again the next day said "Working for 1195m"
  // with a Stop button, over an answer that had taken 13 seconds.
  it('leaves an answered turn as it ended when a resume says a task never finished', () => {
    const [turn, ...rest] = toTurns([...pushed, taskEnd('n', 'stopped', '20:55:00')]);
    expect(rest).toEqual([]);
    expect(turn?.steps[1]).toMatchObject({
      kind: 'task',
      status: 'stopped',
      summary: 'Dev server',
    });
    expect(turn?.working).toBe(false);
    expect(turn?.lastAt?.toISOString()).toBe('2026-10-21T09:00:13.000Z');
    expect(turn?.idleMs).toBeUndefined();
  });

  it('is still working when a task is stopped in the middle of the work', () => {
    const [turn] = toTurns([user('u1', 'Go'), call, taskEnd('n', 'stopped', '09:01:00')]);
    expect(turn?.working).toBe(true);
    expect(turn?.lastAt?.toISOString()).toBe('2026-10-21T09:01:00.000Z');
  });

  it('is still working on what the host woke it for when a task is stopped', () => {
    const [turn] = toTurns([
      ...pushed,
      user('w', '<oppenheimer from="schedule">Check the deploy</oppenheimer>', at('10:00:00')),
      { ...taskEnd('n', 'stopped', '10:00:01'), queueTranscriptOnly: true },
    ]);
    expect(turn?.working).toBe(true);
  });

  it('shows a recap where it came, and leaves the turn as it ended', () => {
    const [turn] = toTurns([...pushed, recap('s', '09:03:15')]);
    expect(turn?.steps[1]).toEqual({
      kind: 'recap',
      id: 's',
      at: new Date('2026-10-21T09:03:15.000Z'),
      text: 'All pushed. Next is a final test.',
    });
    expect(turn?.working).toBe(false);
    expect(turn?.lastAt?.toISOString()).toBe('2026-10-21T09:00:13.000Z');
  });

  it('adds up the waits before each task that woke the agent, and none for what it wrote on its own', () => {
    const said = (uuid: string, time: string) =>
      assistant(uuid, [{ type: 'text', text: 'Up.' }], `2026-10-21T${time}.000Z`);
    const [turn] = toTurns([
      ...pushed,
      taskEnd('n1', 'completed', '10:00:13'),
      said('a2', '10:00:30'),
      said('a3', '10:00:40'),
      taskEnd('n2', 'completed', '11:00:40'),
    ]);
    expect(turn?.idleMs).toBe(2 * 60 * 60 * 1000);
    expect(turn?.lastAt?.toISOString()).toBe('2026-10-21T11:00:40.000Z');
  });

  it('counts the wait before a task that ends after a command the CLI answered', () => {
    const [turn] = toTurns([
      user('c', '<command-name>/clear</command-name>\n<command-args></command-args>'),
      user('o', '<local-command-stdout></local-command-stdout>', at('09:00:01')),
      taskEnd('n', 'completed', '10:00:01'),
    ]);
    expect(turn?.idleMs).toBe(60 * 60 * 1000);
  });

  it('leaves an answered turn as it ended when the context is compacted while nobody works', () => {
    const summary = (time: string) =>
      user('k', 'This session is being continued…', { isCompactSummary: true, ...at(time) });
    const [rested] = toTurns([...pushed, summary('09:55:00')]);
    expect(rested?.lastAt?.toISOString()).toBe('2026-10-21T09:00:13.000Z');
    // Claude Code 2.1.358 writes `/compact` under its summary, stamped with when it was typed.
    const [asked] = toTurns([
      ...pushed,
      summary('09:55:00'),
      user('c', '<command-name>/compact</command-name>', at('09:54:57')),
    ]);
    expect(asked?.lastAt?.toISOString()).toBe('2026-10-21T09:00:13.000Z');
    const [busy] = toTurns([user('u1', 'Go'), call, summary('09:55:00')]);
    expect(busy?.lastAt?.toISOString()).toBe('2026-10-21T09:55:00.000Z');
  });

  // Claude Code writes the end of a task its last process left behind without
  // handing it over; the runner says so, whatever the status.
  it('leaves an answered turn as it ended for any task the agent was not told of', () => {
    const [turn] = toTurns([
      ...pushed,
      { ...taskEnd('n', 'failed', '20:55:00'), queueTranscriptOnly: true },
    ]);
    expect(turn?.steps[1]).toMatchObject({ status: 'failed', wakes: false });
    expect(turn?.working).toBe(false);
    expect(turn?.lastAt?.toISOString()).toBe('2026-10-21T09:00:13.000Z');
  });

  it.each([
    ['completed', 'completed'],
    ['failed', 'failed'],
    ['killed', 'killed'],
    ['a new one', 'unknown'],
  ])('is at work on a task that ended %s and was handed to the agent', (status, read) => {
    const [turn] = toTurns([...pushed, taskEnd('n', status, '09:10:13')]);
    expect(turn?.working).toBe(true);
    expect(turn?.steps[1]).toMatchObject({ status: read, wakes: true });
    expect(turn?.idleMs).toBe(10 * 60 * 1000);
    expect(turn?.lastAt?.toISOString()).toBe('2026-10-21T09:10:13.000Z');
  });

  // The clock ran on for hours: closed in the middle of a call, the session was
  // opened again and nobody was at work in it.
  it('is over when Claude Code was closed in the middle of the work and opened again', () => {
    const left = { ...taskEnd('n', 'stopped', '20:55:00'), queueTranscriptOnly: true };
    const [turn] = toTurns([user('u1', 'Go'), call, left]);
    expect(turn?.working).toBe(false);
    expect(turn?.lastAt).toEqual(turn?.steps[0]?.at);
    expect(turn?.steps[0]).toMatchObject({ call: { status: 'failed' } });
    const summary = user('k', 'Continued…', { isCompactSummary: true, ...at('20:56:00') });
    expect(toTurns([user('u1', 'Go'), call, left, summary])[0]?.working).toBe(false);
    const after = assistant('a2', [{ type: 'text', text: 'Done.' }], '2026-10-21T21:00:00.000Z');
    const [resumed] = toTurns([user('u1', 'Go'), call, left, summary, after]);
    expect(resumed?.idleMs).toBe(
      Date.parse('2026-10-21T21:00:00.000Z') - (turn?.lastAt?.getTime() ?? 0),
    );
  });

  it('ends with its last result when Claude Code was closed after a call had finished', () => {
    const left = { ...taskEnd('n', 'stopped', '20:55:00'), queueTranscriptOnly: true };
    const result = user(
      'r1',
      [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }],
      at('09:30:12'),
    );
    const [turn] = toTurns([user('u1', 'Go'), call, result, left]);
    expect(turn?.working).toBe(false);
    expect(turn?.lastAt?.toISOString()).toBe('2026-10-21T09:30:12.000Z');
  });

  it('times the answer that follows from the reopening, not from before the closing', () => {
    const left = { ...taskEnd('n', 'stopped', '20:55:00'), queueTranscriptOnly: true };
    const said = assistant('a2', [{ type: 'text', text: 'Done.' }], '2026-10-21T20:55:10.000Z');
    const message = { ...said.message, usage: { output_tokens: 500 } };
    const [turn] = toTurns([user('u1', 'Go'), call, left, { ...said, message }]);
    expect(turn && speedOf(turn)).toBe(50);
  });

  it('goes on from there when the agent does, without the hours it was closed', () => {
    const left = { ...taskEnd('n', 'stopped', '20:55:00'), queueTranscriptOnly: true };
    const [turn] = toTurns([
      user('u1', 'Go'),
      call,
      left,
      assistant('a2', [{ type: 'text', text: 'Done.' }], '2026-10-21T21:00:00.000Z'),
    ]);
    expect(turn?.working).toBe(false);
    const open = turn?.steps[0]?.at?.getTime() ?? 0;
    expect(turn?.idleMs).toBe(Date.parse('2026-10-21T21:00:00.000Z') - open);
    const next = assistant('a3', [
      { type: 'tool_use', id: 't2', name: 'Bash', input: { command: 'ls' } },
    ]);
    expect(toTurns([user('u1', 'Go'), call, left, next])[0]?.working).toBe(true);
  });

  it('is still working on a prompt the agent has not begun when an aside follows it', () => {
    const left = { ...taskEnd('n', 'stopped', '09:00:05'), queueTranscriptOnly: true };
    for (const aside of [left, recap('s', '09:00:05')]) {
      const [turn] = toTurns([user('u1', 'Go'), aside]);
      expect(turn?.working).toBe(true);
      expect(turn?.lastAt?.toISOString()).toBe('2026-10-21T09:00:05.000Z');
    }
  });

  it('is at work when one line says a task was stopped and another completed', () => {
    const [turn] = toTurns([
      ...pushed,
      user(
        'n',
        '<task-notification><status>stopped</status></task-notification><task-notification><status>completed</status></task-notification>',
        at('09:10:13'),
      ),
    ]);
    expect(turn?.working).toBe(true);
  });

  it('counts no wait before a wake stamped earlier than the answer', () => {
    const [turn] = toTurns([...pushed, taskEnd('n', 'completed', '09:00:05')]);
    expect(turn?.idleMs).toBeUndefined();
  });

  it('keeps a command the CLI answered done when a recap or an unfinished task follows', () => {
    const [turn] = toTurns([
      user('c', '<command-name>/clear</command-name>\n<command-args></command-args>'),
      user('o', '<local-command-stdout></local-command-stdout>', at('09:00:01')),
      recap('s', '09:03:15'),
      taskEnd('n', 'stopped', '10:00:01'),
    ]);
    expect(turn?.working).toBe(false);
    expect(turn?.lastAt?.toISOString()).toBe('2026-10-21T09:00:01.000Z');
  });

  it('ends a turn when it was interrupted', () => {
    const [turn] = toTurns([
      user('u1', 'Go'),
      call,
      user('i', '[Request interrupted by user]', at('09:02:00')),
    ]);
    expect(turn?.lastAt?.toISOString()).toBe('2026-10-21T09:02:00.000Z');
  });

  it('is nobody’s work when all it holds is a recap', () => {
    const [turn] = toTurns([recap('s', '09:03:15')]);
    expect(turn?.prompt).toBeNull();
    expect(turn?.working).toBe(false);
  });

  // A cloud session's lines come as Claude Code wrote them, the text beside
  // `subtype` and no message around it.
  it('reads the recap and the commands of a session no runner rewrote', () => {
    const raw = (uuid: string, subtype: string, content: string, time: string) => ({
      type: 'system',
      subtype,
      uuid,
      content,
      ...at(time),
    });
    const turns = toTurns([
      ...pushed,
      raw('s', 'away_summary', 'All pushed.', '09:03:15'),
      raw('c', 'local_command', '<command-name>/context</command-name>', '09:04:00'),
      raw('o', 'local_command', '<local-command-stdout>12%</local-command-stdout>', '09:04:01'),
      raw('x', 'local_command', 'Copied to the clipboard', '09:05:00'),
      raw('i', 'informational', '<command-name>/hidden</command-name>', '09:05:01'),
    ]);
    expect(turns).toHaveLength(2);
    expect(turns[0]?.steps[1]).toMatchObject({ kind: 'recap', text: 'All pushed.' });
    expect(turns[1]?.prompt).toMatchObject({
      id: 'c',
      text: '/context',
      at: new Date('2026-10-21T09:04:00.000Z'),
    });
    expect(turns[1]?.steps).toMatchObject([{ kind: 'output', text: '12%' }]);
    expect(turns[1]?.working).toBe(false);
  });

  it('shows what /recap printed as the recap it is, and its failure as an output', () => {
    const asked = user('c', '<command-name>/recap</command-name>\n<command-args></command-args>');
    const [turn] = toTurns([
      asked,
      user('o', '<local-command-stdout>All pushed.</local-command-stdout>'),
    ]);
    expect(turn?.steps).toEqual([
      { kind: 'recap', id: 'o', at: new Date('2026-10-21T09:00:00.000Z'), text: 'All pushed.' },
    ]);
    expect(turn?.working).toBe(false);
    const [failed] = toTurns([
      asked,
      user('o', '<local-command-stderr>No answer</local-command-stderr>'),
    ]);
    expect(failed?.steps).toMatchObject([{ kind: 'output', failed: true }]);
  });

  // A command written as `system` lines had no prompt, so its answer landed here.
  it('does not move the end of a turn that had ended when a command prints under it', () => {
    const [turn] = toTurns([
      ...pushed,
      user('o', '<local-command-stdout>12%</local-command-stdout>', at('12:00:00')),
    ]);
    expect(turn?.lastAt?.toISOString()).toBe('2026-10-21T09:00:13.000Z');
  });

  it("shows none of the CLI's other lines as a recap", () => {
    const [turn] = toTurns([...pushed, { ...recap('s', '09:03:15'), subtype: 'informational' }]);
    expect(kinds(turn?.steps ?? [])).toEqual(['reply']);
  });

  it("keeps the wait for a background task out of the turn's clock", () => {
    const [turn] = toTurns([
      ...pushed,
      taskEnd('n1', 'completed', '12:00:13'),
      // The second lands before the agent wrote: it is at work already.
      taskEnd('n2', 'completed', '12:00:20'),
      assistant('a2', [{ type: 'text', text: 'It is up.' }], '2026-10-21T12:00:30.000Z'),
    ]);
    expect(turn?.idleMs).toBe(3 * 60 * 60 * 1000);
    expect(turn?.working).toBe(false);
    const [busy] = toTurns([user('u1', 'Go'), call, taskEnd('n', 'completed', '09:05:00')]);
    expect(busy?.idleMs).toBeUndefined();
  });

  // Regression: `/context` showed its prompt and nothing under it, because
  // the CLI's answer only settled the turn and its text was dropped.
  it("shows what a command the CLI answered printed, without the terminal's colours", () => {
    const [turn] = toTurns([
      user('c', '<command-name>/context</command-name>\n<command-args></command-args>'),
      user(
        'o',
        '<local-command-stdout>\u001b[1mContext Usage\u001b[22m\r\n\u001b[38;2;136;136;136m⛁ ⛀ \u001b[39m\u001b[38;2;153;153;153mOpus 5.5\u001b[39m\n  ⛶ ⛶   118.6k/1m tokens (12%)\n</local-command-stdout>',
      ),
    ]);
    expect(turn?.prompt?.text).toBe('/context');
    expect(turn?.working).toBe(false);
    expect(turn?.steps).toEqual([
      {
        kind: 'output',
        id: 'o',
        at: new Date('2026-10-21T09:00:00.000Z'),
        text: 'Context Usage\n⛁ ⛀ Opus 5.5\n  ⛶ ⛶   118.6k/1m tokens (12%)',
        failed: false,
      },
    ]);
  });

  it('reads what a command wrote to stderr as a failed output', () => {
    const [turn] = toTurns([
      user('c', '<command-name>/model</command-name>\n<command-args>nope</command-args>'),
      user('o', '<local-command-stderr>Unknown model: nope</local-command-stderr>'),
    ]);
    expect(turn?.steps[0]).toMatchObject({
      kind: 'output',
      text: 'Unknown model: nope',
      failed: true,
    });
  });
});

describe('SessionChat', () => {
  it('starts over on a reset and tells its readers each time', () => {
    const chat = new SessionChat();
    const listener = vi.fn();
    chat.subscribe(listener);
    expect(chat.snapshot().available).toBe(false);

    chat.apply({ reset: true, entries: [JSON.stringify(user('u1', 'One'))] });
    chat.apply({ entries: [JSON.stringify(user('u2', 'Two')), '{not json'] });
    expect(chat.snapshot().turns.map((turn) => turn.prompt?.text)).toEqual(['One', 'Two']);

    const before = chat.snapshot();
    chat.apply({ reset: true, entries: [] });
    expect(chat.snapshot()).toEqual({
      available: true,
      loading: false,
      turns: [],
      spoken: true,
      start: null,
      queued: [],
      sending: [],
      status: null,
      files: [],
      older: 'none',
      activity: null,
      suggestion: null,
      feedback: null,
      permission: null,
      interruptible: true,
      starting: false,
      asking: null,
      answering: false,
      pasting: false,
      commands: null,
    });
    expect(before.turns).toHaveLength(2);
    expect(listener).toHaveBeenCalledTimes(3);
  });

  // What breaks this: the composer's `/` menu losing the project's skills on
  // the next live line, or keeping a list a host that no longer sends one left.
  it("holds the project's commands from the last reset, through the batches that follow it", () => {
    const chat = new SessionChat();
    const recap = { name: 'recap', kind: 'skill' as const, description: 'Close the task' };
    chat.apply({ reset: true, entries: [], commands: [recap] });
    chat.apply({ entries: [JSON.stringify(user('u1', 'One'))] });
    expect(chat.snapshot().commands).toEqual([recap]);

    chat.apply({ reset: true, entries: [] });
    expect(chat.snapshot().commands).toBeNull();
  });

  it('draws a long first load once, when its history has all come', () => {
    // What breaks this: each part of a long history drawn as it lands, so the
    // chat's window runs through the whole conversation on a first load,
    // mounting every turn on its way to the end.
    const lines = Array.from({ length: 300 }, (_, i) =>
      JSON.stringify(user(`u${i}`, `Prompt ${i}`)),
    );
    const chat = new SessionChat();
    const seen: number[] = [];
    chat.subscribe(() => seen.push(chat.snapshot().turns.length));

    // The runner's full batch, then the short one that ends its read: which
    // could be any read of a longer transcript, so only the quiet ends it.
    vi.useFakeTimers();
    chat.apply({ reset: true, entries: lines.slice(0, 256) });
    expect(chat.snapshot()).toMatchObject({ available: true, loading: true, turns: [] });
    chat.apply({ entries: lines.slice(256) });
    expect(chat.snapshot()).toMatchObject({ loading: true, turns: [] });
    vi.advanceTimersByTime(1_000);
    expect(chat.snapshot().loading).toBe(false);
    expect(chat.snapshot().turns).toHaveLength(300);
    expect(seen).toEqual([0, 300]);
    vi.useRealTimers();
  });

  it('draws a first load whose history goes quiet before a short batch', () => {
    // What breaks this: a history that ends on a full batch, never drawn.
    vi.useFakeTimers();
    const lines = Array.from({ length: 256 }, (_, i) =>
      JSON.stringify(user(`u${i}`, `Prompt ${i}`)),
    );
    const chat = new SessionChat();
    chat.apply({ reset: true, entries: lines });
    expect(chat.snapshot().turns).toHaveLength(0);
    vi.advanceTimersByTime(1_000);
    expect(chat.snapshot()).toMatchObject({ loading: false });
    expect(chat.snapshot().turns).toHaveLength(256);
    vi.useRealTimers();
  });

  it('keeps holding a first load whose short-looking batch is full in UTF-8', () => {
    // What breaks this: a batch measured in UTF-16 units, so one the runner
    // closed at its byte limit, heavy in CJK text, reads as the end of the
    // history and each part of the rest is drawn as it lands.
    vi.useFakeTimers();
    const text = '漢'.repeat(14_000);
    const lines = [0, 1, 2].map((i) => JSON.stringify(user(`u${i}`, `${text} ${i}`)));
    const chat = new SessionChat();
    chat.apply({ reset: true, entries: lines });
    expect(chat.snapshot()).toMatchObject({ loading: true, turns: [] });
    vi.advanceTimersByTime(1_000);
    expect(chat.snapshot().turns).toHaveLength(3);
    vi.useRealTimers();
  });

  it('settles a replay that came back short while a first load was held', () => {
    // What breaks this: a first load's quiet that ends the hold but not the
    // replay a reconnect started under it, so turns the transcript no longer
    // has stay drawn.
    vi.useFakeTimers();
    const lines = Array.from({ length: 512 }, (_, i) =>
      JSON.stringify(user(`u${i}`, `Prompt ${i}`)),
    );
    const chat = new SessionChat();
    chat.apply({ reset: true, entries: lines.slice(0, 256) });
    chat.apply({ entries: lines.slice(256) });
    // The link drops; the reconnect sends back only the first full batch.
    chat.apply({ reset: true, entries: lines.slice(0, 256) });
    vi.advanceTimersByTime(10_000);
    expect(chat.snapshot().loading).toBe(false);
    expect(chat.snapshot().turns).toHaveLength(256);
    vi.useRealTimers();
  });

  it('keeps holding a long first load past the short batch that ends one of its reads', () => {
    // What breaks this: a short batch taken as the end of any history. The
    // runner reads a long transcript 4MB at a time and ends each read on a
    // short batch, so the chat drew the first read's turns and then slid
    // through the rest of the conversation as the later reads landed.
    vi.useFakeTimers();
    const answer = 'The reducer folds every entry into the running total. '.repeat(40);
    const line = (i: number) =>
      JSON.stringify(assistant(`a${i}`, [{ type: 'text', text: `${answer} ${i}` }]));
    const prompt = (i: number) => JSON.stringify(user(`u${i}`, `Prompt ${i}`));
    const history = Array.from({ length: 1_000 }, (_, i) => [prompt(i), line(i)]).flat();
    const chat = new SessionChat();
    // The first read: full batches, then the short one it ends on.
    chat.apply({ reset: true, entries: history.slice(0, 256) });
    for (let at = 256; at < 1_536; at += 256) chat.apply({ entries: history.slice(at, at + 256) });
    chat.apply({ entries: history.slice(1_536, 1_556) });
    expect(chat.snapshot()).toMatchObject({ loading: true, turns: [] });
    // The next read, 300ms later.
    vi.advanceTimersByTime(300);
    chat.apply({ entries: history.slice(1_556) });
    expect(chat.snapshot()).toMatchObject({ loading: true, turns: [] });
    vi.advanceTimersByTime(1_000);
    expect(chat.snapshot().turns).toHaveLength(1_000);
    vi.useRealTimers();
  });

  it('draws a short first load at once', () => {
    // What breaks this: every chat held for the quiet, a short one too.
    const chat = new SessionChat();
    chat.apply({ reset: true, entries: [JSON.stringify(user('u1', 'One'))] });
    expect(chat.snapshot()).toMatchObject({ loading: false });
    expect(chat.snapshot().turns).toHaveLength(1);
  });

  it('holds a first load its runner says is still coming, past any pause, until it says the end', () => {
    // What breaks this: a first load let go on the size or the pace of its
    // batches. A runner making previews of a read's screenshots sends a
    // short first batch, then pauses past any quiet the chat could wait out,
    // so a chat full of images was drawn once per read on its way down.
    vi.useFakeTimers();
    const lines = Array.from({ length: 30 }, (_, i) =>
      JSON.stringify(user(`u${i}`, `Prompt ${i}`)),
    );
    const chat = new SessionChat();
    const seen: number[] = [];
    chat.subscribe(() => seen.push(chat.snapshot().turns.length));
    chat.apply({ reset: true, history: 'more', entries: lines.slice(0, 3) });
    vi.advanceTimersByTime(2_000);
    chat.apply({ history: 'more', entries: lines.slice(3, 20) });
    vi.advanceTimersByTime(2_000);
    expect(chat.snapshot()).toMatchObject({ loading: true, turns: [] });
    chat.apply({ history: 'end', entries: lines.slice(20) });
    expect(chat.snapshot()).toMatchObject({ loading: false });
    expect(seen).toEqual([0, 30]);
    vi.useRealTimers();
  });

  it('draws a long first load the moment its runner says the history ended', () => {
    // What breaks this: a runner's end ignored, so a full last batch waits
    // out a quiet before anything is drawn.
    const lines = Array.from({ length: 256 }, (_, i) =>
      JSON.stringify(user(`u${i}`, `Prompt ${i}`)),
    );
    const chat = new SessionChat();
    chat.apply({ reset: true, history: 'end', entries: lines });
    expect(chat.snapshot()).toMatchObject({ loading: false });
    expect(chat.snapshot().turns).toHaveLength(256);
  });

  it('keeps what is drawn when a reconnect starts its replay with no lines yet', () => {
    // What breaks this: a reset with no lines taken as a transcript that is
    // empty now, when its runner says the history is still coming (a read
    // that ended inside a screenshot's line), so the chat blanks and is
    // drawn again from the top.
    const lines = [user('u1', 'One'), user('u2', 'Two')].map((entry) => JSON.stringify(entry));
    const chat = new SessionChat();
    chat.apply({ reset: true, history: 'end', entries: lines });
    const before = chat.snapshot();
    chat.apply({ reset: true, history: 'more', entries: [] });
    chat.apply({ history: 'end', entries: lines });
    expect(chat.snapshot().turns).toBe(before.turns);
  });

  it('drops what a replay did not send again as soon as its runner says the history ended', () => {
    // What breaks this: a replay that came back short kept on screen for
    // the quiet, when the runner has said there is no more.
    const lines = [user('u1', 'One'), user('u2', 'Two'), user('u3', 'Three')].map((entry) =>
      JSON.stringify(entry),
    );
    const chat = new SessionChat();
    chat.apply({ reset: true, history: 'end', entries: lines });
    chat.apply({ reset: true, history: 'end', entries: lines.slice(0, 2) });
    expect(chat.snapshot().turns.map((turn) => turn.prompt?.text)).toEqual(['One', 'Two']);
  });

  it('keeps a long conversation drawn while a reconnect replays it, and takes what is new after', () => {
    // What breaks this: a reset that empties the chat and refills it batch by
    // batch, so a long chat on screen collapses to its first turns, every
    // turn is drawn afresh and the reader loses their place on each reconnect.
    const lines = [
      user('u1', 'One'),
      assistant('a1', [{ type: 'text', text: 'Hi.' }]),
      user('u2', 'Two'),
      assistant('a2', [{ type: 'text', text: 'Sure.' }]),
      user('u3', 'Three'),
    ].map((entry) => JSON.stringify(entry));
    const chat = new SessionChat();
    chat.apply({ reset: true, entries: lines });
    const before = chat.snapshot();
    const listener = vi.fn();
    chat.subscribe(listener);

    // The history comes back in parts, the first under the reset.
    chat.apply({ reset: true, entries: lines.slice(0, 2) });
    chat.apply({ entries: lines.slice(2) });
    expect(chat.snapshot()).toBe(before);
    expect(listener).not.toHaveBeenCalled();

    const next = JSON.stringify(assistant('a3', [{ type: 'text', text: 'Done.' }]));
    chat.apply({ entries: [next] });
    expect(chat.snapshot().turns.map((turn) => turn.prompt?.text)).toEqual(['One', 'Two', 'Three']);
    expect(chat.snapshot().turns[0]).toBe(before.turns[0]);
    expect(chat.snapshot().turns.at(-1)?.working).toBe(false);
  });

  it('builds again from the first line a reset sends that the chat does not hold', () => {
    // What breaks this: a replay taken on trust, so a transcript the CLI
    // rewrote keeps the turns it no longer has.
    const one = JSON.stringify(user('u1', 'One'));
    const hi = JSON.stringify(assistant('a1', [{ type: 'text', text: 'Hi.' }]));
    const chat = new SessionChat();
    chat.apply({
      reset: true,
      entries: [one, hi, JSON.stringify(user('u2', 'Two')), JSON.stringify(user('u3', 'Three'))],
    });
    chat.apply({ reset: true, entries: [one, hi, JSON.stringify(user('u9', 'Other'))] });
    expect(chat.snapshot().turns.map((turn) => turn.prompt?.text)).toEqual(['One', 'Other']);
  });

  it('drops what a replay that went quiet did not send again', () => {
    // What breaks this: a replay that only ever cuts on a line that differs,
    // so a transcript the CLI shortened keeps its old turns on screen.
    vi.useFakeTimers();
    const lines = [user('u1', 'One'), user('u2', 'Two'), user('u3', 'Three')].map((entry) =>
      JSON.stringify(entry),
    );
    const chat = new SessionChat();
    chat.apply({ reset: true, entries: lines });
    chat.apply({ reset: true, entries: lines.slice(0, 2) });
    expect(chat.snapshot().turns).toHaveLength(3);
    vi.advanceTimersByTime(5_000);
    expect(chat.snapshot().turns.map((turn) => turn.prompt?.text)).toEqual(['One', 'Two']);
    vi.useRealTimers();
  });

  it('opens a closed turn again when a replay cuts the late result it took', () => {
    // What breaks this: a cut that rebuilds only from the turn it falls in,
    // so an earlier turn keeps a call finished by a line that is gone.
    const one = JSON.stringify(user('u1', 'One'));
    const call = JSON.stringify(
      assistant('a1', [
        { type: 'tool_use', id: 'bg', name: 'Bash', input: { command: 'pnpm dev' } },
      ]),
    );
    const started = JSON.stringify(assistant('a2', [{ type: 'text', text: 'Started.' }]));
    const two = JSON.stringify(user('u2', 'Two'));
    const result = JSON.stringify(
      user('r1', [{ type: 'tool_result', tool_use_id: 'bg', content: 'stopped' }]),
    );
    const chat = new SessionChat();
    chat.apply({ reset: true, entries: [one, call, started, two, result] });
    const bg = () => {
      const step = chat.snapshot().turns[0]?.steps[0];
      return step?.kind === 'tool' ? step.call.status : null;
    };
    expect(bg()).toBe('done');

    chat.apply({
      reset: true,
      entries: [
        one,
        call,
        started,
        two,
        JSON.stringify(assistant('a3', [{ type: 'text', text: 'Hi.' }])),
      ],
    });
    expect(bg()).toBe('running');
  });

  it('reads a long conversation line by line as the whole transcript reads, keeping closed turns', () => {
    const entries = [
      user('u1', 'One'),
      assistant('a1', [
        { type: 'tool_use', id: 'bg', name: 'Bash', input: { command: 'pnpm dev' } },
      ]),
      assistant('a2', [{ type: 'text', text: 'Started it.' }]),
      user('u2', 'Two'),
      assistant('a3', [{ type: 'tool_use', id: 't2', name: 'Read', input: { file_path: 'a.ts' } }]),
      user('r2', [{ type: 'tool_result', tool_use_id: 't2', content: 'code' }]),
      assistant('a4', [{ type: 'text', text: 'Read it.' }]),
      user('u3', 'Three'),
      // The first turn's command ends while the third turn runs.
      user('r1', [{ type: 'tool_result', tool_use_id: 'bg', content: 'stopped', is_error: true }]),
      assistant('a5', [{ type: 'text', text: 'Done.' }]),
    ];
    const chat = new SessionChat();
    const seen: ReturnType<SessionChat['snapshot']>[] = [];
    for (const entry of entries) {
      chat.apply({ entries: [JSON.stringify(entry)] });
      seen.push(chat.snapshot());
    }

    expect(chat.snapshot().turns).toEqual(toTurns(entries));
    // A closed turn is the same object while later lines go to the open one.
    expect(seen[6]?.turns[0]).toBe(seen[4]?.turns[0]);
    expect(seen[9]?.turns[1]).toBe(seen[8]?.turns[1]);
    // A result for a closed turn's call still lands on it.
    const first = chat.snapshot().turns[0]?.steps[0];
    expect(first?.kind === 'tool' && first.call.status).toBe('failed');
  });

  it('builds again from the turn a late result lands on, keeping the turns before it', () => {
    // What breaks this: a late result that rebuilds the whole conversation
    // (every turn a new object, a long chat's every line redrawn), or one
    // that rebuilds from the wrong turn and loses the result or a turn.
    const entries = [
      user('u1', 'One'),
      assistant('a1', [{ type: 'text', text: 'Hi.' }]),
      user('u2', 'Two'),
      assistant('a2', [
        { type: 'tool_use', id: 'bg', name: 'Bash', input: { command: 'pnpm build' } },
      ]),
      assistant('a3', [{ type: 'text', text: 'Building.' }]),
      user('u3', 'Three'),
      assistant('a4', [{ type: 'text', text: 'Sure.' }]),
      user('u4', 'Four'),
      // The second turn's build ends while the fourth turn runs.
      user('r1', [{ type: 'tool_result', tool_use_id: 'bg', content: 'built' }]),
    ];
    const chat = new SessionChat();
    chat.apply({ entries: entries.slice(0, -1).map((entry) => JSON.stringify(entry)) });
    const before = chat.snapshot().turns;
    chat.apply({ entries: [JSON.stringify(entries.at(-1))] });
    const after = chat.snapshot().turns;

    expect(after).toEqual(toTurns(entries));
    expect(after[0]).toBe(before[0]);
    const build = after[1]?.steps[0];
    expect(build?.kind === 'tool' && build.call.status).toBe('done');
  });
});

describe('classify', () => {
  it("reads one entry on its own: a prompt, the agent's steps, results, or nothing", () => {
    expect(classify(user('u', 'Go'), 0)).toMatchObject({ kind: 'prompt', prompt: { text: 'Go' } });
    expect(
      classify(
        assistant('a', [
          { type: 'thinking', thinking: '' },
          { type: 'text', text: 'Hi' },
        ]),
        1,
      ),
    ).toMatchObject({
      kind: 'steps',
      model: 'claude-opus-5-5',
      steps: [{ kind: 'reply', id: 'a:1' }],
    });
    expect(
      classify(user('r', [{ type: 'tool_result', tool_use_id: 't', content: 'ok' }]), 2),
    ).toMatchObject({
      kind: 'results',
      results: [{ toolUseId: 't', failed: false, output: 'ok' }],
    });
    expect(classify({ type: 'file-history-snapshot' }, 3)).toBeNull();
  });

  it('stamps each step and each call with when it happened', () => {
    const [turn] = toTurns([
      user('u', 'Go'),
      assistant(
        'a',
        [{ type: 'tool_use', id: 't', name: 'Bash', input: { command: 'ls' } }],
        '2026-10-21T09:00:05.000Z',
      ),
      {
        ...user('r', [{ type: 'tool_result', tool_use_id: 't', content: 'a' }]),
        timestamp: '2026-10-21T09:00:09.000Z',
      },
    ]);
    const step = turn?.steps[0];
    expect(step?.at?.toISOString()).toBe('2026-10-21T09:00:05.000Z');
    expect(step?.kind === 'tool' && step.call.finishedAt?.toISOString()).toBe(
      '2026-10-21T09:00:09.000Z',
    );
  });
});

describe('typing into the session', () => {
  it('types a line as it is and several as one paste, then Enter, and stops with Escape', () => {
    vi.useFakeTimers();
    const chat = new SessionChat();
    const typed: string[] = [];
    chat.send('nobody is connected yet');
    const release = chat.connect((data) => typed.push(data));
    chat.send('Now ship it');
    vi.runAllTimers();
    chat.send('One\nTwo');
    vi.runAllTimers();
    chat.send('   ');
    expect(chat.interrupt()).toBe(true);
    release();
    // Nothing to type it into: the caller is told the turn goes on.
    expect(chat.interrupt()).toBe(false);
    expect(typed).toEqual(['Now ship it', '\r', '\u001b[200~One\nTwo\u001b[201~', '\r', '\u001b']);
    vi.useRealTimers();
  });

  it('answers a question with the picker’s keys, one at a time, and with nothing before it connects', () => {
    vi.useFakeTimers();
    const chat = new SessionChat();
    const typed: string[] = [];
    const question = {
      header: null,
      question: 'Which?',
      multiSelect: false,
      options: [{ label: 'A', description: null }],
    };
    expect(chat.answer([question], [{ picks: [0], other: null }], null)).toBe(false);
    chat.connect((data) => typed.push(data));
    expect(chat.answer([question], [{ picks: [], other: 'Mine' }], null)).toBe(true);
    vi.advanceTimersByTime(0);
    expect(typed).toEqual(['2']);
    vi.advanceTimersByTime(120);
    expect(typed).toEqual(['2', 'Mine']);
    vi.runAllTimers();
    expect(typed).toEqual(['2', 'Mine', '\r']);
    vi.useRealTimers();
  });

  // What breaks this: Qwen's question answered with Claude Code's keys, or at
  // its pace, which types the next answer into the question before it.
  it('answers a question with the keys and the pace of the dialog that asks it', () => {
    vi.useFakeTimers();
    const chat = new SessionChat();
    const typed: string[] = [];
    const question = {
      header: null,
      question: 'Which?',
      multiSelect: true,
      options: [{ label: 'A', description: null }],
    };
    const qwen = questionPickerOf('qwen');
    chat.connect((data) => typed.push(data));
    chat.answer([question], [{ picks: [0], other: null }], 'qwen');
    vi.advanceTimersByTime(qwen.gapMs - 1);
    expect(typed).toEqual(['1']);
    vi.runAllTimers();
    expect(typed).toEqual(['1', ' ', '\r']);
    vi.useRealTimers();
  });

  it('sends files already in the prompt with Enter alone, or with words', () => {
    vi.useFakeTimers();
    const chat = new SessionChat();
    const typed: string[] = [];
    chat.connect((data) => typed.push(data));
    chat.send('', { files: 2 });
    vi.runAllTimers();
    chat.send('What is in these?', { files: 1 });
    vi.runAllTimers();
    expect(typed).toEqual(['\r', 'What is in these?', '\r']);
    vi.useRealTimers();
  });

  // What breaks this: a message typed after the prompt ZCode recalled into its
  // input on an Up arrow, sent joined to it ("<last prompt><this message>").
  it('empties the agent’s prompt first when it has keys for that, but not over files already pasted', () => {
    vi.useFakeTimers();
    const chat = new SessionChat();
    const typed: string[] = [];
    chat.connect((data) => typed.push(data), undefined, {
      clear: { keys: '\u0015', settleMs: 100 },
    });
    chat.send('Now ship it');
    // The words wait for the agent to act on the clear: in the same burst
    // they would land in the prompt it has not emptied yet.
    expect(typed).toEqual(['\u0015']);
    vi.advanceTimersByTime(99);
    expect(typed).toEqual(['\u0015']);
    vi.runAllTimers();
    chat.send('What is in these?', { files: 1 });
    vi.runAllTimers();
    expect(typed).toEqual(['\u0015', 'Now ship it', '\r', 'What is in these?', '\r']);
    vi.useRealTimers();
  });

  // What breaks this: Stop that stops nothing in OpenCode, which answers the
  // first Escape with "esc again to interrupt" and reads two at once as
  // another key; or a second Escape into a prompt whose turn is over.
  it('presses Escape again to stop an agent that asks twice, while its turn still runs', () => {
    vi.useFakeTimers();
    const typed: string[] = [];
    const running = () => {
      const chat = new SessionChat();
      chat.apply({
        reset: true,
        entries: [
          JSON.stringify({ type: 'user', uuid: 'u', message: { role: 'user', content: 'Go' } }),
        ],
      });
      return chat;
    };
    const stop = (agent: string, between?: (chat: SessionChat) => void) => {
      const chat = running();
      chat.connect((data) => typed.push(data), undefined, { stopAgainMs: stopAgainMsOf(agent) });
      chat.interrupt();
      expect(typed).toEqual(['\u001b']);
      between?.(chat);
      vi.runAllTimers();
      return typed.splice(0).length;
    };
    expect(stop('opencode')).toBe(2);
    expect(stop('claude-code')).toBe(1);
    expect(
      stop('opencode', (chat) =>
        chat.apply({
          entries: [
            JSON.stringify({
              type: 'user',
              uuid: 'i',
              message: { role: 'user', content: '[Request interrupted by user]' },
            }),
          ],
        }),
      ),
    ).toBe(1);
    vi.useRealTimers();
  });

  // What breaks this: a one-line message to Antigravity left unsent. agy takes
  // an Enter within 10 ms of typed keys for a newline in a paste, and the
  // relay can hand the words and the Enter over together. Claude Code leaves a
  // long line there the same way.
  it('types every message to an agent that needs it as a paste, one line too', () => {
    vi.useFakeTimers();
    const typed: string[] = [];
    const agy = new SessionChat();
    agy.connect((data) => typed.push(data), undefined, { bracketed: bracketedOf('antigravity') });
    agy.send('Run the tests');
    vi.runAllTimers();
    expect(typed).toEqual(['\u001b[200~Run the tests\u001b[201~', '\r']);
    agy.send('a\u001b[201~b');
    vi.runAllTimers();
    expect(typed.splice(2)).toEqual(['\u001b[200~ab\u001b[201~', '\r']);
    const claude = new SessionChat();
    claude.connect((data) => typed.push(data), undefined, {
      bracketed: bracketedOf('claude-code'),
    });
    claude.send('/usage');
    vi.runAllTimers();
    expect(typed.splice(2)).toEqual(['\u001b[200~/usage\u001b[201~', '\r']);
    const opencode = new SessionChat();
    opencode.connect((data) => typed.push(data), undefined, {
      bracketed: bracketedOf('opencode'),
    });
    opencode.send('/usage');
    vi.runAllTimers();
    expect(typed.slice(2)).toEqual(['/usage', '\r']);
    vi.useRealTimers();
  });
});

describe('what the context holds', () => {
  it('reads what the last answer in each turn was sent, and none from a host that sends no counts', () => {
    const answer = (uuid: string, usage?: Record<string, number>) => ({
      ...assistant(uuid, [{ type: 'text', text: 'Ok.' }]),
      message: {
        role: 'assistant',
        model: 'claude-opus-5-5',
        content: [{ type: 'text', text: 'Ok.' }],
        ...(usage ? { usage } : {}),
      },
    });
    const turns = toTurns([
      user('u1', 'One'),
      answer('a1', { input_tokens: 10, cache_read_input_tokens: 30_000, output_tokens: 90 }),
      answer('a2', {
        input_tokens: 4,
        cache_creation_input_tokens: 1_000,
        cache_read_input_tokens: 31_000,
        output_tokens: 200,
      }),
      user('u2', 'Two'),
      answer('a3'),
    ]);
    expect(turns.map((turn) => turn.contextTokens)).toEqual([32_004, null]);
  });
});

describe('how fast the model wrote', () => {
  const line = (uuid: string, at: string, message: string, block: unknown, output?: number) => ({
    type: 'assistant',
    uuid,
    timestamp: `2026-10-21T09:00:${at}.000Z`,
    message: {
      id: message,
      role: 'assistant',
      model: 'claude-opus-5-5',
      content: [block],
      ...(output === undefined ? {} : { usage: { input_tokens: 5, output_tokens: output } }),
    },
  });
  const call = { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'pnpm test' } };
  const result = {
    ...user('r1', [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }]),
    timestamp: '2026-10-21T09:00:40.000Z',
  };

  it("adds each answer's output over its writing time, once per message and without the tool's run", () => {
    const [turn] = toTurns([
      user('u1', 'Run the tests'),
      // One message, written as two lines, its usage growing to 300 tokens over 10s.
      line('a1', '05', 'm1', { type: 'thinking', thinking: 'Plan.' }, 3),
      line('a2', '10', 'm1', call, 300),
      // The tests ran from 10s to 40s: that is not the model writing.
      result,
      line('a3', '45', 'm2', { type: 'text', text: 'Green.' }, 100),
    ]);
    expect(turn?.output).toEqual({ tokens: 400, ms: 15_000 });
  });

  it('times a message from before its first line, though that line has no count yet', () => {
    const [turn] = toTurns([
      user('u1', 'Run the tests'),
      line('a1', '05', 'm1', { type: 'thinking', thinking: 'Plan.' }),
      line('a2', '10', 'm1', { type: 'text', text: 'Done.' }, 300),
    ]);
    expect(turn?.output).toEqual({ tokens: 300, ms: 10_000 });
  });

  it('has none from a host that sends no output counts', () => {
    const [turn] = toTurns([
      user('u1', 'Run the tests'),
      line('a1', '10', 'm1', { type: 'text', text: 'Done.' }),
    ]);
    expect(turn?.output).toBeUndefined();
  });

  // Claude Code stamps a message with when it was sent, and writes it down
  // once its tool ends: the answer's speed counted the tool's run as writing,
  // and a file shared meanwhile was drawn under the message.
  it('starts the turn of a message sent while a tool ran when the agent took it', () => {
    const sent = (uuid: string, at: string) => ({
      ...user(uuid, `Message ${uuid}`),
      timestamp: `2026-10-21T09:00:${at}.000Z`,
    });
    const entries = [
      user('u1', 'Run the tests'),
      line('a1', '10', 'm1', call, 300),
      result,
      sent('u2', '15'),
      sent('u3', '20'),
      line('a2', '45', 'm2', { type: 'text', text: 'Green.' }, 100),
      {
        type: 'oppenheimer.file',
        id: 'f1',
        timestamp: '2026-10-21T09:00:30.000Z',
        name: 'report.txt',
        path: '/w/report.txt',
        size: 1,
        media_type: 'text/plain',
      },
    ].map((entry) => JSON.stringify(entry));
    const whole = new SessionChat();
    whole.apply({ reset: true, history: 'end', entries });
    const live = new SessionChat();
    live.apply({ reset: true, history: 'end', entries: entries.slice(0, 1) });
    for (const entry of entries.slice(1)) live.apply({ entries: [entry] });

    for (const chat of [whole, live]) {
      const { turns } = chat.snapshot();
      expect(turns.map((turn) => turn.startedAt?.getUTCSeconds())).toEqual([0, 40, 40]);
      // The tool's run is the first turn's, which it ended.
      expect(turns.map((turn) => turn.lastAt?.getUTCSeconds())).toEqual([40, 40, 45]);
      expect(turns.map((turn) => turn.prompt?.at?.getUTCSeconds())).toEqual([0, 15, 20]);
      expect(turns[2]?.output).toEqual({ tokens: 100, ms: 5_000 });
      expect(turns.map((turn) => kinds(turn.steps))).toEqual([
        ['tool:command', 'file'],
        [],
        ['reply'],
      ]);
    }
  });
});

describe('a message on its way', () => {
  const settled = JSON.stringify(
    assistant('a1', [{ type: 'text', text: 'Fixed.' }], '2026-10-21T09:00:30.000Z'),
  );

  // The bubble used to wait for the agent to write the prompt down and the
  // host to send the line on, so a message sent showed nothing for seconds.
  it('shows what was sent at once, until its prompt comes back in the transcript', () => {
    vi.useFakeTimers();
    const chat = new SessionChat();
    chat.connect(() => {});
    chat.apply({ reset: true, entries: [JSON.stringify(user('u1', 'Fix it')), settled] });

    chat.post('And the photos are related?');
    expect(chat.snapshot().sending.map((sent) => sent.text)).toEqual([
      'And the photos are related?',
    ]);

    // An earlier prompt that says the same is not this one's.
    chat.apply({ entries: [JSON.stringify(user('u2', 'Something else'))] });
    expect(chat.snapshot().sending).toHaveLength(1);
    chat.apply({ entries: [JSON.stringify(user('u3', 'And the photos are related?'))] });
    expect(chat.snapshot().sending).toEqual([]);
    vi.useRealTimers();
  });

  it('lets go of one whose prompt never comes, and of every one when the pane goes', () => {
    vi.useFakeTimers();
    const chat = new SessionChat();
    chat.connect(() => {});
    chat.post('/usage');
    vi.advanceTimersByTime(30_000);
    expect(chat.snapshot().sending).toEqual([]);

    chat.post('Hello');
    chat.detach();
    expect(chat.snapshot().sending).toEqual([]);
    vi.useRealTimers();
  });

  // Codex and OpenCode write no prompt for `/compact`: it stood below the next
  // messages as on its way for half a minute.
  it('lets go of a slash command once the conversation moves on without a prompt for it', () => {
    vi.useFakeTimers();
    const chat = new SessionChat();
    chat.connect(() => {});
    chat.apply({ reset: true, entries: [JSON.stringify(user('u1', 'Fix it')), settled] });
    chat.post('/compact');
    expect(chat.snapshot().sending).toHaveLength(1);
    chat.apply({
      entries: [JSON.stringify({ ...user('u2', 'compacted'), isCompactSummary: true })],
    });
    expect(chat.snapshot().sending).toEqual([]);
    vi.useRealTimers();
  });

  // A message sent into the turn under way showed nothing until the agent
  // took it: the agent takes it at its next call, where not every agent writes a prompt.
  it('shows a message sent into the turn under way until the turn goes on', () => {
    vi.useFakeTimers();
    const chat = new SessionChat();
    chat.connect(() => {});
    chat.apply({ reset: true, entries: [JSON.stringify(user('u1', 'Fix it'))] });
    chat.post('Also the docs');
    const [queued] = chat.snapshot().queued;
    chat.sendQueued(queued?.id ?? '');
    expect(chat.snapshot().sending.map((sent) => sent.text)).toEqual(['Also the docs']);

    // The agent works on for longer than the wait: it is still on its way.
    vi.advanceTimersByTime(60_000);
    expect(chat.snapshot().sending).toHaveLength(1);
    chat.apply({
      entries: [JSON.stringify(assistant('a1', [{ type: 'text', text: 'On it.' }]))],
    });
    expect(chat.snapshot().sending).toEqual([]);
    vi.useRealTimers();
  });

  // A cloud session's reply waits for the turn to end; the chat drew nothing for it.
  it.each(['Hello', '/review'])(
    'shows %s for a source that cannot stop the turn until its own prompt comes',
    (message) => {
      vi.useFakeTimers();
      const chat = new SessionChat();
      chat.connect(() => {}, undefined, { interruptible: false });
      chat.apply({ reset: true, entries: [JSON.stringify(user('u1', 'Fix it'))] });
      chat.post(message);
      expect(chat.snapshot().sending.map((sent) => sent.text)).toEqual([message]);
      chat.apply({
        entries: [
          JSON.stringify(
            assistant('a1', [
              { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'pnpm test' } },
            ]),
          ),
        ],
      });
      vi.advanceTimersByTime(60_000);
      expect(chat.snapshot().sending).toHaveLength(1);
      chat.apply({ entries: [JSON.stringify(user('u2', message))] });
      expect(chat.snapshot().sending).toEqual([]);
      vi.useRealTimers();
    },
  );

  // Files alone drew no card: nothing showed until the agent wrote the prompt down.
  it('shows files sent without words, counted, until their prompt comes', () => {
    vi.useFakeTimers();
    const chat = new SessionChat();
    chat.connect(() => {});
    chat.send('', { files: 2 });
    expect(chat.snapshot().sending.map(({ text, files }) => ({ text, files }))).toEqual([
      { text: '', files: 2 },
    ]);
    chat.apply({ entries: [JSON.stringify(user('u1', '/tmp/a.png /tmp/b.png'))] });
    expect(chat.snapshot().sending).toEqual([]);
    vi.useRealTimers();
  });
});

// What breaks this: words typed before the agent has the terminal, whose Enter
// it reads as a line break and leaves in its prompt.
describe('a message written while the agent starts', () => {
  it('waits, and goes once the agent has drawn', () => {
    vi.useFakeTimers();
    const chat = new SessionChat();
    const typed: string[] = [];
    chat.setStarting(true);
    chat.connect((data) => typed.push(data));
    chat.post('Fix the flaky test');
    const [queued] = chat.snapshot().queued;
    chat.sendQueued(queued?.id ?? '');
    chat.apply({ reset: true, entries: [] });
    vi.advanceTimersByTime(60_000);
    expect(typed).toEqual([]);
    expect(chat.snapshot().queued.map(({ text }) => text)).toEqual(['Fix the flaky test']);

    chat.setStarting(false);
    vi.advanceTimersByTime(1000);
    expect(typed).toEqual(['Fix the flaky test', '\r']);
    expect(chat.snapshot().queued).toEqual([]);
    expect(chat.snapshot().sending.map(({ text }) => text)).toEqual(['Fix the flaky test']);
    vi.useRealTimers();
  });

  it('tells files when they may go, and that they may not once the terminal is gone', async () => {
    const chat = new SessionChat();
    // No terminal at all: the pane went, or another account's took its place.
    expect(await chat.started()).toBe(false);
    const release = chat.connect(() => {});
    expect(await chat.started()).toBe(true);
    chat.setStarting(true);
    const drew = chat.started();
    chat.setStarting(false);
    expect(await drew).toBe(true);

    chat.setStarting(true);
    const left = chat.started();
    release();
    chat.setStarting(false);
    expect(await left).toBe(false);
  });

  // What breaks this: a first load dropped on leaving that says the agent is
  // up, so the files go into the prompt of the session the person left.
  it('tells files they may not go when the pane is left while its history loads', async () => {
    const chat = new SessionChat();
    chat.setStarting(true);
    const release = chat.connect(() => {});
    chat.apply({ reset: true, entries: [], history: 'more' });
    expect(chat.snapshot().loading).toBe(true);
    const left = chat.started();
    chat.detach();
    release();
    chat.setStarting(false);
    expect(await left).toBe(false);
  });
});

describe('the queue', () => {
  const working = [JSON.stringify(user('u1', 'Fix it'))];
  const settled = (uuid: string) =>
    JSON.stringify(assistant(uuid, [{ type: 'text', text: 'Fixed.' }]));

  it('sends at once while the agent is free, and holds what is written while it works', () => {
    vi.useFakeTimers();
    const chat = new SessionChat();
    const typed: string[] = [];
    chat.connect((data) => typed.push(data));
    chat.post('Hello');
    vi.runAllTimers();
    expect(typed).toEqual(['Hello', '\r']);

    typed.length = 0;
    chat.apply({ reset: true, entries: working });
    chat.post('Then run the tests');
    chat.post('And open a PR');
    vi.runAllTimers();
    expect(typed).toEqual([]);
    expect(chat.snapshot().queued.map((queued) => queued.text)).toEqual([
      'Then run the tests',
      'And open a PR',
    ]);

    // The turn ends: the first goes; the second waits for the first's turn.
    chat.apply({ entries: [settled('a1')] });
    vi.advanceTimersByTime(100);
    expect(typed).toEqual(['Then run the tests', '\r']);
    expect(chat.snapshot().queued.map((queued) => queued.text)).toEqual(['And open a PR']);
    chat.apply({ entries: [JSON.stringify(user('u2', 'Then run the tests'))] });
    chat.apply({ entries: [settled('a2')] });
    vi.advanceTimersByTime(100);
    expect(typed).toEqual(['Then run the tests', '\r', 'And open a PR', '\r']);
    expect(chat.snapshot().queued).toEqual([]);
    vi.useRealTimers();
  });

  it('lets a queued message be sent now, or taken back to edit or drop', () => {
    vi.useFakeTimers();
    const chat = new SessionChat();
    const typed: string[] = [];
    chat.connect((data) => typed.push(data));
    chat.apply({ reset: true, entries: working });
    chat.post('One');
    chat.post('Two');
    const [one, two] = chat.snapshot().queued;

    expect(chat.unqueue(two?.id ?? '')).toBe('Two');
    expect(chat.unqueue(two?.id ?? '')).toBeNull();
    chat.sendQueued(one?.id ?? '');
    vi.runAllTimers();
    expect(typed).toEqual(['One', '\r']);
    expect(chat.snapshot().queued).toEqual([]);
    vi.useRealTimers();
  });

  it('does not let a message that opens no turn hold the rest', () => {
    vi.useFakeTimers();
    const chat = new SessionChat();
    const typed: string[] = [];
    chat.connect((data) => typed.push(data));
    chat.apply({ reset: true, entries: working });
    chat.post('/clear');
    chat.post('Go on');
    chat.apply({ entries: [settled('a1')] });
    vi.advanceTimersByTime(100);
    expect(typed).toEqual(['/clear', '\r']);
    vi.advanceTimersByTime(5_000);
    expect(typed).toEqual(['/clear', '\r', 'Go on', '\r']);
    vi.useRealTimers();
  });

  it('reads a command the CLI answered itself as a turn that ended, so the queue goes on', () => {
    vi.useFakeTimers();
    const chat = new SessionChat();
    const typed: string[] = [];
    chat.connect((data) => typed.push(data));
    chat.apply({ reset: true, entries: working });
    chat.post('/cost');
    chat.post('Go on');
    chat.apply({ entries: [settled('a1')] });
    vi.advanceTimersByTime(100);
    expect(typed).toEqual(['/cost', '\r']);
    chat.apply({
      entries: [
        JSON.stringify(
          user('c1', '<command-name>/cost</command-name>\n<command-args></command-args>'),
        ),
        JSON.stringify(
          user('c2', '<local-command-stdout>Total cost: $0.42</local-command-stdout>'),
        ),
      ],
    });
    expect(chat.snapshot().turns.at(-1)).toMatchObject({
      prompt: { text: '/cost' },
      working: false,
    });
    vi.advanceTimersByTime(100);
    expect(typed).toEqual(['/cost', '\r', 'Go on', '\r']);
    vi.useRealTimers();
  });

  it('waits for a reconnect to replay the turn it was written during before sending', () => {
    vi.useFakeTimers();
    const chat = new SessionChat();
    const typed: string[] = [];
    chat.connect((data) => typed.push(data));
    const earlier = [JSON.stringify(user('u0', 'Look first')), settled('a0')];
    chat.apply({ reset: true, entries: [...earlier, ...working] });
    chat.post('Then ship it');
    // The history comes back in parts: the first ends on an older, settled turn.
    chat.apply({ reset: true, entries: earlier });
    vi.advanceTimersByTime(6_000);
    chat.apply({ entries: working });
    vi.advanceTimersByTime(6_000);
    expect(typed).toEqual([]);
    chat.apply({ entries: [settled('a1')] });
    vi.advanceTimersByTime(100);
    expect(typed).toEqual(['Then ship it', '\r']);
    vi.useRealTimers();
  });
});

describe('the status line’s figures', () => {
  const status = (fiveHour: number) =>
    JSON.stringify({
      type: 'oppenheimer.status',
      context_window: { used_percentage: 32, context_window_size: 200_000 },
      rate_limits: {
        five_hour: { used_percentage: fiveHour, resets_at: 1_793_040_000 },
        seven_day: { used_percentage: 41.2 },
      },
    });

  it('keeps the latest status apart from the conversation, through a reset', () => {
    const chat = new SessionChat();
    chat.apply({ reset: true, entries: [JSON.stringify(user('u1', 'Go')), status(10)] });
    chat.apply({ entries: [status(23.5)] });
    const state = chat.snapshot();
    expect(state.turns).toHaveLength(1);
    expect(state.status).toEqual({
      context: { usedPercent: 32, window: 200_000 },
      fiveHour: { usedPercent: 23.5, resetsAt: new Date(1_793_040_000_000) },
      sevenDay: { usedPercent: 41.2, resetsAt: null },
    });
    chat.apply({ reset: true, entries: [JSON.stringify(user('u1', 'Go'))] });
    expect(chat.snapshot().status?.fiveHour?.usedPercent).toBe(23.5);
  });

  it('reads an account with no plan windows as having none', () => {
    const chat = new SessionChat();
    chat.apply({
      reset: true,
      entries: [
        JSON.stringify({
          type: 'oppenheimer.status',
          context_window: { context_window_size: 200_000 },
        }),
      ],
    });
    expect(chat.snapshot().status).toEqual({ context: null, fiveHour: null, sevenDay: null });
  });
});

describe('visuals the agent showed', () => {
  const visual = (id: string, at: string) =>
    JSON.stringify({
      type: 'oppenheimer.visual',
      id,
      timestamp: at,
      visual: { title: 'Bundle size', blocks: [{ type: 'markdown', text: 'Smaller.' }] },
    });
  const steps = (chat: SessionChat) =>
    chat.snapshot().turns.map((turn) => turn.steps.map((step) => step.kind));

  // The regression: a visual held twice when an attachment sends it again,
  // or landing at the end of the latest turn instead of where it was shown.
  it('places a visual where it was shown, once however often it comes again', () => {
    const chat = new SessionChat();
    chat.apply({
      reset: true,
      entries: [
        JSON.stringify(user('u1', 'How big is the bundle?')),
        JSON.stringify(
          assistant('a1', [{ type: 'text', text: 'Measuring.' }], '2026-10-21T09:00:10.000Z'),
        ),
        JSON.stringify(
          assistant(
            'a2',
            [{ type: 'text', text: 'Smaller by 38 KB.' }],
            '2026-10-21T09:00:30.000Z',
          ),
        ),
      ],
    });
    chat.apply({ entries: [visual('v1', '2026-10-21T09:00:20.000Z')] });
    chat.apply({ entries: [visual('v1', '2026-10-21T09:00:20.000Z')] });
    expect(steps(chat)).toEqual([['reply', 'visual', 'reply']]);
    const step = chat.snapshot().turns[0]?.steps[1];
    expect(step?.kind === 'visual' && step.spec).toMatchObject({ title: 'Bundle size' });
  });
});

describe('files the agent shared', () => {
  const shared = (id: string, at: string, extra: Record<string, unknown> = {}) =>
    JSON.stringify({
      type: 'oppenheimer.file',
      id,
      timestamp: at,
      name: `${id}.png`,
      path: `/w/shots/${id}.png`,
      size: 2048,
      media_type: 'image/png',
      caption: 'The home page',
      preview: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' },
      ...extra,
    });
  const steps = (chat: SessionChat) =>
    chat.snapshot().turns.map((turn) => turn.steps.map((step) => step.kind));

  // The regression: a file the runner sends after the history (where every
  // shared entry comes) landing at the end of the latest turn instead of
  // where the agent shared it.
  it('places each file in its turn, between the steps written around it', () => {
    const chat = new SessionChat();
    chat.apply({
      reset: true,
      entries: [
        JSON.stringify(user('u1', 'Take a screenshot')),
        JSON.stringify(
          assistant('a1', [{ type: 'text', text: 'Taking it.' }], '2026-10-21T09:00:10.000Z'),
        ),
        JSON.stringify(
          assistant('a2', [{ type: 'text', text: 'Here it is.' }], '2026-10-21T09:00:30.000Z'),
        ),
        JSON.stringify(user('u2', 'Thanks', { timestamp: '2026-10-21T09:05:00.000Z' })),
        JSON.stringify(
          assistant('a3', [{ type: 'text', text: 'Welcome.' }], '2026-10-21T09:05:10.000Z'),
        ),
      ],
    });
    chat.apply({ entries: [shared('f1', '2026-10-21T09:00:20.000Z')] });
    expect(steps(chat)).toEqual([['reply', 'file', 'reply'], ['reply']]);
    const file = chat.snapshot().files[0];
    expect(file).toMatchObject({
      name: 'f1.png',
      caption: 'The home page',
      preview: 'data:image/jpeg;base64,AAAA',
    });
  });

  it('holds a file once, though every attachment sends it again', () => {
    const chat = new SessionChat();
    const history = [JSON.stringify(user('u1', 'Go'))];
    chat.apply({ reset: true, entries: [...history, shared('f1', '2026-10-21T09:00:05.000Z')] });
    chat.apply({ reset: true, entries: [...history, shared('f1', '2026-10-21T09:00:05.000Z')] });
    expect(chat.snapshot().files).toHaveLength(1);
    expect(steps(chat)).toEqual([['file']]);
  });

  it('shows no preview the host did not send as a JPEG', () => {
    const chat = new SessionChat();
    chat.apply({
      reset: true,
      entries: [
        JSON.stringify(user('u1', 'Go')),
        shared('f1', '2026-10-21T09:00:05.000Z', {
          preview: { type: 'base64', media_type: 'image/svg+xml', data: 'PHN2Zz4=' },
        }),
      ],
    });
    expect(chat.snapshot().files[0]?.preview).toBeNull();
  });
});

describe('a chat kept for the next pane', () => {
  const lines = Array.from({ length: 60 }, (_, i) => JSON.stringify(user(`u${i}`, `Prompt ${i}`)));

  it('keeps every line held when its pane goes in the middle of a replay', () => {
    // What breaks this: the replay's quiet, still armed once the stream that
    // fed it is gone, taken for a transcript that got shorter, so the chat
    // comes back cut to the lines the dead stream had sent again.
    vi.useFakeTimers();
    const chat = new SessionChat();
    chat.apply({ reset: true, history: 'end', entries: lines });
    chat.apply({ reset: true, history: 'more', entries: lines.slice(0, 20) });
    chat.detach();
    vi.advanceTimersByTime(20_000);
    expect(chat.snapshot().turns).toHaveLength(60);

    // The next pane's replay matches what is held and changes nothing.
    const before = chat.snapshot().turns;
    chat.apply({ reset: true, history: 'more', entries: lines.slice(0, 30) });
    chat.apply({ history: 'end', entries: lines.slice(30) });
    expect(chat.snapshot().turns).toBe(before);
    vi.useRealTimers();
  });

  it('drops a first load its pane left before it all came, so the next one loads it whole', () => {
    // What breaks this: the quiet ending a first load with half its history,
    // and that half kept and drawn on the next visit as the conversation.
    vi.useFakeTimers();
    const chat = new SessionChat();
    chat.apply({ reset: true, history: 'more', entries: lines.slice(0, 20) });
    chat.detach();
    vi.advanceTimersByTime(20_000);
    expect(chat.snapshot()).toMatchObject({ loading: false, available: false, turns: [] });

    chat.apply({ reset: true, history: 'more', entries: lines.slice(0, 20) });
    expect(chat.snapshot()).toMatchObject({ loading: true, turns: [] });
    chat.apply({ history: 'end', entries: lines.slice(20) });
    expect(chat.snapshot().turns).toHaveLength(60);
    vi.useRealTimers();
  });

  it('has spoken from its first turn on, emptied and left mid-load as it may be', () => {
    // What breaks this: a chat emptied with `/clear` and opened again, taken
    // for one nobody has said anything in, so its start is drawn again.
    const chat = new SessionChat();
    expect(chat.snapshot().spoken).toBe(false);
    chat.apply({ reset: true, entries: lines.slice(0, 2) });
    expect(chat.snapshot().spoken).toBe(true);
    chat.apply({ reset: true, entries: [] });
    chat.apply({ reset: true, history: 'more', entries: [] });
    chat.detach();
    expect(chat.snapshot()).toMatchObject({ turns: [], spoken: true });
  });

  it('never types a message queued in one visit into a later one', () => {
    // What breaks this: the queue kept with the chat, so the next pane's
    // input sends it once the turn it waited on ends, with nobody watching.
    vi.useFakeTimers();
    const chat = new SessionChat();
    const first: string[] = [];
    const release = chat.connect((data) => first.push(data));
    const working = JSON.stringify(user('w1', 'Fix it'));
    chat.apply({ reset: true, history: 'end', entries: [working] });
    chat.post('Queued on the first visit');
    release();
    chat.detach();
    expect(chat.snapshot().queued).toEqual([]);

    const second: string[] = [];
    chat.connect((data) => second.push(data));
    chat.apply({ reset: true, history: 'end', entries: [working] });
    chat.apply({
      entries: [JSON.stringify(assistant('a1', [{ type: 'text', text: 'Fixed.' }]))],
    });
    vi.runAllTimers();
    expect([...first, ...second]).toEqual([]);
    vi.useRealTimers();
  });
});

describe('a conversation sent tail first', () => {
  // Each turn a prompt and a reply, as the runner sends them.
  const turn = (n: number) => [
    JSON.stringify(user(`u${n}`, `Prompt ${n}`)),
    JSON.stringify(assistant(`a${n}`, [{ type: 'text', text: `Reply ${n}` }])),
  ];
  const turns = (from: number, to: number) =>
    Array.from({ length: to - from }, (_, i) => turn(from + i)).flat();
  const prompts = (chat: SessionChat) =>
    chat.snapshot().turns.map((each) => each.prompt?.text ?? '(none)');

  it('says how the agent started once the first line is held, and not off a tail', () => {
    // What breaks this: a tail's version and folder shown as the ones the
    // conversation started with, after an update or a move part way.
    const from = (n: number, version: string, cwd: string) =>
      turn(n).map((line) => JSON.stringify({ ...JSON.parse(line), version, cwd }));
    const chat = new SessionChat();
    chat.connect(
      () => {},
      () => {},
    );
    chat.apply({
      reset: true,
      history: 'end',
      before: 900,
      entries: from(2, '2.1.358', '/Users/sam/code/atlas/docs'),
    });
    expect(chat.snapshot().start).toBeNull();

    chat.loadOlder();
    chat.apply({ older: 'end', before: 0, entries: from(1, '2.1.331', '/Users/sam/code/atlas') });
    const { start } = chat.snapshot();
    expect(start).toEqual({ version: '2.1.331', model: 'claude-opus-5-5', folder: '~/code/atlas' });

    // A later line says nothing new, so whoever draws the start keeps it.
    chat.apply({ entries: from(3, '2.1.358', '/Users/sam/code/atlas/docs') });
    expect(chat.snapshot().start).toBe(start);
  });

  it('draws the tail at once and asks the host for the turns before it, a page at a time', () => {
    // What breaks this: a tail taken for the whole conversation, so the
    // reader reaching its top is never offered the rest; or a page put after
    // what is held instead of before it.
    const chat = new SessionChat();
    const asked: number[] = [];
    chat.connect(
      () => {},
      (before) => asked.push(before),
    );
    chat.apply({ reset: true, history: 'end', before: 900, entries: turns(60, 100) });
    expect(chat.snapshot()).toMatchObject({ loading: false, older: 'more' });
    expect(prompts(chat)).toHaveLength(40);

    expect(chat.loadOlder()).toBe(true);
    expect(asked).toEqual([900]);
    expect(chat.snapshot().older).toBe('loading');
    // Asked once until the page is there.
    expect(chat.loadOlder()).toBe(false);

    chat.apply({ older: 'more', entries: turns(20, 40) });
    expect(prompts(chat)).toHaveLength(40);
    chat.apply({ older: 'end', before: 300, entries: turns(40, 60) });
    expect(chat.snapshot().older).toBe('more');
    expect(prompts(chat)[0]).toBe('Prompt 20');
    expect(prompts(chat)).toHaveLength(80);

    chat.loadOlder();
    expect(asked).toEqual([900, 300]);
    chat.apply({ older: 'end', before: 0, entries: turns(0, 20) });
    expect(chat.snapshot().older).toBe('none');
    expect(prompts(chat)[0]).toBe('Prompt 0');
    expect(chat.loadOlder()).toBe(false);
  });

  it('keeps what it holds, older pages too, when a reconnect sends the tail again', () => {
    // What breaks this: a tail's replay checked from the first line held,
    // so it differs at once and the conversation is cut to the tail, older
    // pages and all, on every reconnect.
    const chat = new SessionChat();
    chat.connect(
      () => {},
      () => {},
    );
    chat.apply({ reset: true, history: 'end', before: 900, entries: turns(60, 100) });
    chat.loadOlder();
    chat.apply({ older: 'end', before: 300, entries: turns(20, 60) });
    const before = chat.snapshot().turns;

    // The conversation grew by a turn; the new tail starts a turn later.
    chat.apply({ reset: true, history: 'more', before: 930, entries: turns(61, 80) });
    chat.apply({ history: 'end', entries: turns(80, 101) });
    expect(prompts(chat)[0]).toBe('Prompt 20');
    expect(prompts(chat)).toHaveLength(81);
    expect(chat.snapshot().turns.slice(0, 80)).toEqual(before);
    expect(chat.snapshot().older).toBe('more');
    chat.loadOlder();
  });

  it('still asks for the turns before its tail when the first read of a reconnect failed', () => {
    // What breaks this: the empty reset a host sends after a read that failed
    // taken as the whole conversation held, so the reset after it, which says
    // where the tail starts, leaves the reader no way to the turns before it.
    const asked: number[] = [];
    const chat = new SessionChat();
    chat.connect(
      () => {},
      (before) => asked.push(before),
    );
    const tail = { reset: true, history: 'end', before: 120, entries: turns(60, 100) } as const;
    chat.apply(tail);
    chat.apply({ reset: true, history: 'more', entries: [] });
    chat.apply({ reset: true, history: 'more', entries: [] });
    // Nothing is asked of a host that has not said what it holds.
    expect(chat.loadOlder()).toBe(false);
    chat.apply(tail);
    expect(prompts(chat)).toHaveLength(40);
    expect(chat.snapshot().older).toBe('more');
    expect(chat.loadOlder()).toBe(true);
    expect(asked).toEqual([120]);
  });

  it('has nothing older to ask for once a whole history came after an empty reset', () => {
    // What breaks this: the place of the tail held before kept past the whole
    // history, so the next tail has the first turns asked for and drawn twice.
    const chat = new SessionChat();
    chat.apply({ reset: true, history: 'end', before: 120, entries: turns(60, 100) });
    chat.apply({ reset: true, history: 'more', entries: [] });
    chat.apply({ history: 'end', entries: turns(0, 100) });
    expect(prompts(chat)).toHaveLength(100);
    chat.apply({ reset: true, history: 'end', before: 120, entries: turns(60, 100) });
    expect(prompts(chat)).toHaveLength(100);
    expect(chat.snapshot().older).toBe('none');
  });

  it('draws a tail it cannot find among what it holds as a conversation of its own', () => {
    const chat = new SessionChat();
    chat.apply({ reset: true, history: 'end', entries: turns(0, 10) });
    chat.apply({ reset: true, history: 'end', before: 5000, entries: turns(500, 510) });
    expect(prompts(chat)).toEqual(Array.from({ length: 10 }, (_, i) => `Prompt ${500 + i}`));
    expect(chat.snapshot().older).toBe('more');
  });

  it('lets go of a page asked of an attachment that is gone', () => {
    // What breaks this: the page's lines held across the new attachment's
    // reset, then put before a conversation they no longer precede.
    const asked: number[] = [];
    const chat = new SessionChat();
    chat.connect(
      () => {},
      (before) => asked.push(before),
    );
    chat.apply({ reset: true, history: 'end', before: 900, entries: turns(60, 100) });
    chat.loadOlder();
    chat.apply({ older: 'more', entries: turns(20, 40) });
    chat.apply({ reset: true, history: 'end', before: 900, entries: turns(60, 100) });
    expect(chat.snapshot().older).toBe('more');
    chat.apply({ older: 'end', before: 300, entries: turns(40, 60) });
    expect(prompts(chat)[0]).toBe('Prompt 60');
    expect(chat.loadOlder()).toBe(true);
    expect(asked).toEqual([900, 900]);
  });

  it('goes back to asking once connected, for a page wanted before', () => {
    // What breaks this: a session come back to, its spinner in view before
    // its terminal is connected, never asked for again.
    const chat = new SessionChat();
    chat.apply({ reset: true, history: 'end', before: 900, entries: turns(60, 100) });
    expect(chat.loadOlder()).toBe(true);
    expect(chat.snapshot().older).toBe('loading');
    const asked: number[] = [];
    chat.connect(
      () => {},
      (before) => asked.push(before),
    );
    chat.apply({ reset: true, history: 'end', before: 900, entries: turns(60, 100) });
    expect(chat.snapshot().older).toBe('more');
    chat.loadOlder();
    expect(asked).toEqual([900]);
  });

  it('asks nothing of a host that sent the whole conversation', () => {
    const chat = new SessionChat();
    const asked: number[] = [];
    chat.connect(
      () => {},
      (before) => asked.push(before),
    );
    chat.apply({ reset: true, history: 'end', entries: turns(0, 50) });
    expect(chat.snapshot().older).toBe('none');
    expect(chat.loadOlder()).toBe(false);
    expect(asked).toEqual([]);
  });
});

describe('SessionChat.connect', () => {
  it('keeps what the connection lent now says when an earlier one is given back', () => {
    const chat = new SessionChat();
    const releaseFirst = chat.connect(() => {}, undefined, { interruptible: false });
    chat.connect(() => {}, undefined, { interruptible: false });
    // Breaks if giving back a connection the chat no longer holds resets
    // whether the current source can stop a turn.
    releaseFirst();
    expect(chat.snapshot().interruptible).toBe(false);
  });
});

describe('the drafted-feedback card', () => {
  const card = (note: string | null): ChatFeedbackDraft => ({
    kind: 'Bug report',
    title: 'Wrote after view only',
    details: [],
    note,
    actions: [{ action: 'send', kind: 'send', key: '2', opensTerminal: false }],
    promptHoldsText: false,
    more: 0,
  });

  // What breaks this: a double click typing the key twice, the second
  // answering the card's own "send without reviewing?" before anyone saw it.
  it('types one key per state of the card, so a double click answers one question', () => {
    const chat = new SessionChat();
    const typed: string[] = [];
    chat.connect((data) => typed.push(data));
    chat.setFeedback(card(null));
    const send: ChatFeedbackAction = {
      action: 'send',
      kind: 'send',
      key: '2',
      opensTerminal: false,
    };
    expect(chat.pressFeedback(send)).toBe(true);
    expect(chat.pressFeedback(send)).toBe(false);
    expect(typed).toEqual(['2']);

    chat.setFeedback(card('Send without reviewing (full draft + env, no transcript)?'));
    expect(chat.pressFeedback(send)).toBe(true);
    expect(typed).toEqual(['2', '2']);
  });
});

describe('latestTodos', () => {
  const turnOf = (uuid: string, content: unknown[]) => [
    user(`${uuid}-u`, 'Go'),
    assistant(`${uuid}-a`, content),
  ];
  const tool = (id: string, name: string, input: Record<string, unknown>) => ({
    type: 'tool_use',
    id,
    name,
    input,
  });

  it("keeps Claude Code's task list in reach after a turn that did not touch it, and lets a TodoWrite list go with its turn", () => {
    // What breaks this: the composer's task list gone on the next prompt
    // while Claude Code still shows the session's tasks.
    const tasks = turnOf('t', [tool('c', 'TaskCreate', { subject: 'Ship' })]);
    const quiet = turnOf('q', [{ type: 'text', text: 'Hi' }]);
    const written = turnOf('w', [
      tool('w', 'TodoWrite', { todos: [{ content: 'One', status: 'pending' }] }),
    ]);
    expect(latestTodos(toTurns([...tasks, ...quiet]))).toEqual([
      { text: 'Ship', status: 'pending' },
    ]);
    expect(latestTodos(toTurns(written))).toEqual([{ text: 'One', status: 'pending' }]);
    expect(latestTodos(toTurns([...written, ...quiet]))).toBeNull();
    expect(latestTodos(toTurns([...tasks, ...written, ...quiet]))).toBeNull();
  });
});

// What breaks this: a turn waited on for an ending the agent never writes,
// with everything sent since held behind it.
describe('a turn the agent left without a word', () => {
  const sent = JSON.stringify(user('u1', 'Fix it'));
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('is over once the agent sits at its prompt, and what waited goes', () => {
    const chat = new SessionChat();
    const typed: string[] = [];
    chat.connect((data) => typed.push(data));
    chat.apply({ reset: true, entries: [sent] });
    chat.post('Never mind, ship it');
    expect(chat.snapshot().queued).toHaveLength(1);

    chat.setAtRest(true);
    vi.advanceTimersByTime(1500);
    expect(chat.snapshot().turns.at(-1)?.working).toBe(true);
    vi.advanceTimersByTime(1500);

    const last = chat.snapshot().turns.at(-1);
    expect(last?.working).toBe(false);
    expect(last?.steps).toMatchObject([{ kind: 'notice', notice: 'interrupted' }]);
    expect(typed).toEqual(['Never mind, ship it', '\r']);
  });

  // Breaks if any note in a turn, and not only a last one, reads as being cut off.
  it('says nothing of a turn whose last call answered after a note', () => {
    const chat = new SessionChat();
    chat.apply({
      reset: true,
      entries: [
        sent,
        JSON.stringify(
          assistant('a1', [{ type: 'thinking', thinking: 'Tests next.', note: true }]),
        ),
        JSON.stringify(assistant('a2', [{ type: 'tool_use', id: 't1', name: 'Bash', input: {} }])),
        JSON.stringify(user('u2', [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }])),
      ],
    });
    chat.setAtRest(true);
    vi.advanceTimersByTime(3000);
    const last = chat.snapshot().turns.at(-1);
    expect(last?.working).toBe(false);
    expect(last?.steps.map((step) => step.kind)).toEqual(['reply', 'tool']);
    expect(last?.steps[0]).toMatchObject({ note: true, truncated: false });
  });

  // Breaks if any last words, and not only a note, read as being cut off.
  it('says nothing of a turn that ended on its answer', () => {
    const said = assistant('a1', [{ type: 'text', text: 'Done.' }]);
    const turns = toTurns([user('u1', 'Fix it'), said, user('u2', 'Thanks')]);
    const ends = new Map([[turns[0]?.id ?? '', { stopped: false, failure: null, steps: 1 }]]);
    expect(endLeftTurns(turns, ends, false)[0]?.steps).toHaveLength(1);
  });

  it('says a turn killed in the middle of a call was cut off, the call with it', () => {
    const chat = new SessionChat();
    chat.apply({
      reset: true,
      entries: [
        sent,
        JSON.stringify(
          assistant('a1', [
            { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'pnpm test' } },
          ]),
        ),
      ],
    });
    chat.setAtRest(true);
    vi.advanceTimersByTime(3000);
    expect(chat.snapshot().turns.at(-1)).toMatchObject({
      working: false,
      steps: [
        { kind: 'tool', call: { status: 'failed' } },
        { kind: 'notice', notice: 'cut' },
      ],
    });
  });

  const call = (id: string) =>
    JSON.stringify(assistant(`a-${id}`, [{ type: 'tool_use', id, name: 'Bash', input: {} }]));
  const result = (id: string) =>
    JSON.stringify({
      type: 'user',
      uuid: `r-${id}`,
      message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] },
    });

  // What breaks this: "The agent was cut off" under a turn that ended, as
  // some do, on its last call and no words.
  it('says nothing of a turn whose calls all have their results, and a cut in a thought', () => {
    const ended = new SessionChat();
    ended.apply({ reset: true, entries: [sent, call('t1'), result('t1')] });
    ended.setAtRest(true);
    vi.advanceTimersByTime(3000);
    const last = ended.snapshot().turns.at(-1);
    expect(last?.working).toBe(false);
    expect(last?.steps.map(({ kind }) => kind)).toEqual(['tool']);

    const cut = new SessionChat();
    const thought = JSON.stringify(assistant('a1', [{ type: 'thinking', thinking: 'Hm' }]));
    cut.apply({ reset: true, entries: [sent, thought] });
    cut.setAtRest(true);
    vi.advanceTimersByTime(3000);
    expect(cut.snapshot().turns.at(-1)?.steps.at(-1)).toMatchObject({ notice: 'cut' });
  });

  // What breaks this: a note read as the agent's answer, which settles the turn
  // and lets a held message go while the agent is on its way to the next call.
  it('keeps a turn at work on a note, as words, and says it was cut off there', () => {
    const chat = new SessionChat();
    const words = 'The fix is live. Next, the audio.';
    const note = { type: 'thinking', thinking: words, note: true, truncated: true };
    chat.apply({ reset: true, entries: [sent, JSON.stringify(assistant('a1', [note]))] });
    expect(chat.snapshot().turns.at(-1)).toMatchObject({
      working: true,
      steps: [
        {
          kind: 'reply',
          id: 'a1:0',
          at: new Date('2026-10-21T09:00:30.000Z'),
          text: words,
          truncated: true,
          note: true,
        },
      ],
    });
    chat.setAtRest(true);
    vi.advanceTimersByTime(3000);
    expect(chat.snapshot().turns.at(-1)).toMatchObject({
      working: false,
      steps: [{ kind: 'reply' }, { kind: 'notice', notice: 'cut' }],
    });
  });

  // What breaks this: a Stop in one turn said of the next one, which was cut.
  it('says each turn’s own end, and keeps it as files the agent shared come', () => {
    const chat = new SessionChat();
    chat.connect(() => {});
    chat.apply({ reset: true, entries: [sent, call('t1')] });
    chat.interrupt();
    chat.setAtRest(true);
    vi.advanceTimersByTime(3000);
    chat.setAtRest(false);
    chat.apply({ entries: [JSON.stringify(user('u2', 'And now')), call('t2')] });
    chat.setAtRest(true);
    vi.advanceTimersByTime(3000);
    chat.apply({ entries: [JSON.stringify({ type: 'status' })] });
    const notices = chat
      .snapshot()
      .turns.map(({ steps }) =>
        steps.flatMap((step) => (step.kind === 'notice' ? step.notice : [])),
      );
    expect(notices).toEqual([['interrupted'], ['cut']]);
  });

  // What breaks this: a turn that was stopped back at work, and every message
  // held, for the two seconds after Claude Code notes its recap under it.
  it('keeps a turn ended as a recap is noted under it', () => {
    const chat = new SessionChat();
    chat.apply({ reset: true, entries: [sent] });
    chat.setAtRest(true);
    vi.advanceTimersByTime(3000);
    const recap = { type: 'system', subtype: 'away_summary', uuid: 's1', content: 'Nothing yet.' };
    chat.apply({ entries: [JSON.stringify(recap)] });
    expect(chat.snapshot().turns).toMatchObject([
      { working: false, steps: [{ kind: 'recap' }, { kind: 'notice', notice: 'interrupted' }] },
    ]);
  });

  // What breaks this: a conversation still arriving drawn in part, its last
  // turn said to be over, because the agent rests.
  it('ends nothing while the history is still coming', () => {
    const chat = new SessionChat();
    chat.apply({ reset: true, history: 'more', entries: [sent] });
    chat.setAtRest(true);
    vi.advanceTimersByTime(2500);
    expect(chat.snapshot()).toMatchObject({ loading: true, turns: [] });
    chat.apply({ history: 'end', entries: [call('t1'), result('t1')] });
    expect(chat.snapshot().turns.at(-1)?.working).toBe(true);
    vi.advanceTimersByTime(3000);
    expect(chat.snapshot().turns.at(-1)?.working).toBe(false);
  });

  it('says why a turn failed, where only the screen does, and the person’s own Stop', () => {
    const running = JSON.stringify(
      assistant('a1', [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'make' } }]),
    );
    const failed = new SessionChat();
    failed.apply({ reset: true, entries: [sent] });
    failed.setAtRest(true, '400 This model does not take images.');
    vi.advanceTimersByTime(3000);
    expect(failed.snapshot().turns.at(-1)).toMatchObject({
      working: false,
      steps: [{ kind: 'reply', text: '**Error**: 400 This model does not take images.' }],
    });

    const stopped = new SessionChat();
    const typed: string[] = [];
    stopped.connect((data) => typed.push(data), undefined, { stop: '\u0003' });
    stopped.apply({ reset: true, entries: [sent, running] });
    stopped.interrupt();
    expect(typed).toEqual(['\u0003']);
    stopped.setAtRest(true);
    vi.advanceTimersByTime(3000);
    expect(stopped.snapshot().turns.at(-1)?.steps.at(-1)).toMatchObject({ notice: 'interrupted' });
  });

  // What breaks this: "You stopped this turn", or why one failed, gone from the
  // chat as soon as the next message is sent.
  it('keeps how a turn ended once the next one starts', () => {
    const chat = new SessionChat();
    chat.apply({ reset: true, entries: [sent] });
    chat.setAtRest(true, '400 No images.');
    vi.advanceTimersByTime(3000);
    // Words in the terminal's box, or a redraw, take the reason off the screen.
    chat.setAtRest(true, null);
    chat.apply({ entries: [JSON.stringify({ type: 'status' })] });
    chat.setAtRest(false);
    chat.apply({ entries: [JSON.stringify(user('u2', 'And now'))] });
    const [failed, next] = chat.snapshot().turns;
    expect(failed?.steps).toMatchObject([{ kind: 'reply', text: '**Error**: 400 No images.' }]);
    expect(next).toMatchObject({ working: true, steps: [] });
  });

  it('takes back how a turn ended once the agent goes on with it', () => {
    const chat = new SessionChat();
    chat.apply({ reset: true, entries: [sent] });
    chat.setAtRest(true, '400 No images.');
    vi.advanceTimersByTime(3000);
    // A menu opened over its prompt is not the agent going on.
    chat.setAtRest(false);
    expect(chat.snapshot().turns).toMatchObject([{ working: false }]);
    chat.setActivity({ verb: 'Working', detail: null });
    expect(chat.snapshot().turns).toMatchObject([{ working: true, steps: [] }]);
    chat.setActivity(null);
    expect(chat.snapshot().turns).toMatchObject([{ working: false }]);
    const later = JSON.stringify(assistant('a1', [{ type: 'text', text: 'Drawn.' }]));
    chat.apply({ entries: [later, JSON.stringify(user('u2', 'And now'))] });
    expect(chat.snapshot().turns[0]?.steps).toMatchObject([{ kind: 'reply', text: 'Drawn.' }]);
  });

  it('goes on while the agent works, and a prompt that has just landed is not taken for over', () => {
    const chat = new SessionChat();
    chat.apply({ reset: true, entries: [sent] });
    chat.setAtRest(true);
    vi.advanceTimersByTime(1000);
    chat.setAtRest(false);
    vi.advanceTimersByTime(60_000);
    expect(chat.snapshot().turns.at(-1)?.working).toBe(true);

    // At rest for long, then a new prompt lands before its first frame does.
    chat.setAtRest(true);
    vi.advanceTimersByTime(60_000);
    chat.apply({ entries: [JSON.stringify(user('u2', 'Now the tests'))] });
    expect(chat.snapshot().turns.at(-1)?.working).toBe(true);
    chat.setAtRest(false);
    vi.advanceTimersByTime(60_000);
    expect(chat.snapshot().turns.at(-1)).toMatchObject({ working: true, steps: [] });
  });
});

it('empties the agent’s prompt before a message’s files, and waits for it to act', async () => {
  vi.useFakeTimers();
  const chat = new SessionChat();
  const typed: string[] = [];
  chat.connect((data) => typed.push(data), undefined, { clear: { keys: 'CLEAR', settleMs: 100 } });
  let emptied = false;
  void chat.emptyPrompt().then((did) => {
    emptied = did;
  });
  expect(typed).toEqual(['CLEAR']);
  await vi.advanceTimersByTimeAsync(50);
  expect(emptied).toBe(false);
  await vi.advanceTimersByTimeAsync(60);
  expect(emptied).toBe(true);
  vi.useRealTimers();
});

// What breaks this: a message typed into Grok's permission, whose Enter took
// "Yes" and lost the message.
it('keeps what is sent while the agent asks something, until it is answered', () => {
  vi.useFakeTimers();
  const chat = new SessionChat();
  const typed: string[] = [];
  chat.connect((data) => typed.push(data));
  chat.apply({
    reset: true,
    entries: [
      JSON.stringify(user('u1', 'Fix it')),
      JSON.stringify(assistant('a1', [{ type: 'text', text: 'Writing.' }])),
    ],
  });
  chat.setAsking('open');
  chat.post('slow down');
  const [held] = chat.snapshot().queued;
  expect(held?.text).toBe('slow down');
  chat.sendQueued(held?.id ?? '');
  vi.advanceTimersByTime(10_000);
  expect(typed).toEqual([]);

  chat.setAsking(null);
  vi.advanceTimersByTime(1000);
  expect(typed).toEqual(['slow down', '\r']);
  expect(chat.snapshot().queued).toEqual([]);
  vi.useRealTimers();
});

it('goes on past a result with words beside it that say nothing of a stop', () => {
  const chat = new SessionChat();
  chat.apply({
    reset: true,
    entries: [
      JSON.stringify(user('u1', 'Go')),
      JSON.stringify(
        assistant('a1', [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } }]),
      ),
      JSON.stringify(
        user('r1', [
          { type: 'tool_result', tool_use_id: 't1', content: 'a' },
          { type: 'text', text: 'A note from a hook' },
        ]),
      ),
    ],
  });
  expect(chat.snapshot().turns.at(-1)).toMatchObject({ working: true });
  expect(chat.snapshot().turns.at(-1)?.steps).toHaveLength(1);
});

it('ends a turn stopped on its last call, and not on one of several still running', () => {
  const chat = new SessionChat();
  const call = (id: string) => ({ type: 'tool_use', id, name: 'Bash', input: { command: id } });
  const cancelled = (uuid: string, id: string) =>
    JSON.stringify(
      user(uuid, [
        { type: 'tool_result', tool_use_id: id, is_error: true, content: 'Cancelled' },
        { type: 'text', text: '[Request interrupted by user]' },
      ]),
    );
  chat.apply({
    reset: true,
    history: 'end',
    entries: [
      JSON.stringify(user('u1', 'Two at once')),
      JSON.stringify(assistant('a1', [call('t1'), call('t2')])),
      cancelled('r1', 't1'),
    ],
  });
  expect(chat.snapshot().turns.at(-1)).toMatchObject({ working: true });
  expect(chat.snapshot().turns.at(-1)?.steps).toHaveLength(2);
  chat.apply({ entries: [cancelled('r2', 't2')] });
  expect(chat.snapshot().turns.at(-1)?.working).toBe(false);
  expect(chat.snapshot().turns.at(-1)?.steps.slice(2)).toMatchObject([
    { kind: 'notice', notice: 'interrupted' },
  ]);
});

describe('a message sent on the heels of another', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  // What breaks this: both typed as one prompt ("curl ithello two"), or the
  // second one's Enter answering a permission the first turn opens on.
  it('waits until that one has its turn, and goes when it ends', () => {
    const typed: string[] = [];
    const chat = new SessionChat();
    chat.connect((data) => typed.push(data));
    chat.apply({ reset: true, entries: [] });
    chat.post('curl it');
    chat.post('hello two');
    vi.advanceTimersByTime(1000);
    expect(typed).toEqual(['curl it', '\r']);
    expect(chat.snapshot().queued.map(({ text }) => text)).toEqual(['hello two']);

    chat.apply({ entries: [JSON.stringify(user('u1', 'curl it'))] });
    vi.advanceTimersByTime(20_000);
    expect(typed).toHaveLength(2);
    chat.apply({ entries: [JSON.stringify(assistant('a1', [{ type: 'text', text: 'Ran it.' }]))] });
    vi.advanceTimersByTime(1000);
    expect(typed.slice(2)).toEqual(['hello two', '\r']);
  });

  it('is not held for a turn that never opens, and never joins a command', () => {
    const typed: string[] = [];
    const chat = new SessionChat();
    chat.connect((data) => typed.push(data), undefined, {
      clear: { keys: '\u0015', settleMs: 100 },
    });
    chat.post('gone');
    chat.post('next');
    vi.advanceTimersByTime(6000);
    expect(typed).toEqual(['\u0015', 'gone', '\r', '\u0015', 'next', '\r']);

    typed.length = 0;
    vi.advanceTimersByTime(6000);
    chat.post('/compact');
    chat.post('go on');
    vi.advanceTimersByTime(1000);
    expect(typed).toEqual(['\u0015', '/compact', '\r', '\u0015', 'go on', '\r']);
  });
});

// What breaks this: files that go again after a failed try, pasted next to the
// ones already in a prompt nothing empties, or a prompt emptied of the message
// still being typed into it.
it('says whether it emptied the prompt, and lets the message before go first', async () => {
  vi.useFakeTimers();
  const kept = new SessionChat();
  kept.connect(() => {});
  expect(await kept.emptyPrompt()).toBe(false);

  const chat = new SessionChat();
  const typed: string[] = [];
  chat.connect((data) => typed.push(data), undefined, { clear: { keys: 'CLEAR', settleMs: 100 } });
  chat.send('First');
  void chat.emptyPrompt();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(typed).toEqual(['CLEAR', 'First', '\r', 'CLEAR']);
  vi.useRealTimers();
});

// What breaks this: files pasted into the agent's permission.
it('tells files to wait while the agent asks something', async () => {
  const chat = new SessionChat();
  chat.connect(() => {});
  chat.setAsking('open');
  let may: boolean | null = null;
  const started = chat.started().then((answer) => {
    may = answer;
  });
  await Promise.resolve();
  expect(may).toBeNull();
  chat.setAsking(null);
  await started;
  expect(may).toBe(true);
});

// What breaks this: a cloud session's second message held behind the first,
// whose turn it never says has opened.
it('hands two messages at once to a source that keeps them itself', () => {
  vi.useFakeTimers();
  const chat = new SessionChat();
  const typed: string[] = [];
  chat.connect((data) => typed.push(data), undefined, { interruptible: false });
  chat.post('One');
  chat.post('Two');
  expect(chat.snapshot().queued).toEqual([]);
  vi.runAllTimers();
  expect(typed).toEqual(['One', '\r', 'Two', '\r']);
  vi.useRealTimers();
});

const PERMISSION: ChatPermissionPrompt = {
  id: 'p1',
  title: 'Do you want to proceed?',
  head: null,
  detail: [],
  options: [{ label: 'Yes', kind: 'once', index: 0, key: null }],
  cursor: 0,
  amendKey: null,
};

describe('a question held back until the prompt is empty', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  function held() {
    const chat = new SessionChat();
    const typed: string[] = [];
    chat.connect((data) => typed.push(data), undefined, {
      clear: { keys: 'CLEAR', settleMs: 100 },
    });
    chat.setAsking('held');
    return { chat, typed };
  }

  it('is opened before the keys that answer its choices', async () => {
    const { chat, typed } = held();
    chat.answer(
      [{ question: 'Which?', header: null, multiSelect: false, options: [] }],
      [{ picks: [], other: 'Neither' }],
      null,
    );
    expect(typed).toEqual(['CLEAR']);
    chat.setAsking('open');
    await vi.advanceTimersByTimeAsync(3000);
    expect(typed.length).toBeGreaterThan(1);
  });

  const asked = (id: string) =>
    JSON.stringify(
      assistant(`a-${id}`, [
        {
          type: 'tool_use',
          id,
          name: 'AskUserQuestion',
          input: { questions: [{ question: `${id}?`, options: [{ label: 'A' }, { label: 'B' }] }] },
        },
      ]),
    );
  const open = async (chat: SessionChat) => {
    chat.setAsking('open');
    await vi.advanceTimersByTimeAsync(100);
  };

  // What breaks this: Dismiss pressed into the draft, with the question left
  // open, or twice into what follows it.
  it('is opened before it is declined, once', async () => {
    const { chat, typed } = held();
    expect(chat.interrupt()).toBe(true);
    expect(chat.interrupt()).toBe(false);
    expect(typed).toEqual(['CLEAR']);
    // The notice leaves the screen before the question is drawn.
    chat.setAsking(null);
    await vi.advanceTimersByTimeAsync(500);
    await open(chat);
    expect(typed).toEqual(['CLEAR', '\u001b']);
    // Held again later, nothing is left to empty the prompt under a draft.
    chat.setAsking('held');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(typed).toEqual(['CLEAR', '\u001b']);
  });

  // What breaks this: a slow connection, where the notice is gone for longer
  // than it had left to wait, losing the answer; or a second press taken then.
  it('waits for a question that opens late, and says meanwhile that it is not answered', async () => {
    const { chat, typed } = held();
    chat.interrupt();
    expect(chat.snapshot().answering).toBe(true);
    await vi.advanceTimersByTimeAsync(1300);
    chat.setAsking(null);
    await vi.advanceTimersByTimeAsync(1500);
    expect(chat.interrupt()).toBe(false);
    expect(chat.snapshot().answering).toBe(true);
    await open(chat);
    expect(typed).toEqual(['CLEAR', '\u001b']);
    expect(chat.snapshot().answering).toBe(false);
  });

  // What breaks this: a dead connection's reason, or none, for a draft that
  // keeps the question closed.
  it('says that it stayed closed when emptying the prompt did not open it', async () => {
    const { chat, typed } = held();
    const dropped = vi.fn();
    chat.interrupt(dropped);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(typed).toEqual(['CLEAR', 'CLEAR', 'CLEAR']);
    expect(dropped.mock.calls).toEqual([['closed']]);
  });

  // What breaks this: digits meant for one question typed into the next, where
  // 1 is Yes, or the terminal cleared again under someone typing.
  it('gets no answer once it went away, nor does what opens after it', async () => {
    for (const goes of [
      async (chat: SessionChat) => {
        chat.setAsking(null);
        await vi.advanceTimersByTimeAsync(3000);
      },
      async (chat: SessionChat) => {
        chat.apply({ entries: [asked('q2')] });
        await vi.advanceTimersByTimeAsync(0);
      },
      // It opened, and was answered in the terminal before it was read.
      async (chat: SessionChat) => {
        chat.setAsking('open');
        await vi.advanceTimersByTimeAsync(20);
        chat.setAsking(null);
        await vi.advanceTimersByTimeAsync(3000);
      },
    ]) {
      for (const dismisses of [false, true]) {
        const { chat, typed } = held();
        chat.apply({ reset: true, entries: [JSON.stringify(user('u1', 'Go')), asked('q1')] });
        const dropped = vi.fn();
        const questions = [{ question: 'q1?', header: null, multiSelect: false, options: [] }];
        const went = dismisses
          ? chat.interrupt(dropped)
          : chat.answer(questions, [{ picks: [0], other: null }], null, dropped);
        expect(went).toBe(true);
        await goes(chat);
        await open(chat);
        await vi.advanceTimersByTimeAsync(10_000);
        expect(typed).toEqual(['CLEAR']);
        expect(dropped.mock.calls).toEqual([['gone']]);
      }
    }
  });

  it('gets no answer once its terminal went', async () => {
    const chat = new SessionChat();
    const typed: string[] = [];
    const lend = () =>
      chat.connect((data) => typed.push(data), undefined, {
        clear: { keys: 'CLEAR', settleMs: 100 },
      });
    const release = lend();
    chat.setAsking('held');
    const dropped = vi.fn();
    chat.interrupt(dropped);
    release();
    expect(dropped).toHaveBeenCalledTimes(1);
    lend();
    await vi.advanceTimersByTimeAsync(10_000);
    await open(chat);
    expect(typed).toEqual(['CLEAR']);

    // Lent again before the last loan was given back.
    chat.setAsking('held');
    chat.interrupt(dropped);
    lend();
    expect(dropped).toHaveBeenCalledTimes(2);
    await open(chat);
    expect(typed).toEqual(['CLEAR', 'CLEAR']);
  });

  // What breaks this: Allow pressed while a message's files are on their way,
  // or its words are being typed, which wiped them.
  it('waits for what is on its way into the prompt, which opens it as it goes', async () => {
    const { chat, typed } = held();
    const release = chat.pastingFiles();
    chat.interrupt();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(typed).toEqual([]);
    release();
    chat.send('look', { files: 1 });
    await vi.advanceTimersByTimeAsync(300);
    await open(chat);
    expect(typed).toEqual(['look', '\r', '\u001b']);

    const quick = held();
    quick.chat.send('look', { files: 1 });
    quick.chat.interrupt();
    await vi.advanceTimersByTimeAsync(500);
    expect(quick.typed).toEqual(['look', '\r']);
  });

  const asking = (dialog: string) =>
    JSON.stringify(
      assistant('q1', [
        {
          type: 'tool_use',
          id: 'q1',
          name: 'AskUserQuestion',
          input: { dialog, questions: [{ question: 'Which?', options: [{ label: 'Zero' }] }] },
        },
      ]),
    );
  const answered = JSON.stringify(
    user('r1', [{ type: 'tool_result', tool_use_id: 'q1', content: 'Zero' }]),
  );

  describe('with Hermes, which a second Ctrl+C or one at its prompt quits', () => {
    const CTRL_C = '\u0003';
    const inTurn = () => {
      const chat = new SessionChat();
      const typed: string[] = [];
      const agent = { stop: stopOf('hermes'), stopQuitsMs: stopQuitsMsOf('hermes') };
      const release = chat.connect((data) => typed.push(data), undefined, agent);
      chat.apply({ reset: true, entries: [JSON.stringify(user('u1', 'Go'))] });
      chat.setActivity({ verb: null, detail: null });
      return { chat, typed, release };
    };

    /** Time passing over a screen that goes on moving, as a turn's does. */
    const pass = (chat: SessionChat, ms: number) => {
      for (let left = ms; left > 0; left -= 100) {
        chat.setActivity({ verb: null, detail: null });
        vi.advanceTimersByTime(Math.min(100, left));
      }
    };

    // What breaks this: two of them held while the link is down and typed
    // together once it is back.
    it('counts from when the key can have arrived, on a link that was down', () => {
      const { chat, typed } = inTurn();
      pass(chat, 300);
      chat.interrupt();
      vi.advanceTimersByTime(2400);
      expect(chat.interrupt()).toBe(false);
      pass(chat, 100);
      chat.interrupt();
      pass(chat, 2300);
      expect(typed).toEqual([CTRL_C]);
      pass(chat, 200);
      expect(typed).toEqual([CTRL_C, CTRL_C]);

      const dropped = vi.fn();
      chat.interrupt(dropped);
      vi.advanceTimersByTime(5000);
      expect(typed).toHaveLength(2);
      expect(dropped).toHaveBeenCalledWith('silent');
      // Nor a first one, which would arrive at a prompt if the turn ended meanwhile.
      dropped.mockClear();
      expect(chat.interrupt(dropped)).toBe(false);
      expect(dropped).toHaveBeenCalledWith('silent');
      vi.advanceTimersByTime(5000);
      expect(typed).toHaveLength(2);
    });

    // What breaks this: a Stop pressed just as the link goes down, with nothing said.
    it('says that a Stop may not have been heard, when the screen goes silent with it', () => {
      const { chat, typed } = inTurn();
      const dropped = vi.fn();
      chat.interrupt(dropped);
      vi.advanceTimersByTime(3000);
      expect(typed).toEqual([CTRL_C]);
      expect(dropped.mock.calls).toEqual([['silent']]);

      // A reading just after it can be of what came before it.
      const late = inTurn();
      const told = vi.fn();
      late.chat.interrupt(told);
      vi.advanceTimersByTime(200);
      late.chat.setActivity({ verb: null, detail: null });
      vi.advanceTimersByTime(3000);
      expect(told.mock.calls).toEqual([['silent']]);

      // Nor of a terminal that closed.
      const closed = inTurn();
      const untold = vi.fn();
      closed.chat.interrupt(untold);
      closed.release();
      vi.advanceTimersByTime(3000);
      expect(untold).not.toHaveBeenCalled();

      const heard = inTurn();
      const kept = vi.fn();
      heard.chat.interrupt(kept);
      pass(heard.chat, 3000);
      expect(kept).not.toHaveBeenCalled();

      // Nor of one that ended its turn, once the next is silent.
      heard.chat.interrupt(kept);
      heard.chat.apply({ reset: false, entries: [JSON.stringify(user('u2', 'On'))] });
      vi.advanceTimersByTime(3000);
      expect(kept).not.toHaveBeenCalled();
    });

    // What breaks this: a second one that waits, typed as soon as the link is
    // back, right behind the first that the link had held.
    it('waits longer when the link was down while one waited', () => {
      const { chat, typed } = inTurn();
      pass(chat, 300);
      chat.interrupt();
      vi.advanceTimersByTime(1000);
      expect(chat.interrupt()).toBe(true);
      vi.advanceTimersByTime(600);
      pass(chat, 1500);
      expect(typed).toEqual([CTRL_C]);
      pass(chat, 1500);
      expect(typed).toEqual([CTRL_C, CTRL_C]);
    });

    // What breaks this: the second press of a double click typed at once.
    it('holds a second Stop until it is safe, and lets go of it if the turn is over', () => {
      const { chat, typed } = inTurn();
      expect([chat.interrupt(), chat.interrupt()]).toEqual([true, true]);
      pass(chat, 2000);
      chat.interrupt();
      expect(typed).toEqual([CTRL_C]);
      pass(chat, 500);
      expect(typed).toEqual([CTRL_C, CTRL_C]);

      chat.interrupt();
      chat.setAtRest(true);
      pass(chat, 5000);
      expect(typed).toHaveLength(2);
    });

    // What breaks this: Stop pressed on the message that went as soon as the
    // last turn was stopped, taken for that turn's and lost.
    it('stops the next turn too, once it may', () => {
      const { chat, typed } = inTurn();
      chat.interrupt();
      chat.apply({ reset: false, entries: [JSON.stringify(user('u2', 'Then this'))] });
      chat.interrupt();
      expect(typed).toHaveLength(1);
      pass(chat, 2500);
      expect(typed).toEqual([CTRL_C, CTRL_C]);
    });

    // What breaks this: a Stop on a message just sent, its screen not read yet,
    // typed at the prompt or lost.
    it('waits for the screen to leave the prompt', () => {
      const { chat, typed } = inTurn();
      chat.setAtRest(true);
      expect(chat.interrupt()).toBe(true);
      expect(typed).toEqual([]);
      chat.setAtRest(false);
      pass(chat, 1000);
      expect(typed).toEqual([CTRL_C]);
    });

    // What breaks this: the second press of a double click stopping the message
    // that went after the turn it was for.
    it('lets go of a Stop whose turn is over, though another is on', () => {
      const { chat, typed } = inTurn();
      chat.interrupt();
      chat.interrupt();
      chat.apply({ reset: false, entries: [JSON.stringify(user('u2', 'Then this'))] });
      pass(chat, 5000);
      expect(typed).toEqual([CTRL_C]);

      chat.interrupt();
      chat.interrupt();
      pass(chat, 2400);
      chat.setAtRest(true);
      pass(chat, 200);
      expect(typed).toEqual([CTRL_C, CTRL_C]);
    });

    // What breaks this: the second press of Dismiss stopping the work that
    // goes on after the question.
    it('lets go of a Dismiss whose question is gone', () => {
      const { chat, typed } = inTurn();
      chat.apply({ reset: false, entries: [asking('hermes')] });
      chat.interrupt();
      chat.interrupt();
      chat.apply({ reset: false, entries: [answered] });
      pass(chat, 5000);
      expect(typed).toEqual([CTRL_C]);
    });

    it('leaves other agents their key at once, at the prompt too', () => {
      const chat = new SessionChat();
      const typed: string[] = [];
      chat.connect((data) => typed.push(data), undefined, { stop: stopOf('claude-code') });
      chat.setAtRest(true);
      chat.interrupt();
      chat.interrupt();
      expect(typed).toEqual(['\u001b', '\u001b']);
    });

    // What breaks this: Claude Code's Stop said to have gone nowhere, for a screen
    // that only stood still.
    it('says nothing of the screen of an agent that no key too many quits', () => {
      const chat = new SessionChat();
      chat.connect(() => {}, undefined, { stop: stopOf('claude-code') });
      chat.apply({ reset: true, entries: [JSON.stringify(user('u1', 'Go'))] });
      const dropped = vi.fn();
      expect(chat.interrupt(dropped)).toBe(true);
      vi.advanceTimersByTime(3000);
      expect(dropped).not.toHaveBeenCalled();
    });

    // What breaks this: a third Ctrl+C for three quick clicks.
    it('presses once more for however many Stops wait', () => {
      const { chat, typed } = inTurn();
      for (let press = 0; press < 3; press++) chat.interrupt();
      pass(chat, 8000);
      expect(typed).toEqual([CTRL_C, CTRL_C]);
    });

    // What breaks this: a Stop that worked said to have gone nowhere, since the
    // prompt it left draws nothing more.
    it('is heard once the agent is back at its prompt', () => {
      const { chat } = inTurn();
      const dropped = vi.fn();
      chat.interrupt(dropped);
      vi.advanceTimersByTime(100);
      chat.setActivity(null);
      chat.setAtRest(true);
      vi.advanceTimersByTime(1500);
      expect(dropped).not.toHaveBeenCalled();
    });

    it('types nothing into a terminal that went away meanwhile', () => {
      const { chat, typed, release } = inTurn();
      const dropped = vi.fn();
      chat.interrupt();
      chat.interrupt(dropped);
      release();
      pass(chat, 5000);
      expect(typed).toHaveLength(1);
      expect(dropped).toHaveBeenCalledWith('gone');
    });
  });

  const red = [
    {
      header: 'Colour',
      question: 'Which?',
      multiSelect: false,
      options: [{ label: 'Red', description: null }],
    },
  ];
  const zcodePickerOf = (rows: readonly string[], drawn: Partial<ChatPicker> = {}): ChatPicker => {
    const picker = readAgentPicker(rows, 'zcode');
    if (!picker) throw new Error('ZCode asks');
    return { ...picker, ...drawn };
  };

  // What breaks this: a page out of sight, whose late timers let every key of
  // an answer go at once: ZCode's field keeps the first letter of them.
  it('types a key of an answer only after the last, and stops with the terminal', async () => {
    const typedAt: number[] = [];
    const chat = new SessionChat();
    const release = chat.connect(() => typedAt.push(Date.now()));
    const dropped = vi.fn();
    chat.setPicker(zcodePickerOf(zcodeScreens.question));
    chat.answer(red, [{ picks: [], other: 'blue' }], 'zcode', dropped);
    await vi.advanceTimersByTimeAsync(0);
    expect(typedAt).toHaveLength(1);
    chat.setPicker(zcodePickerOf(zcodeScreens.typing));
    await vi.advanceTimersByTimeAsync(130);
    // Ctrl+U and the first letter.
    expect(typedAt).toHaveLength(3);
    expect(vi.getTimerCount()).toBe(1);
    release();
    await vi.advanceTimersByTimeAsync(5000);
    expect(typedAt).toHaveLength(3);
    expect(dropped).toHaveBeenCalledWith('gone');
  });

  // What breaks this: the rest of an answer typed into what came in the place of
  // the question, where 1 is Yes, or all of it at once by a page out of sight.
  it('types an answer to any other agent a key at a time, while its question stands', () => {
    const questions = [...red, ...red];
    const answers = [
      { picks: [0], other: null },
      { picks: [0], other: null },
    ];
    const ends = {
      permission: (chat: SessionChat) => {
        const spec = permissionPromptOf('zcode');
        chat.setPermission(spec ? readPermissionPrompt(spec, zcodeScreens.command) : null);
      },
      result: (chat: SessionChat) => chat.apply({ reset: false, entries: [answered] }),
      terminal: (_: SessionChat, release: () => void) => release(),
    };
    for (const [what, end] of Object.entries(ends)) {
      const chat = new SessionChat();
      const typed: string[] = [];
      const release = chat.connect((data) => typed.push(data));
      chat.apply({ reset: true, entries: [JSON.stringify(user('u1', 'Go')), asking('hermes')] });
      const dropped = vi.fn();
      const before = vi.getTimerCount();
      chat.answer(questions, answers, 'hermes', dropped);
      vi.advanceTimersByTime(10);
      expect(typed, what).toEqual(['1']);
      expect(vi.getTimerCount() - before, what).toBe(1);
      end(chat, release);
      vi.advanceTimersByTime(5000);
      expect(typed, what).toEqual(['1']);
      expect(dropped, what).toHaveBeenCalledWith('gone');
    }
  });

  // What breaks this: a right answer held at ZCode's review, or a wrong one sent
  // from it, for the chat checking it against another.
  it('sends from the review of ZCode that says what was answered, and from no other', async () => {
    const review = (said: string) =>
      zcodePickerOf(
        zcodeScreens.question.map((row) =>
          row
            .replace('Question 1/2: Database', 'Review answers────────')
            .replace('Which database should it use?', said.padEnd(29))
            .replace(/> \(\*\).*(?= │)/, 'Enter submits, Tab edits, Esc declines'.padEnd(94)),
        ),
      );
    for (const [said, sent] of [
      ['Colour: Red', true],
      ['Colour: Blue', false],
    ] as const) {
      const chat = new SessionChat();
      const typed: string[] = [];
      chat.connect((data) => typed.push(data));
      const dropped = vi.fn();
      chat.setPicker(zcodePickerOf(zcodeScreens.question));
      chat.answer(red, [{ picks: [0], other: null }], 'zcode', dropped);
      // The first option is picked as the question opens.
      await vi.advanceTimersByTimeAsync(800);
      chat.setPicker(review(said));
      await vi.advanceTimersByTimeAsync(100);
      chat.setPicker(null);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(typed, said).toEqual(sent ? ['\r', '\r'] : ['\r']);
      expect(dropped.mock.calls, said).toEqual(sent ? [] : [['lost']]);
    }
  });

  // What breaks this: words sent with letters missing, since the chat was never
  // told what the field holds, or a card that does not say why they were not.
  it('sends no words that the field does not show', async () => {
    const chat = new SessionChat();
    const typed: string[] = [];
    chat.connect((data) => typed.push(data));
    const dropped = vi.fn();
    chat.setPicker(zcodePickerOf(zcodeScreens.question));
    chat.answer(red, [{ picks: [], other: 'blue' }], 'zcode', dropped);
    await vi.advanceTimersByTimeAsync(0);
    chat.setPicker(zcodePickerOf(zcodeScreens.typing, { field: ['blu'] }));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(typed).not.toContain('\r');
    expect(dropped).toHaveBeenCalledWith('lost');
  });

  // What breaks this: ZCode's arrows typed ahead of its cursor, or on into the
  // dialog that came after it.
  it('walks to an option with no number as the cursor moves, in that dialog alone', async () => {
    const chat = new SessionChat();
    const typed: string[] = [];
    const release = chat.connect((data) => typed.push(data));
    const spec = permissionPromptOf('zcode');
    const opened = spec && readPermissionPrompt(spec, zcodeScreens.command);
    if (!opened) throw new Error('ZCode asks');
    const up = '\u001b[A';
    chat.setPermission(opened);
    const dropped = vi.fn();
    expect(chat.answerPermission(opened, 0, null, dropped)).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(typed).toEqual([up]);
    chat.setPermission({ ...opened, cursor: 1 });
    await vi.advanceTimersByTimeAsync(100);
    expect(typed).toEqual([up, up]);
    chat.setPermission({ ...opened, cursor: 0 });
    await vi.advanceTimersByTimeAsync(100);
    expect(typed).toEqual([up, up, '\r']);
    chat.setPermission(null);
    await vi.advanceTimersByTimeAsync(6000);
    expect(dropped).not.toHaveBeenCalled();

    chat.setPermission(opened);
    chat.answerPermission(opened, 0, null, dropped);
    chat.setPermission({ ...opened, id: 'another', cursor: 1 });
    await vi.advanceTimersByTimeAsync(5000);
    expect(typed).toEqual([up, up, '\r', up]);
    expect(dropped.mock.calls).toEqual([['gone']]);

    // Nor on into a terminal that went away, or one connected after it.
    chat.setPermission(opened);
    chat.answerPermission(opened, 0, null, dropped);
    release();
    chat.connect((data) => typed.push(data));
    chat.setPermission({ ...opened, cursor: 1 });
    await vi.advanceTimersByTimeAsync(5000);
    expect(typed).toEqual([up, up, '\r', up, up]);
    expect(dropped.mock.calls).toEqual([['gone'], ['gone']]);

    // One whose cursor never moves is said to be lost, not on its way for good.
    chat.setPermission(opened);
    chat.answerPermission(opened, 0, null, dropped);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(typed.filter((key) => key === '\r')).toHaveLength(1);
    expect(dropped).toHaveBeenLastCalledWith('lost');
  });

  // What breaks this: the rest of an answer typed into the prompt, once the
  // question was answered in the terminal.
  it('stops typing an answer when its question is gone', async () => {
    const chat = new SessionChat();
    const typed: string[] = [];
    chat.connect((data) => typed.push(data));
    chat.apply({ reset: true, entries: [JSON.stringify(user('u1', 'Go')), asking('zcode')] });
    const dropped = vi.fn();
    chat.setPicker(zcodePickerOf(zcodeScreens.question));
    chat.answer(red, [{ picks: [], other: 'blue' }], 'zcode', dropped);
    await vi.advanceTimersByTimeAsync(0);
    chat.setPicker(zcodePickerOf(zcodeScreens.typing));
    await vi.advanceTimersByTimeAsync(130);
    chat.apply({ reset: false, entries: [answered] });
    await vi.advanceTimersByTimeAsync(5000);
    expect(typed).toEqual(['o', '\u0015', 'b']);
    expect(dropped).toHaveBeenCalledWith('gone');
  });

  // What breaks this: a guest's Dismiss on Grok's question typed as Escape,
  // which its picker does not take: nothing said whose terminal it was.
  it('is declined with the key of the agent that asks, whoever presses it', () => {
    const chat = new SessionChat();
    const typed: string[] = [];
    chat.connect((data) => typed.push(data));
    const question = JSON.parse(asked('q1'));
    question.message.content[0].input.dialog = 'grok';
    chat.apply({
      reset: true,
      entries: [JSON.stringify(user('u1', 'Go')), JSON.stringify(question)],
    });
    expect(chat.interrupt()).toBe(true);
    expect(typed).toEqual(['\u0003']);
  });

  // What breaks this: digits for the question typed into a permission that
  // opened in its place, where 1 is Yes.
  it('gets no answer when a permission opens in its place', async () => {
    const { chat, typed } = held();
    chat.apply({ reset: true, entries: [JSON.stringify(user('u1', 'Go')), asked('q1')] });
    const dropped = vi.fn();
    const questions = [{ question: 'q1?', header: null, multiSelect: false, options: [] }];
    chat.answer(questions, [{ picks: [0], other: null }], null, dropped);
    chat.setAsking('open');
    chat.setPermission(PERMISSION);
    await vi.advanceTimersByTimeAsync(1000);
    expect(typed).toEqual(['CLEAR']);
    expect(dropped.mock.calls).toEqual([['gone']]);
  });

  it('takes no answer where its prompt cannot be emptied, as on a guest’s share', () => {
    const chat = new SessionChat();
    const typed: string[] = [];
    chat.connect((data) => typed.push(data));
    chat.setAsking('held');
    expect(chat.answer([], [], null)).toBe(false);
    expect(chat.interrupt()).toBe(false);
    expect(typed).toEqual([]);
  });

  // What breaks this: files that hold the question back waiting for its answer,
  // which waits for them.
  it('waits for the files in the prompt to go, and not they for it', async () => {
    const { chat } = held();
    expect(await chat.started({ filesIn: true })).toBe(true);
    let words = false;
    void chat.started().then(() => {
      words = true;
    });
    await vi.advanceTimersByTimeAsync(1000);
    expect(words).toBe(false);
    chat.setAsking('open');
    let files = false;
    void chat.started({ filesIn: true }).then(() => {
      files = true;
    });
    await vi.advanceTimersByTimeAsync(1000);
    expect(files).toBe(false);
  });
});

// What breaks this: a queued message that empties the prompt of the files being
// pasted for another, which then goes without them and is drawn as sent whole.
it('keeps what is queued until files on their way have gone with their message', async () => {
  vi.useFakeTimers();
  const chat = new SessionChat();
  const typed: string[] = [];
  chat.connect((data) => typed.push(data), undefined, { clear: { keys: 'CLEAR', settleMs: 100 } });
  const turn = [JSON.stringify(user('u1', 'Go'))];
  chat.apply({ reset: true, entries: turn });
  chat.post('Queued');
  const release = chat.pastingFiles();
  chat.sendQueued(chat.snapshot().queued[0]?.id ?? '');
  chat.apply({
    entries: [
      JSON.stringify(assistant('a1', [{ type: 'text', text: 'Done.' }])),
      JSON.stringify({
        type: 'user',
        uuid: 'i',
        message: { role: 'user', content: '[Request interrupted by user]' },
      }),
    ],
  });
  expect(chat.snapshot().turns.at(-1)?.working).toBe(false);
  await vi.advanceTimersByTimeAsync(5000);
  expect(typed).toEqual([]);
  release();
  chat.send('With files', { files: 1 });
  // Not on its heels: its Enter could answer that turn's first permission.
  await vi.advanceTimersByTimeAsync(1000);
  expect(typed).toEqual(['With files', '\r']);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(typed).toEqual(['With files', '\r', 'CLEAR', 'Queued', '\r']);
  vi.useRealTimers();
});

// What breaks this: a file left in the prompt by an upload that failed going
// with the queued message, and missing from the one that is tried again.
it('keeps what is queued from files a failed upload left in the prompt', async () => {
  vi.useFakeTimers();
  const chat = new SessionChat();
  const typed: string[] = [];
  chat.connect((data) => typed.push(data));
  const release = chat.pastingFiles();
  chat.post('Queued');
  expect(chat.snapshot().queued).toHaveLength(1);
  release(true);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(typed).toEqual([]);
  chat.pastingFiles()();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(typed).toEqual([]);
  // The one that takes the file is written next, queued or not.
  chat.setAsking('open');
  chat.post('With the file');
  chat.setAsking(null);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(typed).toEqual(['With the file', '\r', 'Queued', '\r']);

  // Another terminal's prompt has no file in it.
  typed.length = 0;
  const lost = chat.pastingFiles();
  chat.post('Queued');
  lost(true);
  chat.connect((data) => typed.push(data));
  chat.setStarting(true);
  chat.setStarting(false);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(typed).toEqual(['Queued', '\r']);
  vi.useRealTimers();
});

// What breaks this: Dismiss locking the panel of a cloud session's chat, whose
// source takes no key.
it('declines nothing where the source cannot stop a turn', () => {
  const chat = new SessionChat();
  const typed: string[] = [];
  chat.connect((data) => typed.push(data), undefined, { interruptible: false });
  expect(chat.interrupt()).toBe(false);
  expect(typed).toEqual([]);
});
