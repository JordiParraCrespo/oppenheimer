/** Where a walk down a board's labels stands: the last row's name and id. */
export interface TaskLabelCursor {
  key: string;
  id: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The cursor as the client holds it, for the project whose labels are listed. */
export function encodeTaskLabelCursor(projectId: string, after: TaskLabelCursor): string {
  return Buffer.from(JSON.stringify([projectId, after.key, after.id])).toString('base64url');
}

/** The place a cursor names, or null when it is not one of this project's. */
export function decodeTaskLabelCursor(text: string, projectId: string): TaskLabelCursor | null {
  try {
    const parts: unknown = JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));
    if (!Array.isArray(parts) || parts.length !== 3) return null;
    const [scope, key, id] = parts;
    if (scope !== projectId || typeof key !== 'string' || typeof id !== 'string') return null;
    return UUID.test(id) ? { key, id } : null;
  } catch {
    return null;
  }
}
