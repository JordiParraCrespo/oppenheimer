import type { SessionEntity } from '@oppenheimer/frontend-consumer';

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
