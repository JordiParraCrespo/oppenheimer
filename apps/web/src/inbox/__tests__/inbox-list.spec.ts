import type { InboxItemKind } from '@oppenheimer/frontend-consumer';
import { describe, expect, it } from 'vitest';
import { currentItem } from '../lib/inbox-current';
import { facetCounts, listedItems } from '../lib/inbox-filter';
import { inboxSearchSchema, offeredType, typesFor } from '../lib/inbox-search';
import type { InboxVisit } from '../lib/inbox-visit';
import { inboxItem } from './inbox-items.spec-support';

/**
 * What the Inbox's list shows and the pane takes its item from: Later sends
 * an item to the end for this visit, Show done lists only what was marked
 * done on this visit, and the facets count an item under every project that
 * holds it.
 */

const item = (key: string, kind: InboxItemKind, projectIds: string[] = []) =>
  inboxItem(kind, { key, projectIds });

const visit = (patch: Partial<InboxVisit> = {}): InboxVisit => ({
  later: [],
  done: [],
  doneItems: {},
  cleared: [],
  following: {},
  ...patch,
});

const ALL = { type: 'all', project: null } as const;

describe('listedItems', () => {
  const open = [item('a', 'approval'), item('b', 'pull'), item('c', 'run')];

  it('sends an item put off with Later after the rest', () => {
    const { open: listed } = listedItems({ open, done: [] }, visit({ later: ['a'] }), ALL, true);
    expect(listed.map((row) => row.key)).toEqual(['b', 'c', 'a']);
  });

  it('lists under Show done only what was marked done on this visit', () => {
    const done = [item('old', 'run'), item('now', 'run')];
    expect(listedItems({ open, done }, visit({ done: ['now'] }), ALL, true).done).toEqual([
      done[1],
    ]);
    expect(listedItems({ open, done }, visit({ done: ['now'] }), ALL, false).done).toEqual([]);
  });

  // Done on a task an agent made also takes it up, so its source drops it;
  // Show done still lists it for the visit. A mark the server refused puts
  // the item back in the list, and then it is not listed as done too.
  it('keeps what Done took up under Show done, but never an item open again', () => {
    const task = item('task:t1', 'task');
    const taken = visit({ done: ['task:t1'], doneItems: { 'task:t1': task } });
    expect(listedItems({ open, done: [] }, taken, ALL, true).done).toEqual([task]);
    expect(listedItems({ open: [task], done: [] }, taken, ALL, true).done).toEqual([]);
  });

  it('narrows to a type and a project, No project included', () => {
    const rows = [item('a', 'pull', ['p1']), item('b', 'pull'), item('c', 'run', ['p1'])];
    const pick = (filter: Parameters<typeof listedItems>[2]) =>
      listedItems({ open: rows, done: [] }, visit(), filter, true).open.map((row) => row.key);
    expect(pick({ type: 'pull', project: null })).toEqual(['a', 'b']);
    expect(pick({ type: 'all', project: 'p1' })).toEqual(['a', 'c']);
    expect(pick({ type: 'pull', project: 'none' })).toEqual(['b']);
  });
});

describe('facetCounts', () => {
  it('counts an item under each project that holds it, and one no project holds under No project', () => {
    const rows = [item('a', 'pull', ['p1', 'p2']), item('b', 'session'), item('c', 'pull', ['p1'])];
    const counts = facetCounts(rows, ALL);
    expect(Object.fromEntries(counts.projects)).toEqual({ p1: 2, p2: 1, none: 1 });
    expect(counts.types).toMatchObject({ all: 3, pull: 2, session: 1, run: 0 });
  });
});

describe('currentItem', () => {
  const rows = [item('a', 'run'), item('b', 'run')];
  const none = { answered: new Set<string>(), done: [] };

  it('is the item the address names while it is listed, else the first', () => {
    expect(currentItem(rows, 'b', none)?.key).toBe('b');
    expect(currentItem(rows, 'gone', none)?.key).toBe('a');
    expect(currentItem([], null, none)).toBeNull();
  });

  // Another tab answered first: this tab's answer is refused, the session's
  // wait changes and so does its key. The pane keeps the session, so the
  // refusal is read on its card instead of vanishing with a jump to the first
  // item.
  const waiting = [
    item('approval:1', 'approval'),
    item('session:s1:2026-10-27T01:00:00.000Z', 'session'),
  ];

  it('stays with the session the address named when its wait changed under it', () => {
    expect(currentItem(waiting, 'session:s1:perm-abc', none)?.key).toBe(
      'session:s1:2026-10-27T01:00:00.000Z',
    );
  });

  it('moves on to the first once this visit answered or marked the occurrence', () => {
    for (const settled of [
      { answered: new Set(['session:s1:perm-abc']), done: [] },
      { answered: new Set<string>(), done: ['session:s1:perm-abc'] },
    ]) {
      expect(currentItem(waiting, 'session:s1:perm-abc', settled)?.key).toBe('approval:1');
    }
  });

  // The deck goes on to the card after the one answered, not back to the top:
  // a person working down the stack from the middle keeps their place.
  it('moves on to the item that followed the answered one, else the first', () => {
    const stack = [item('a', 'run'), item('c', 'run'), item('d', 'run')];
    const answered = { answered: new Set(['b']), done: [] };
    expect(currentItem(stack, 'b', { ...answered, following: { b: 'c' } })?.key).toBe('c');
    expect(currentItem(stack, 'b', { ...answered, following: { b: 'gone' } })?.key).toBe('a');
    expect(currentItem(stack, 'b', { ...answered, following: {} })?.key).toBe('a');
  });

  // Opened B in A/B/C/D, answered B, then answered C on its card: the address
  // still names B, and the deck goes on to D, not back to A.
  it('follows the chain past items that left one after another', () => {
    const left = [item('a', 'run'), item('d', 'run')];
    const settled = {
      answered: new Set(['b', 'c']),
      done: [],
      following: { a: 'b', b: 'c', c: 'd' },
    };
    expect(currentItem(left, 'b', settled)?.key).toBe('d');
    const loop = { ...settled, following: { b: 'c', c: 'b' } };
    expect(currentItem(left, 'b', loop)?.key).toBe('a');
  });
});

describe('the Bots facet', () => {
  it("counts a bot's notice with the bots' approvals", () => {
    const items = [item('botnotice:b:n', 'botNotice'), item('approval:1', 'approval')];
    expect(facetCounts(items, ALL).types.bots).toBe(2);
    const listed = listedItems(
      { open: items, done: [] },
      visit(),
      { type: 'bots', project: null },
      false,
    );
    expect(listed.open).toHaveLength(2);
  });

  it('opens from a link saved before its value was `bots`', () => {
    expect(inboxSearchSchema.parse({ type: 'approval' }).type).toBe('bots');
  });
});

/**
 * Pull requests are opt-in: while they are hidden, Type does not offer
 * them, and a link narrowed to them would list nothing under a Type the
 * menu cannot show, so it reads as All.
 */
describe('the Type facet while pull requests are hidden', () => {
  it('offers Pull requests only while they are shown', () => {
    expect(typesFor(false)).not.toContain('pull');
    expect(typesFor(true)).toContain('pull');
  });

  it('reads a link to Pull requests as All while they are hidden', () => {
    expect(offeredType('pull', false)).toBe('all');
    expect(offeredType('pull', true)).toBe('pull');
    expect(offeredType('bots', false)).toBe('bots');
  });
});
