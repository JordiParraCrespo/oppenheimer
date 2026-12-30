// @vitest-environment node
import { SessionEntity } from '@oppenheimer/frontend-consumer';
import { describe, expect, it } from 'vitest';
import {
  descendantsOf,
  drawnRows,
  drawnSessions,
  foldedRowAttention,
  type SessionNode,
  sessionTree,
} from '../sessions-sidebar/lib/session-tree';

function session(id: string, parentSessionId: string | null = null) {
  return new SessionEntity({
    id,
    organizationId: 'org-1',
    projectId: 'p-1',
    hostId: 'h-1',
    name: id,
    slug: id,
    agent: 'claude-code',
    launch: { model: null, permission: null, effort: null },
    state: 'idle',
    lifecycle: 'open',
    cwdCheckoutId: null,
    checkouts: [],
    stoppedAt: null,
    hints: [],
    createdAt: new Date('2026-10-01T00:00:00Z'),
    place: 'worktree',
    folderPath: null,
    agentReport: null,
    parentSessionId,
  });
}

function shape(nodes: SessionNode[]): unknown[] {
  return nodes.map((node) => [node.session.id, node.depth, shape(node.children)]);
}

describe('the sidebar’s session tree', () => {
  it('draws each child under its parent, in the list’s order', () => {
    // Regression: a session's agent starts three helpers and the sidebar lists
    // four unrelated rows, the helpers scattered by age between other work.
    const tree = sessionTree([
      session('plan'),
      session('other'),
      session('spikes', 'plan'),
      session('runner', 'plan'),
      session('review', 'runner'),
    ]);

    expect(shape(tree)).toEqual([
      [
        'plan',
        0,
        [
          ['spikes', 1, []],
          ['runner', 1, [['review', 2, []]]],
        ],
      ],
      ['other', 0, []],
    ]);
    expect(descendantsOf(tree[0] as SessionNode).map((s) => s.id)).toEqual([
      'spikes',
      'runner',
      'review',
    ]);
  });

  it('draws a child at the top when its parent is not in the list', () => {
    // Regression: a child whose parent is hidden, filtered out or in another
    // project vanishing from the sidebar altogether.
    expect(shape(sessionTree([session('runner', 'gone'), session('other')]))).toEqual([
      ['runner', 0, []],
      ['other', 0, []],
    ]);
  });

  it('never loses a session to a loop of parents', () => {
    const tree = sessionTree([session('a', 'b'), session('b', 'a')]);

    expect(
      tree.flatMap((node) => [node.session.id, ...descendantsOf(node).map((s) => s.id)]).sort(),
    ).toEqual(['a', 'b']);
  });
});

describe('drawnSessions', () => {
  it('spans a folded parent without the children it hides, so a Shift-click never picks them', () => {
    const list = [session('parent'), session('child', 'parent'), session('other')];

    expect(drawnSessions(list, new Set()).map((s) => s.id)).toEqual(['parent', 'child', 'other']);
    expect(drawnSessions(list, new Set(['parent'])).map((s) => s.id)).toEqual(['parent', 'other']);
  });
});

describe('drawnRows', () => {
  const sidebar = {
    open: true,
    pinned: [session('pin')],
    groups: [{ project: null, sessions: [session('parent'), session('child', 'parent')] }],
    closed: [],
    folded: new Set<string>(),
  };
  const ids = (change: Partial<Parameters<typeof drawnRows>[0]>) =>
    drawnRows({ ...sidebar, ...change }).map((s) => s.id);

  it('leaves out every row a fold hides, so a Shift-click never picks one', () => {
    expect(ids({})).toEqual(['pin', 'parent', 'child']);
    expect(ids({ folded: new Set(['parent']) })).toEqual(['pin', 'parent']);
    expect(ids({ closed: ['unfiled'] })).toEqual(['pin']);
    expect(ids({ open: false })).toEqual([]);
  });
});

describe('foldedRowAttention', () => {
  it('lets a hidden child that waits on the reader win over the parent’s own done or unread', () => {
    expect(foldedRowAttention('done', true)).toBe('needs-you');
    expect(foldedRowAttention('unread', true)).toBe('needs-you');
    expect(foldedRowAttention('done', false)).toBe('done');
    expect(foldedRowAttention(undefined, false)).toBeUndefined();
  });
});
