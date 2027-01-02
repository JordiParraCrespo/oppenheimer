import { describe, expect, it } from 'vitest';
import { answerTextOf, blocksOf, type ChatBlock, foldedBlocks, shownImages } from '../chat-blocks';
import { latestContext } from '../chat-latest';
import { modelName, planParts, tailLinesOf } from '../chat-text';
import { SessionChat } from '../session-chat';
import { toTurns } from '../session-chat-turns';

/**
 * How a turn reads as blocks: a run of calls folds into one group, only the
 * turn's last task list is kept (for the composer), a plan is its own card,
 * and a model reads the way people say it.
 */

const tool = (id: string, name: string, input: Record<string, unknown> = {}) => ({
  type: 'tool_use',
  id,
  name,
  input,
});

function turnOf(content: unknown[]) {
  const chat = new SessionChat();
  chat.apply({
    reset: true,
    entries: [
      JSON.stringify({
        type: 'user',
        uuid: 'u',
        timestamp: '2026-10-21T09:00:00.000Z',
        message: { role: 'user', content: 'Go' },
      }),
      JSON.stringify({
        type: 'assistant',
        uuid: 'a',
        timestamp: '2026-10-21T09:01:13.000Z',
        message: { role: 'assistant', model: 'claude-sonnet-5-5', content },
      }),
    ],
  });
  const turn = chat.snapshot().turns[0];
  if (!turn) throw new Error('no turn');
  return turn;
}

describe('blocksOf', () => {
  it('keeps the images a call read in the call, which does not split its run, and leaves out one the host only named', () => {
    const chat = new SessionChat();
    const jpeg = { source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' } };
    chat.apply({
      reset: true,
      entries: [
        { type: 'user', uuid: 'u', message: { role: 'user', content: 'Look' } },
        {
          type: 'assistant',
          uuid: 'a',
          message: {
            role: 'assistant',
            content: [
              tool('1', 'Read', { file_path: '/tmp/shot.png' }),
              tool('2', 'Read', { file_path: '/tmp/big.png' }),
              tool('3', 'Bash', { command: 'ls' }),
            ],
          },
        },
        {
          type: 'user',
          uuid: 'r',
          message: {
            role: 'user',
            content: [
              { type: 'tool_result', tool_use_id: '1', content: '[image]', images: [jpeg] },
              { type: 'tool_result', tool_use_id: '2', content: '[image]', images: [{}] },
              { type: 'tool_result', tool_use_id: '3', content: 'a.ts' },
            ],
          },
        },
      ].map((entry) => JSON.stringify(entry)),
    });
    const turn = chat.snapshot().turns[0];
    if (!turn) throw new Error('no turn');
    const blocks = blocksOf(turn);
    expect(blocks.map((block) => block.kind)).toEqual(['explored']);
    expect(blocks[0]?.kind === 'explored' && blocks[0].calls.map((call) => call.id)).toEqual([
      '1',
      '2',
      '3',
    ]);
    const calls = blocks[0]?.kind === 'explored' ? blocks[0].calls : [];
    expect(calls.map((call) => shownImages(call.images).map(({ src }) => src))).toEqual([
      ['data:image/jpeg;base64,AAAA'],
      [],
      [],
    ]);
  });

  it('folds reads into an Explored group that a command ends (a task list does not), keeps a reply and a plan apart, and leaves the task list to the composer', () => {
    const turn = turnOf([
      tool('1', 'Read', { file_path: 'a.ts' }),
      tool('2', 'Grep', { pattern: 'x' }),
      tool('t1', 'TodoWrite', { todos: [{ content: 'One', status: 'pending' }] }),
      tool('3', 'Bash', { command: 'pnpm test' }),
      { type: 'text', text: 'Done.' },
      tool('p', 'ExitPlanMode', { plan: '1. Ship' }),
      tool('t2', 'TodoWrite', { todos: [{ content: 'One', status: 'completed' }] }),
    ]);
    const blocks = blocksOf(turn);
    expect(blocks.map((block) => block.kind)).toEqual(['explored', 'tools', 'reply', 'plan']);
    expect(
      blocks.flatMap((block) => ('calls' in block ? block.calls : [])).map((call) => call.name),
    ).toEqual(['Read', 'Grep', 'Bash']);
  });

  it('ends a settled turn on the files it changed, each with its edits in order, cut only when the host cut what was written', () => {
    // What breaks this: the viewer a row opens shows another file's edits,
    // or says an edit is cut because the call's result was.
    const chat = new SessionChat();
    const result = (id: string, truncated = false) => ({
      type: 'tool_result',
      tool_use_id: id,
      content: 'ok',
      truncated,
    });
    chat.apply({
      reset: true,
      entries: [
        { type: 'user', uuid: 'u', message: { role: 'user', content: 'Go' } },
        {
          type: 'assistant',
          uuid: 'a',
          message: {
            role: 'assistant',
            content: [
              tool('w', 'Write', { file_path: 'a.md', content: 'one\n' }),
              tool('e', 'Edit', { file_path: 'b.ts', old_string: 'x', new_string: 'y' }),
              { ...tool('c', 'Write', { file_path: 'c.md', content: 'head' }), truncated: true },
              tool('w2', 'Edit', { file_path: 'a.md', old_string: 'one', new_string: 'two' }),
            ],
          },
        },
        {
          type: 'user',
          uuid: 'r',
          message: {
            role: 'user',
            content: [result('w'), result('e', true), result('c'), result('w2')],
          },
        },
        {
          type: 'assistant',
          uuid: 'a2',
          message: { role: 'assistant', content: [{ type: 'text', text: 'Done.' }] },
        },
      ].map((entry) => JSON.stringify(entry)),
    });
    const turn = chat.snapshot().turns[0];
    if (!turn) throw new Error('no turn');
    const changes = blocksOf(turn).find((block) => block.kind === 'changes');
    expect(changes?.kind === 'changes' && changes.files).toEqual([
      {
        path: 'a.md',
        additions: 2,
        deletions: 1,
        edits: [
          { before: '', after: 'one\n' },
          { before: 'one', after: 'two' },
        ],
        truncated: false,
      },
      {
        path: 'b.ts',
        additions: 1,
        deletions: 1,
        edits: [{ before: 'x', after: 'y' }],
        truncated: false,
      },
      {
        path: 'c.md',
        additions: 1,
        deletions: 0,
        edits: [{ before: '', after: 'head' }],
        truncated: true,
      },
    ]);
  });
});

describe('modelName', () => {
  it('names a model as people say it', () => {
    expect(modelName('claude-opus-5-5')).toBe('Opus 5.5');
    expect(modelName('claude-haiku-5')).toBe('Haiku 5');
    expect(modelName('gpt-5.6')).toBe('gpt-5.6');
    expect(modelName(null)).toBeNull();
    // Codex's and OpenCode's models by the catalog's names, OpenCode's
    // without the provider it puts in front.
    expect(modelName('gpt-6.1-sol')).toBe('GPT-6.1 Sol');
    expect(modelName('glm-5.3')).toBe('GLM-5.3');
    // Antigravity appends its effort level in transcripts (`gemini-4-neon-high`).
    expect(modelName('gemini-4-neon-high')).toBe('Gemini 4 Neon');
    expect(modelName('gemini-4-hydrogen-medium')).toBe('Gemini 4 Hydrogen');
    expect(modelName('gemini-3.8-flash-xhigh')).toBe('Gemini 3.8 Flash');
    expect(modelName('gemini-helium-high')).toBe('Gemini Helium');
    expect(modelName('gemini-pro-orchestrator-neon')).toBe('Orchestrator (Neon)');
    expect(modelName('gemini-pro-orchestrator')).toBe('Orchestrator (Carbon)');
    expect(modelName('claude-opus-5-5-high')).toBe('Opus 5.5');
  });
});

describe('latestContext', () => {
  // Gemini 3.8, 4, Helium, and Orchestrator models have a 1M context window.
  // Regression: Antigravity sessions on Gemini models showing no context meter.
  it('counts Gemini 3.8, 4, Helium, and Orchestrator turns against their 1M context window', () => {
    for (const model of [
      'gemini-4-hydrogen-medium',
      'gemini-helium-high',
      'gemini-pro-orchestrator',
    ]) {
      const chat = new SessionChat();
      chat.apply({
        entries: [
          JSON.stringify({ type: 'user', uuid: 'u1', message: { role: 'user', content: 'hi' } }),
          JSON.stringify({
            type: 'assistant',
            uuid: 'a1',
            message: {
              role: 'assistant',
              model,
              content: [{ type: 'text', text: 'hello' }],
              usage: { input_tokens: 2345, cache_read_input_tokens: 10776, output_tokens: 80 },
            },
          }),
        ],
      });
      expect(latestContext(chat.snapshot().turns)).toEqual({
        tokens: 13_121,
        window: 1_048_576,
      });
    }
  });
});

describe('answerTextOf', () => {
  // What a settled turn's copy button takes: the words after its last piece
  // of work, every reply of them a blank line apart, never what it narrated
  // before that work. Breaks if the scan stops at the first reply or reads
  // the whole turn.
  it('takes every reply after the last call, a blank line apart, and none before it', () => {
    const turn = turnOf([
      { type: 'text', text: 'Reading the config first.' },
      tool('t1', 'Read', { file_path: 'a.ts' }),
      { type: 'text', text: 'Fixed the import.' },
      { type: 'text', text: 'The build passes.' },
    ]);
    expect(answerTextOf(blocksOf(turn))).toBe('Fixed the import.\n\nThe build passes.');
  });

  it('is empty for a turn that closes on work, with nothing said after it', () => {
    const turn = turnOf([{ type: 'text', text: 'Reading the config first.' }, tool('t1', 'Read')]);
    expect(answerTextOf(blocksOf(turn))).toBe('');
  });

  // Breaks if Copy takes, or a folded turn keeps, what the agent said on the way.
  it('leaves out a note written on the way, which folds with the work', () => {
    const turn = turnOf([
      tool('t1', 'Read', { file_path: 'a.ts' }),
      { type: 'thinking', thinking: 'Found it. Fixing the import.', note: true },
      { type: 'text', text: 'Fixed.' },
    ]);
    const blocks = blocksOf(turn);
    expect(blocks[1]).toMatchObject({ kind: 'reply', id: 'a:1', note: true });
    expect(answerTextOf(blocks)).toBe('Fixed.');
    expect(foldedBlocks(blocks).map((block) => block.kind)).toEqual(['reply']);
  });

  // Breaks if a note is passed over, so that words said before more work read as the answer.
  it('has no answer in a turn that ends on a note', () => {
    const turn = turnOf([
      { type: 'text', text: 'Reading the config first.' },
      { type: 'thinking', thinking: 'Found it. Fixing the import.', note: true },
    ]);
    expect(answerTextOf(blocksOf(turn))).toBe('');
  });
});

describe('the markers', () => {
  // A move to another model holds for the turns after it, so a turn folded
  // to its answer still says it. Breaks if the model block folds away with
  // the work.
  it('keeps a model change in a folded turn, before its answer', () => {
    const chat = new SessionChat();
    const said = (uuid: string, model: string, text: string) =>
      JSON.stringify({
        type: 'assistant',
        uuid,
        timestamp: '2026-10-21T09:00:30.000Z',
        message: { role: 'assistant', model, content: [{ type: 'text', text }] },
      });
    const asked = (uuid: string, text: string) =>
      JSON.stringify({
        type: 'user',
        uuid,
        timestamp: '2026-10-21T09:00:00.000Z',
        message: { role: 'user', content: text },
      });
    chat.apply({
      reset: true,
      entries: [
        asked('u1', 'One'),
        said('a1', 'claude-opus-5-5', 'Ok'),
        asked('u2', 'Two'),
        said('a2', 'claude-haiku-5', 'Reading.'),
        said('a3', 'claude-haiku-5', 'Done.'),
      ],
    });
    const turn = chat.snapshot().turns[1];
    if (!turn) throw new Error('no turn');
    expect(foldedBlocks(blocksOf(turn))).toMatchObject([
      { kind: 'model', model: 'claude-haiku-5' },
      { kind: 'reply', text: 'Reading.' },
      { kind: 'reply', text: 'Done.' },
    ]);
  });

  // Breaks if a stopped turn, folded, does not say it was stopped, or loses
  // the words it had got to.
  it('keeps that you stopped it, and what it had said', () => {
    const blocks: ChatBlock[] = [
      { kind: 'tools', id: 'c1', calls: [] },
      { kind: 'reply', id: 'r1', text: 'Halfway.' },
      { kind: 'notice', id: 'n1', notice: 'interrupted' },
    ];
    expect(foldedBlocks(blocks).map((block) => block.id)).toEqual(['r1', 'n1']);
  });

  // Breaks if folding a turn hides a visual the agent showed, or the answer
  // a visual closes.
  it('keeps the visuals it showed, and the answer one of them closes', () => {
    const blocks: ChatBlock[] = [
      { kind: 'visual', id: 'v1', spec: {} },
      { kind: 'tools', id: 'c1', calls: [] },
      { kind: 'reply', id: 'r1', text: 'Eight done.' },
      { kind: 'visual', id: 'v2', spec: {} },
    ];
    expect(foldedBlocks(blocks).map((block) => block.id)).toEqual(['v1', 'r1', 'v2']);
    expect(answerTextOf(blocks)).toBe('Eight done.');
  });

  // A thought is timed up to the step after it, and an aside can come a day later.
  it('does not time a thought up to a recap left long after it', () => {
    const [turn] = toTurns([
      {
        type: 'assistant',
        uuid: 'a1',
        timestamp: '2026-10-21T09:00:00.000Z',
        message: { role: 'assistant', content: [{ type: 'thinking', thinking: 'Hm.' }] },
      },
      {
        type: 'system',
        subtype: 'away_summary',
        uuid: 's1',
        timestamp: '2026-10-22T09:00:00.000Z',
        message: { role: 'system', content: 'Next is a test.' },
      },
    ]);
    expect(turn && blocksOf(turn)[0]).toMatchObject({ kind: 'thinking', seconds: null });
  });

  // Breaks if folding a turn hides the recap that follows it, or Copy takes the recap for the answer.
  it('keeps a recap after the answer, and out of what Copy takes', () => {
    const blocks: ChatBlock[] = [
      { kind: 'tools', id: 'c1', calls: [] },
      { kind: 'reply', id: 'r1', text: 'All pushed.' },
      { kind: 'recap', id: 's1', text: 'Next is a final test.' },
    ];
    expect(foldedBlocks(blocks).map((block) => block.id)).toEqual(['r1', 's1']);
    expect(answerTextOf(blocks)).toBe('All pushed.');
  });

  // Breaks if a background task that ends after the answer takes its place in the folded turn.
  it('keeps the answer when a background task ends after it', () => {
    const blocks: ChatBlock[] = [
      { kind: 'reply', id: 'r0', text: 'Looking.' },
      { kind: 'tools', id: 'c1', calls: [] },
      { kind: 'reply', id: 'r1', text: 'Nine folders.' },
      { kind: 'task', id: 't1', status: 'completed', summary: null },
      { kind: 'reply', id: 'r2', text: 'The sleep finished too.' },
    ];
    expect(foldedBlocks(blocks).map((block) => block.id)).toEqual(['r1', 'r2']);
    expect(answerTextOf(blocks)).toBe('Nine folders.\n\nThe sleep finished too.');
  });
});

describe('planParts', () => {
  // Breaks if a plan's card says "Plan" under a badge that says it, or
  // takes a first line that is not a heading for a title.
  it('titles the card with the heading, unless it only says Plan', () => {
    expect(planParts('# Move the logs\n\n1. One')).toEqual({
      title: 'Move the logs',
      body: '1. One',
    });
    expect(planParts('## Plan\n\n1. One')).toEqual({ title: null, body: '1. One' });
    expect(planParts('1. One')).toEqual({ title: null, body: '1. One' });
    expect(planParts('# Only a heading')).toEqual({ title: null, body: '# Only a heading' });
  });
});

describe('tailLinesOf', () => {
  // The screen's tail belongs to the call the screen draws. Breaks if a
  // second command running beside it took the first one's lines.
  it("gives a running command the screen's lines only when the screen names that command", () => {
    const tail = { command: 'pnpm test --filter', lines: ['✓ 12 passed'] };
    expect(tailLinesOf(tail, 'cd app && pnpm test   --filter web')).toEqual(['✓ 12 passed']);
    expect(tailLinesOf(tail, 'pnpm lint')).toBeNull();
    expect(tailLinesOf({ command: null, lines: ['x'] }, 'make')).toEqual(['x']);
    expect(tailLinesOf(undefined, 'make')).toBeNull();
  });
});
