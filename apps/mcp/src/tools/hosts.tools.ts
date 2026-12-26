import { LIST_CURSOR_MAX, PAGINATION, PROJECTS_QUERY_MAX } from '@oppenheimer/shared';
import { z } from 'zod';
import { defineTool } from './tool';

/** `list_projects`'s arguments as `GET /projects` reads them. */
export function listProjectsQuery(args: { query?: string; cursor?: string; limit?: number }) {
  return {
    q: args.query?.trim() || undefined,
    cursor: args.cursor,
    limit: args.limit ?? 50,
  };
}

/** How a tool over a list paged by cursor takes its page. */
const pageArguments = {
  cursor: z
    .string()
    .max(LIST_CURSOR_MAX)
    .optional()
    .describe('A page’s `meta.nextCursor`, for the next'),
  limit: z
    .number()
    .int()
    .min(1)
    .max(PAGINATION.MAX_LIMIT)
    .optional()
    .describe(`Page size, max ${PAGINATION.MAX_LIMIT}`),
};

export const hostTools = [
  defineTool({
    name: 'whoami',
    title: 'Who am I',
    description:
      'Describe the credential this server is using: which user it acts as, the permissions it was granted, and what those amount to after the user’s roles are applied. Call this first when a tool you expected is missing.',
    requiredScopes: [],
    inputSchema: z.object({}),
    annotations: { readOnlyHint: true, idempotentHint: true },
    handler: (_args, { client }) => client.currentCredential(),
  }),

  defineTool({
    name: 'list_hosts',
    title: 'List hosts',
    description:
      'List the machines sessions run on: each host’s id and name, whether it is online, its OS and how many sessions it is running. Use a host’s id with start_session. Without arguments it answers every host as one array. For an account with many, pass `limit`: the hosts come a page at a time in `data`, newest first, and while `meta.nextCursor` is not null there are more: pass it as `cursor`.',
    requiredScopes: ['hosts:read'],
    inputSchema: z.object(pageArguments),
    annotations: { readOnlyHint: true, idempotentHint: true },
    handler: ({ cursor, limit }, { client }) =>
      cursor === undefined && limit === undefined
        ? client.get('/hosts')
        : client.get('/hosts/page', { cursor, limit }),
  }),

  defineTool({
    name: 'list_projects',
    title: 'List projects',
    description:
      'List projects a page at a time, newest first: each one’s id, name, repositories (owner/name, which one is the default), default host and default agent in `data`; `meta.total` is how many match in all. While `meta.nextCursor` is not null there are more: pass it as `cursor` for the next page. To find one project, pass `query` (part of its name or of a repository’s owner/name) rather than reading every page. A session or an automation works in one of a project’s repositories.',
    requiredScopes: ['projects:read'],
    inputSchema: z.object({
      query: z
        .string()
        .max(PROJECTS_QUERY_MAX)
        .optional()
        .describe('Only projects whose name or a repository contains this'),
      ...pageArguments,
    }),
    annotations: { readOnlyHint: true, idempotentHint: true },
    handler: (args, { client }) => client.get('/projects', listProjectsQuery(args)),
  }),
];
