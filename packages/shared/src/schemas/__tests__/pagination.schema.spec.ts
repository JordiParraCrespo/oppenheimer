import { describe, expect, it } from 'vitest';
import { PAGINATION } from '../../constants/index';
import {
  AUTOMATIONS_MAX_LIMIT,
  AUTOMATIONS_QUERY_MAX,
  listAutomationRunsQuerySchema,
  listAutomationsQuerySchema,
  listBotRoutinesQuerySchema,
  listRoutinesQuerySchema,
  RUNS_LIMIT_MAX,
} from '../automation.schema.js';
import {
  BOT_APPROVALS_PAGE_MAX,
  BOT_CONVERSATION_PAGE_MAX,
  BOT_FOLLOW_UPS_PAGE_MAX,
  BOT_REVISIONS_PAGE_MAX,
  BOTS_QUERY_MAX,
  findBotApprovalsSchema,
  findBotConversationSchema,
  findBotDocumentRevisionsSchema,
  findBotFollowUpsSchema,
  findPersonFactsSchema,
  listBotsQuerySchema,
  PERSON_FACTS_PAGE_MAX,
} from '../bot.schema.js';
import {
  GITHUB_LISTING_PAGE_MAX,
  INSTALLATION_REPOSITORIES_QUERY_MAX,
  listInstallationRepositoriesQuerySchema,
  listRepositoryBranchesQuerySchema,
} from '../github.schema.js';
import { hostTimelineQuerySchema } from '../host.schema.js';
import { findInboxReportsSchema, INBOX_REPORTS_PAGE_MAX } from '../inbox.schema.js';
import { findScheduledMailSchema, SCHEDULED_MAIL_PAGE_MAX } from '../mail.schema.js';
import {
  LIST_CURSOR_MAX,
  listPageSchema,
  paginationSchema,
  SHORT_LIST_CURSOR_MAX,
} from '../pagination.schema.js';
import { listProjectsQuerySchema, PROJECTS_QUERY_MAX } from '../project.schema.js';
import {
  findRepositoriesQuerySchema,
  REPOSITORIES_MAX_LIMIT,
  REPOSITORIES_QUERY_MAX,
} from '../pull-request.schema.js';
import {
  listSessionEventsQuerySchema,
  listSessionsQuerySchema,
  SESSIONS_QUERY_MAX,
} from '../session.schema.js';
import { findCloudChatSchema } from '../session-cloud-chat.schema.js';
import {
  listSessionTranscriptQuerySchema,
  SESSION_TRANSCRIPT_CURSOR_MAX,
  SESSION_TRANSCRIPT_PAGE_MAX,
} from '../session-transcript.schema.js';
import {
  findTaskColumnQuerySchema,
  listMilestonesQuerySchema,
  listTasksQuerySchema,
  MILESTONES_QUERY_MAX,
  TASK_COLUMN_PAGE_MAX,
  TASK_LIST_PAGE_MAX,
} from '../task.schema.js';
import {
  findWhatsappChatRoutesSchema,
  WHATSAPP_CHATS_MAX_LIMIT,
  WHATSAPP_CHATS_QUERY_MAX,
} from '../whatsapp.schema.js';
import { letters, limitsHeldBy } from './refused-at.spec-support.js';

// A page past what Postgres can read as an OFFSET reached the query and
// answered a 500; it is a 400 at the schema, on every offset list and the runs.
describe.each([
  ['an offset list', paginationSchema],
  ['the runs list', listAutomationRunsQuerySchema],
] as const)('the page on %s', (_, schema) => {
  it('takes the last page and refuses the one after it', () => {
    expect(schema.safeParse({ page: String(PAGINATION.MAX_PAGE) }).success).toBe(true);
    expect(schema.safeParse({ page: String(PAGINATION.MAX_PAGE + 1) }).success).toBe(false);
  });

  it('refuses a page that overflows the offset', () => {
    expect(schema.safeParse({ page: '100000000000000000000' }).success).toBe(false);
  });
});

// What breaks one: a query of its own that lost the bound, so one request reads the whole table.
describe('one page of a list', () => {
  const limit = PAGINATION.MAX_LIMIT;
  const cursor = SHORT_LIST_CURSOR_MAX;

  it.each([
    ['a page by number', paginationSchema, { limit }],
    ['a page by cursor', listPageSchema, { limit, cursor: LIST_CURSOR_MAX }],
    [
      'automations',
      listAutomationsQuerySchema,
      { limit: AUTOMATIONS_MAX_LIMIT, q: AUTOMATIONS_QUERY_MAX },
    ],
    [
      'routines',
      listRoutinesQuerySchema,
      { limit: AUTOMATIONS_MAX_LIMIT, q: AUTOMATIONS_QUERY_MAX },
    ],
    ['a bot’s routines', listBotRoutinesQuerySchema, { limit: AUTOMATIONS_MAX_LIMIT }],
    ['runs', listAutomationRunsQuerySchema, { limit: RUNS_LIMIT_MAX }],
    ['bots', listBotsQuerySchema, { q: BOTS_QUERY_MAX, page: 10_000, limit }],
    [
      'a document’s revisions',
      findBotDocumentRevisionsSchema,
      { limit: BOT_REVISIONS_PAGE_MAX, cursor },
    ],
    ['follow-ups', findBotFollowUpsSchema, { limit: BOT_FOLLOW_UPS_PAGE_MAX, cursor }],
    ['a conversation', findBotConversationSchema, { limit: BOT_CONVERSATION_PAGE_MAX }],
    ['approvals', findBotApprovalsSchema, { limit: BOT_APPROVALS_PAGE_MAX, cursor }],
    ['facts about a person', findPersonFactsSchema, { limit: PERSON_FACTS_PAGE_MAX, cursor }],
    [
      'an installation’s repositories',
      listInstallationRepositoriesQuerySchema,
      { q: INSTALLATION_REPOSITORIES_QUERY_MAX, page: GITHUB_LISTING_PAGE_MAX, limit },
    ],
    [
      'branches',
      listRepositoryBranchesQuerySchema,
      { q: INSTALLATION_REPOSITORIES_QUERY_MAX, page: GITHUB_LISTING_PAGE_MAX, limit },
    ],
    ['a host’s timeline', hostTimelineQuerySchema, { before: 200, limit: 100 }],
    ['reports', findInboxReportsSchema, { limit: INBOX_REPORTS_PAGE_MAX, cursor }],
    ['scheduled mail', findScheduledMailSchema, { limit: SCHEDULED_MAIL_PAGE_MAX, cursor }],
    ['projects', listProjectsQuerySchema, { q: PROJECTS_QUERY_MAX, cursor, limit }],
    [
      'repositories',
      findRepositoriesQuerySchema,
      { limit: REPOSITORIES_MAX_LIMIT, q: REPOSITORIES_QUERY_MAX },
    ],
    ['sessions', listSessionsQuerySchema, { limit, cursor, q: SESSIONS_QUERY_MAX }],
    ['a session’s events', listSessionEventsQuerySchema, { limit }],
    ['a cloud chat', findCloudChatSchema, { limit: 1000 }],
    [
      'a transcript',
      listSessionTranscriptQuerySchema,
      { cursor: SESSION_TRANSCRIPT_CURSOR_MAX, limit: SESSION_TRANSCRIPT_PAGE_MAX },
    ],
    ['tasks', listTasksQuerySchema, { limit: TASK_LIST_PAGE_MAX, cursor }],
    ['a column of tasks', findTaskColumnQuerySchema, { limit: TASK_COLUMN_PAGE_MAX, cursor }],
    ['milestones', listMilestonesQuerySchema, { q: MILESTONES_QUERY_MAX, cursor, limit }],
    [
      'WhatsApp chats',
      findWhatsappChatRoutesSchema,
      { limit: WHATSAPP_CHATS_MAX_LIMIT, q: WHATSAPP_CHATS_QUERY_MAX },
    ],
  ])('holds %s to its limits', (_, schema, limits) => {
    const numbers = ['limit', 'page'];
    const query = (over: number) =>
      Object.fromEntries(
        Object.entries(limits).map(([field, max]) => [
          field,
          numbers.includes(field) ? String(max + over) : letters(max + over),
        ]),
      );
    const { atTheLimit, onePast } = limitsHeldBy(schema, query);
    expect(atTheLimit).toEqual([]);
    expect(onePast.sort()).toEqual(Object.keys(limits).sort());
  });
});
