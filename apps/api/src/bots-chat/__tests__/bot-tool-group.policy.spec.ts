import type { BotPermission, BotToolDecision } from '@oppenheimer/shared';
import { groupDecision, groupRows, groupSettings } from '../domain/approvals/bot-tool-group.policy';
import {
  type BotToolTraits,
  NO_PERMISSIONS,
  toolRows,
} from '../domain/approvals/bot-tool-permission.policy';

/**
 * A group of tools as one choice. What breaks this: an Ask that makes a bot ask
 * before it reads, an Allow that lets a merge run, a group whose tools stand
 * apart said to be one of the three, or a choice that does not read back as
 * itself once it is written.
 */
const read: BotToolTraits = { name: 'read', asks: false, perCallOnly: false };
const comment: BotToolTraits = { name: 'comment', asks: true, perCallOnly: false };
const merge: BotToolTraits = { name: 'merge', asks: true, perCallOnly: true };

const GROUPS = {
  'tools that read and tools that act': [read, comment, merge],
  'tools that stay inside': [read, { ...read, name: 'move' }],
  'tools that stay inside, and one decided call by call': [read, merge],
  'only tools decided call by call': [merge],
};

const rowsOf = (
  tools: readonly BotToolTraits[],
  preset: BotPermission,
  set: readonly { tool: string; decision: BotToolDecision }[] = [],
) =>
  toolRows(
    tools.map((traits) => ({ group: 'github', description: '', traits })),
    { ...NO_PERMISSIONS, decisions: new Map(set.map((one) => [one.tool, one.decision])) },
    preset,
  );

describe('groupSettings', () => {
  it('has Ask cover what acts, and leave what only reads on its default', () => {
    expect(groupSettings([read, comment, merge], 'ask')).toEqual([
      { tool: 'comment', decision: 'ask' },
      { tool: 'merge', decision: 'ask' },
    ]);
  });

  it.each([
    'tools that stay inside',
    'tools that stay inside, and one decided call by call',
  ] as const)('has Ask cover every tool of a group with %s', (name) => {
    expect(groupSettings(GROUPS[name], 'ask')).toHaveLength(GROUPS[name].length);
  });

  it('never has Allow cover a tool decided call by call', () => {
    expect(groupSettings([read, comment, merge], 'allow')).toEqual([
      { tool: 'comment', decision: 'allow' },
    ]);
  });

  it.each(['ask', 'off'] as const)(
    'has Allow ask about a merge that the owner had on %s, so no reviewer lets one run',
    (held) => {
      const set = new Map<string, BotToolDecision>([['merge', held]]);
      const written = groupSettings([read, comment, merge], 'allow', set);
      expect(written).toEqual([
        { tool: 'comment', decision: 'allow' },
        { tool: 'merge', decision: 'ask' },
      ]);
      expect(groupDecision(rowsOf([read, comment, merge], 'auto', written))).toBe('allow');
    },
  );

  it('has Ask ask about what only reads where the owner had it on Ask or Off, never let it run', () => {
    const written = (held: BotToolDecision) =>
      groupSettings([read, comment], 'ask', new Map([['read', held]]));
    expect(written('ask')).toContainEqual({ tool: 'read', decision: 'ask' });
    expect(written('off')).toContainEqual({ tool: 'read', decision: 'ask' });
    expect(written('allow')).toEqual([{ tool: 'comment', decision: 'ask' }]);
  });

  it('has Ask cover what is decided call by call, in a group where others act', () => {
    const inside = { ...merge, name: 'archive', asks: false };
    expect(groupSettings([read, comment, inside], 'ask').map((one) => one.tool)).toEqual([
      'comment',
      'archive',
    ]);
  });

  it('has Off cover every tool, and Default none', () => {
    expect(groupSettings([read, comment, merge], 'off').map((one) => one.tool)).toEqual([
      'read',
      'comment',
      'merge',
    ]);
    expect(groupSettings([read, comment, merge], 'default')).toEqual([]);
  });
});

describe('groupDecision', () => {
  it('reads an untouched group by what its preset does', () => {
    expect(groupDecision(rowsOf([read, comment, merge], 'auto'))).toBe('ask');
    expect(groupDecision(rowsOf([read, comment, merge], 'full'))).toBe('allow');
    expect(groupDecision(rowsOf([read, merge], 'auto'))).toBe('allow');
  });

  it.each(
    Object.entries(GROUPS).flatMap(([name, tools]) =>
      (['ask', 'auto', 'full'] as const).flatMap((preset) =>
        (['allow', 'ask', 'off'] as const)
          // Nothing makes a tool decided call by call stand on Allow, but Full access.
          .filter((choice) => choice !== 'allow' || tools.some((tool) => !tool.perCallOnly))
          .map((choice) => ({ name, tools, preset, choice })),
      ),
    ),
  )('reads $choice back as itself under $preset, for $name', ({ tools, preset, choice }) => {
    expect(groupDecision(rowsOf(tools, preset, groupSettings(tools, choice)))).toBe(choice);
  });

  it.each([
    ['one tool is off', [{ tool: 'read', decision: 'off' }]],
    ['one that acts runs while another asks', [{ tool: 'comment', decision: 'allow' }], 'send'],
    ['the merge alone is off', [{ tool: 'merge', decision: 'off' }]],
  ] as const)('is none of the three when %s', (_case, set, extra?: string) => {
    const tools = [read, comment, merge, ...(extra ? [{ ...comment, name: extra }] : [])];
    expect(groupDecision(rowsOf(tools, 'auto', set))).toBeNull();
  });
});

describe('groupRows', () => {
  it('lists the groups that have a tool, in the order Permissions does', () => {
    const rows = toolRows(
      [
        { group: 'self', description: '', traits: read },
        { group: 'mail', description: '', traits: comment },
        { group: 'sessions', description: '', traits: read },
      ],
      NO_PERMISSIONS,
      'auto',
    );
    expect(groupRows(rows)).toEqual([
      { group: 'sessions', decision: 'allow', set: null },
      { group: 'mail', decision: 'ask', set: null },
      { group: 'self', decision: 'allow', set: null },
    ]);
  });

  it('tells the owner’s own choice from the preset’s, as what Ask means under Auto hangs on it', () => {
    const tools = [read, comment, merge];
    const setOf = (set: readonly { tool: string; decision: BotToolDecision }[]) =>
      groupRows(rowsOf(tools, 'auto', set))[0]?.set;
    expect(setOf([{ tool: 'merge', decision: 'ask' }])).toBeNull();
    for (const choice of ['allow', 'ask', 'off'] as const) {
      expect(setOf(groupSettings(tools, choice))).toBe(choice);
    }
  });
});
