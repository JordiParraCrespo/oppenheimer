import { apiError } from './api-error';
import { deadline } from './deadline';
import type { OppenheimerConnection } from './store';

/**
 * Sessions on the person's own hosts that wait on them (its agent asks a
 * question or a permission, or it failed), read from the Oppenheimer API they
 * connected, with the token they gave it, and counted on the badge.
 */

/** The fields of a `GET /api/v1/sessions` row this reads; the rest are ignored. */
export interface RunnerSessionRow {
  id: string;
  state: string;
  cloudSessionId: string | null;
}

/** How many pages one look reads, 100 sessions each, as the cloud tracking does. */
const MAX_PAGES = 10;

/** The API's list of the workspace's open sessions, from the origin the person connected. */
export function runnerSessionsUrl(connection: OppenheimerConnection, cursor: string | null) {
  const url = new URL('/api/v1/sessions', new URL(connection.apiUrl).origin);
  url.searchParams.set('resolved', 'false');
  url.searchParams.set('limit', '100');
  if (cursor) url.searchParams.set('cursor', cursor);
  return url.href;
}

/** The rows of one page, or null when the body is not a session list. */
export function runnerSessionPage(
  body: unknown,
): { rows: RunnerSessionRow[]; nextCursor: string | null } | null {
  const page = body as { data?: unknown; meta?: { nextCursor?: unknown } } | null;
  if (!page || !Array.isArray(page.data)) return null;
  const rows = page.data.filter(isRow);
  const next = page.meta?.nextCursor;
  return { rows, nextCursor: typeof next === 'string' && next ? next : null };
}

function isRow(row: unknown): row is RunnerSessionRow {
  const candidate = row as Partial<RunnerSessionRow> | null;
  return typeof candidate?.id === 'string' && typeof candidate.state === 'string';
}

/**
 * How many runner sessions wait on the person: the badge's share of them. A
 * cloud run is left out: the extension already counts it from claude.ai.
 */
export function waitingCount(rows: readonly RunnerSessionRow[]): number {
  return rows.filter((row) => !row.cloudSessionId && row.state === 'waiting-on-you').length;
}

/**
 * Reads the open sessions, page by page, up to the page cap. Throws with what the API said, as the report does.
 */
export async function fetchRunnerSessions(
  connection: OppenheimerConnection,
): Promise<RunnerSessionRow[]> {
  const rows: RunnerSessionRow[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const response = await fetch(runnerSessionsUrl(connection, cursor), {
      headers: { Authorization: `Bearer ${connection.token}` },
      signal: deadline(),
    });
    if (!response.ok) throw await apiError(response);
    const parsed = runnerSessionPage(await response.json());
    if (!parsed) throw new Error('not a session list');
    rows.push(...parsed.rows);
    cursor = parsed.nextCursor;
    if (!cursor) break;
  }
  return rows;
}
