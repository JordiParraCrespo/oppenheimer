import type { ProjectGroup, SessionEntity } from '@oppenheimer/frontend-consumer';

/** One row of the sidebar's tree: a session, how far down it sits, and the sessions under it. */
export interface SessionNode {
  session: SessionEntity;
  depth: number;
  children: SessionNode[];
}

/**
 * A group's sessions as a tree: each under the session whose agent started it
 * (`parentSessionId`) when that session is in the same list, in the list's
 * order, and at the top otherwise, so a child whose parent is filtered out,
 * hidden or in another project is still drawn. The indent stops at
 * `maxDepth`: a deeper child (the API allows none) sits at its parent's.
 */
export function sessionTree(sessions: readonly SessionEntity[], maxDepth = 2): SessionNode[] {
  const listed = new Set(sessions.map((session) => session.id));
  const childrenOf = new Map<string, SessionEntity[]>();
  const roots: SessionEntity[] = [];
  for (const session of sessions) {
    const parent = session.parentSessionId;
    if (parent && parent !== session.id && listed.has(parent)) {
      childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), session]);
    } else {
      roots.push(session);
    }
  }
  // A cycle no write can make would leave its sessions out; drawn once each, they are never lost.
  const drawn = new Set<string>();
  function node(session: SessionEntity, depth: number): SessionNode {
    drawn.add(session.id);
    const under = (childrenOf.get(session.id) ?? []).filter((child) => !drawn.has(child.id));
    return {
      session,
      depth,
      children: under.map((child) => node(child, Math.min(depth + 1, maxDepth))),
    };
  }
  const tree = roots.map((session) => node(session, 0));
  for (const session of sessions) {
    if (!drawn.has(session.id)) tree.push(node(session, 0));
  }
  return tree;
}

/** Every session under a node, at any depth. */
export function descendantsOf(node: SessionNode): SessionEntity[] {
  return node.children.flatMap((child) => [child.session, ...descendantsOf(child)]);
}

/**
 * The sessions as the sidebar draws them, top to bottom: the tree flattened,
 * without the children a folded parent hides. A Shift-click spans this order,
 * so it never picks a row the reader cannot see.
 */
export function drawnSessions(
  sessions: readonly SessionEntity[],
  folded: ReadonlySet<string>,
): SessionEntity[] {
  const walk = (node: SessionNode): SessionEntity[] => [
    node.session,
    ...(folded.has(node.session.id) ? [] : node.children.flatMap(walk)),
  ];
  return sessionTree(sessions).flatMap(walk);
}

/**
 * Every row the sidebar draws, top to bottom: Pinned, then each project's.
 * None while the whole list is folded (`open`), nor a folded group's
 * (`closed`), nor a folded parent's children (`folded`).
 */
export function drawnRows({
  open,
  pinned,
  groups,
  closed,
  folded,
}: {
  open: boolean;
  pinned: readonly SessionEntity[];
  groups: readonly ProjectGroup[];
  closed: readonly string[];
  folded: ReadonlySet<string>;
}): SessionEntity[] {
  if (!open) return [];
  const unfolded = groups.filter(({ project }) => !closed.includes(project?.id ?? 'unfiled'));
  return [pinned, ...unfolded.map((group) => group.sessions)].flatMap((sessions) =>
    drawnSessions(sessions, folded),
  );
}

/**
 * A parent row's dot when its children are folded away: a hidden child that
 * waits on the reader wins over the parent's own done or unread, so a fold
 * never hides a question.
 */
export function foldedRowAttention<A extends string>(
  own: A | undefined,
  hiddenNeedsYou: boolean,
): A | 'needs-you' | undefined {
  return hiddenNeedsYou ? 'needs-you' : own;
}
