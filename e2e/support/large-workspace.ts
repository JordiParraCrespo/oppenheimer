import type { APIRequestContext } from '@playwright/test';
import { expect } from '@playwright/test';
import { query } from './db';

/**
 * A workspace with more rows than the console's caps, for checking a list or a
 * picker past them: the projects, milestones and bots a walk stops reading at
 * a thousand, and a page stops at a hundred. A list that worked with ten rows
 * on a local stack is checked here with one more than its cap
 * (`.agents/rules/edge-cases.md`, "A list is read past its cap").
 *
 * One row of each is made through the API, then copied in SQL with its own id,
 * name and order: made one by one through the API, this many rows trip its rate
 * limit. Names are zero-padded so a search for one names exactly one row.
 */

/** How many rows of each: past the thousand a walk reads. */
export const LARGE_WORKSPACE_ROWS = 1_050;

export interface LargeWorkspace {
  /** The project every milestone is filed under, made through the API. */
  ledger: { id: string; name: string };
  /** The project the projects walk (newest first) never reaches: the oldest. */
  farProject: { id: string; name: string; slug: string };
  /** The milestone the milestones walk (oldest first) never reaches: the newest. */
  farMilestone: { id: string; name: string };
  /** The bot the bots walk (by position) never reaches: the last. */
  farBot: { id: string; name: string };
}

const pad = (n: number) => String(n).padStart(4, '0');

async function post(api: APIRequestContext, path: string, data: Record<string, unknown>) {
  const answer = await api.post(`/api/v1/${path}`, { data });
  expect(answer.status(), await answer.text()).toBe(201);
  return ((await answer.json()) as { id: string }).id;
}

/** `count` copies of `table`'s row `templateId`, each with a new id and `fields` (SQL over `n`). */
async function copies(
  table: 'project' | 'bot' | 'milestone',
  templateId: string,
  count: number,
  fields: string,
): Promise<void> {
  await query(
    `INSERT INTO ${table}
     SELECT (jsonb_populate_record(NULL::${table}, to_jsonb(t) || jsonb_build_object('id', gen_random_uuid(), ${fields}))).*
       FROM ${table} t, generate_series(1, $2::int) AS n
      WHERE t.id = $1`,
    [templateId, count],
  );
}

/**
 * The id of the copy named `name` in `templateId`'s workspace. The database is
 * the stack's own and outlives a run, so every earlier run left a row by that
 * name in a workspace of its own.
 */
async function idOf(
  table: 'project' | 'bot' | 'milestone',
  templateId: string,
  name: string,
): Promise<string> {
  const rows = await query<{ id: string }>(
    `SELECT id FROM ${table}
      WHERE name = $2
        AND "organizationId" = (SELECT "organizationId" FROM ${table} WHERE id = $1)`,
    [templateId, name],
  );
  if (rows.length !== 1) throw new Error(`${table} "${name}" seeded ${rows.length} times`);
  return rows[0].id;
}

/**
 * Seeds the caller's workspace with {@link LARGE_WORKSPACE_ROWS} projects,
 * milestones and bots, and answers the one of each that sits past its walk.
 * `api` is the owner's signed-in request context.
 */
export async function seedLargeWorkspace(
  api: APIRequestContext,
  rows = LARGE_WORKSPACE_ROWS,
): Promise<LargeWorkspace> {
  const ledgerId = await post(api, 'projects', { name: 'Ledger', repositories: [] });
  // Project n is n seconds older than Ledger: the oldest is past the newest-first walk.
  await copies(
    'project',
    ledgerId,
    rows,
    `'name', 'Project ' || lpad(n::text, 4, '0'),
     'slug', 'project-' || lpad(n::text, 4, '0'),
     'createdAt', now() - n * interval '1 second',
     'updatedAt', now() - n * interval '1 second'`,
  );

  const firstMilestone = await post(api, 'milestones', {
    name: `Milestone ${pad(0)}`,
    projectId: ledgerId,
  });
  // Milestone n is n seconds newer: the newest is past the oldest-first walk.
  await copies(
    'milestone',
    firstMilestone,
    rows,
    `'name', 'Milestone ' || lpad(n::text, 4, '0'),
     'createdAt', now() + n * interval '1 second'`,
  );

  const firstBot = await post(api, 'bots', { provider: 'glm', name: `Helper ${pad(0)}` });
  await copies(
    'bot',
    firstBot,
    rows,
    `'name', 'Helper ' || lpad(n::text, 4, '0'),
     'position', n,
     'idempotencyKey', NULL,
     'createdAt', now() + n * interval '1 second'`,
  );

  const far = pad(rows);
  return {
    ledger: { id: ledgerId, name: 'Ledger' },
    farProject: {
      id: await idOf('project', ledgerId, `Project ${far}`),
      name: `Project ${far}`,
      slug: `project-${far}`,
    },
    farMilestone: {
      id: await idOf('milestone', firstMilestone, `Milestone ${far}`),
      name: `Milestone ${far}`,
    },
    farBot: { id: await idOf('bot', firstBot, `Helper ${far}`), name: `Helper ${far}` },
  };
}
