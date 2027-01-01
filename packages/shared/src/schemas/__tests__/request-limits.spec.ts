import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import {
  GITHUB_EVENT_TYPES,
  GMAIL_EVENT_TYPES,
  SCHEDULE_MAX_DAY_OF_MONTH,
  SLACK_TRIGGER_CHANNELS_MAX,
} from '../../automations/catalog.js';
import {
  FLAG_KEY_MAX,
  flagSegmentKeySchema,
  MAX_FLAG_CONDITIONS,
  updateFeatureFlagSchema,
} from '../../feature-flags/schema.js';
import { SCOPES } from '../../scopes/index.js';
import { Duration } from '../../time/index.js';
import { API_TOKEN_NAME_MAX, createApiTokenSchema } from '../api-token.schema.js';
import { createAccessGrantSchema } from '../authz.schema.js';
import {
  AUTOMATION_RUNS_PER_HOUR_MAX,
  createAutomationSchema,
  GMAIL_TRACK_PHRASE_MAX,
  GMAIL_TRACK_RECONCILE_DAYS_MAX,
  GMAIL_TRACK_STATES_MAX,
  GMAIL_TRIGGER_QUERY_MAX,
  gmailTriggerInputSchema,
  MAX_AUTOMATION_REPOSITORIES,
  MAX_AUTOMATION_TRIGGERS,
  scheduleTriggerInputSchema,
  slackTriggerInputSchema,
  triggerPreviewSchema,
  updateAutomationSchema,
  updateAutomationSettingsSchema,
} from '../automation.schema.js';
import { CLOUD_AGENT_KEY_MAX, putCloudAgentCredentialSchema } from '../cloud-agent.schema.js';
import {
  addGithubTokenSchema,
  listInstallationRepositoriesQuerySchema,
  REPOSITORY_IDS_MAX,
  renameGithubTokenSchema,
} from '../github.schema.js';
import { hostFolderSearchQuerySchema, hostFoldersQuerySchema } from '../host.schema.js';
import {
  createOrganizationSchema,
  createWorkspaceSchema,
  listMembersSchema,
  ORGANIZATION_NAME_MAX,
  ORGANIZATION_SLUG,
  updateOrganizationSchema,
  updateWorkspaceSchema,
  WORKSPACE_NAME_MAX,
} from '../organization.schema.js';
import { FIELD_BOUNDS, MODEL_ID_MAX } from '../primitives.js';
import {
  ATTENTION_IDLE_SECONDS,
  changeEmailSchema,
  deleteAccountSchema,
  USERNAME_MAX_LENGTH,
  updateAttentionIdleSchema,
  updateProfileSchema,
} from '../profile.schema.js';
import { REVIEW_COMMENT_PATH_MAX, reviewLineCommentSchema } from '../pull-request.schema.js';
import { ROLE_DESCRIPTION_MAX, updateRoleSchema } from '../role.schema.js';
import { connectSlackSchema } from '../slack.schema.js';
import {
  findTaskColumnQuerySchema,
  findTaskCountsQuerySchema,
  listMilestonesQuerySchema,
  TASK_COLUMN_PROJECTS_MAX,
} from '../task.schema.js';
import { linkTelegramSchema, TELEGRAM_LABEL_MAX } from '../telegram.schema.js';
import { routeWhatsappChatsSchema, WHATSAPP_ROUTE_CHATS_MAX } from '../whatsapp.schema.js';
import { WORK_MILESTONES_MAX_LIMIT, workMilestonesQuerySchema } from '../work-analytics.schema.js';
import {
  heldAt,
  letters,
  limitsHeldBy,
  listOf,
  refusedAt,
  uuidAt,
} from './refused-at.spec-support.js';

interface Limit {
  field: string;
  max: number;
  schema: z.ZodType;
  holding: (size: number) => unknown;
}

const LIMITS: Limit[] = [
  {
    field: 'name',
    max: API_TOKEN_NAME_MAX,
    schema: createApiTokenSchema,
    holding: (size) => ({ name: letters(size), scopes: [SCOPES[0]] }),
  },
  {
    field: '',
    max: FLAG_KEY_MAX,
    schema: flagSegmentKeySchema,
    holding: letters,
  },
  {
    field: 'rules.0.conditions',
    max: MAX_FLAG_CONDITIONS,
    schema: updateFeatureFlagSchema,
    holding: (size) => ({
      enabled: true,
      rules: [
        {
          id: 'beta',
          conditions: Array.from({ length: size }, () => ({
            attribute: 'platform',
            operator: 'in',
            values: ['web'],
          })),
          serve: { value: true },
        },
      ],
      fallthrough: { value: false },
    }),
  },
  {
    field: 'name',
    max: ORGANIZATION_NAME_MAX,
    schema: createOrganizationSchema,
    holding: (size) => ({ name: letters(size) }),
  },
  {
    field: 'name',
    max: ORGANIZATION_NAME_MAX,
    schema: updateOrganizationSchema,
    holding: (size) => ({ name: letters(size) }),
  },
  {
    field: 'slug',
    max: ORGANIZATION_SLUG.max,
    schema: createOrganizationSchema,
    holding: (size) => ({ name: 'Acme', slug: letters(size) }),
  },
  {
    field: 'slug',
    max: ORGANIZATION_SLUG.max,
    schema: updateOrganizationSchema,
    holding: (size) => ({ slug: letters(size) }),
  },
  {
    field: 'path',
    max: REVIEW_COMMENT_PATH_MAX,
    schema: reviewLineCommentSchema,
    holding: (size) => ({ path: letters(size), line: 1, body: 'Rename it' }),
  },
  {
    field: 'description',
    max: ROLE_DESCRIPTION_MAX,
    schema: updateRoleSchema,
    holding: (size) => ({ description: letters(size) }),
  },
  {
    field: 'chatIds',
    max: WHATSAPP_ROUTE_CHATS_MAX,
    schema: routeWhatsappChatsSchema,
    holding: (size) => ({
      chatIds: Array.from({ length: size }, () => '34600@c.us'),
      route: 'none',
    }),
  },
];

interface Request {
  request: string;
  schema: z.ZodType;
  holding: (over: number) => unknown;
  fields: string[];
}

const email = (length: number) => `${letters(length - 'a@example.com'.length)}a@example.com`;

const automation = (over: number) => ({
  projectId: uuidAt(1),
  repositories: listOf(MAX_AUTOMATION_REPOSITORIES + over, (at) => ({
    installationId: uuidAt(1),
    githubRepoId: at + 1,
  })),
  hostId: uuidAt(2),
  name: letters(FIELD_BOUNDS.displayName.max + over),
  triggers: listOf(MAX_AUTOMATION_TRIGGERS + over, () => ({ source: 'webhook' })),
  prompt: 'Fix it',
  agent: 'claude-code',
  launch: { model: letters(MODEL_ID_MAX + over) },
  maxRunsPerHour: AUTOMATION_RUNS_PER_HOUR_MAX + over,
  version: 1,
});
const AUTOMATION_FIELDS = ['repositories', 'name', 'triggers', 'launch.model', 'maxRunsPerHour'];

const REQUESTS: Request[] = [
  {
    request: 'an automation made',
    schema: createAutomationSchema,
    holding: automation,
    fields: AUTOMATION_FIELDS,
  },
  {
    request: 'an automation changed',
    schema: updateAutomationSchema,
    holding: automation,
    fields: AUTOMATION_FIELDS,
  },
  {
    request: 'a week’s schedule',
    schema: scheduleTriggerInputSchema,
    holding: (over) => ({
      source: 'schedule',
      frequency: 'weekly',
      hour: 23 + over,
      minute: 59 + over,
      days: [...listOf(6 + over, () => 1), 6 + over],
      timezone: 'UTC',
    }),
    fields: ['hour', 'minute', 'days.7', 'days'],
  },
  {
    request: 'a month’s schedule',
    schema: scheduleTriggerInputSchema,
    holding: (over) => ({
      source: 'schedule',
      frequency: 'monthly',
      hour: 9,
      minute: 0,
      dayOfMonth: SCHEDULE_MAX_DAY_OF_MONTH + over,
      timezone: 'UTC',
    }),
    fields: ['dayOfMonth'],
  },
  {
    request: 'a preview of a GitHub trigger',
    schema: triggerPreviewSchema,
    holding: (over) => ({
      source: 'github',
      event: GITHUB_EVENT_TYPES[0],
      repositories: listOf(MAX_AUTOMATION_REPOSITORIES + over, (at) => at + 1),
      filter: { op: 'any' },
      days: 30 + over,
    }),
    fields: ['repositories', 'days'],
  },
  {
    request: 'a Gmail trigger',
    schema: gmailTriggerInputSchema,
    holding: (over) => ({
      source: 'gmail',
      event: GMAIL_EVENT_TYPES[0],
      connectionId: uuidAt(1),
      query: letters(GMAIL_TRIGGER_QUERY_MAX + over),
      track: {
        keyAfter: letters(GMAIL_TRACK_PHRASE_MAX + over),
        states: listOf(GMAIL_TRACK_STATES_MAX + over, (at) =>
          at === 0 ? letters(GMAIL_TRACK_PHRASE_MAX + over) : `state ${at}`,
        ),
        reconcileDays: GMAIL_TRACK_RECONCILE_DAYS_MAX + over,
      },
    }),
    fields: ['query', 'track.keyAfter', 'track.states.0', 'track.states', 'track.reconcileDays'],
  },
  {
    request: 'a Slack trigger',
    schema: slackTriggerInputSchema,
    holding: (over) => ({
      source: 'slack',
      channels: listOf(SLACK_TRIGGER_CHANNELS_MAX + over, (at) => `C${100 + at}`),
    }),
    fields: ['channels'],
  },
  {
    request: 'a deployment’s automation settings',
    schema: updateAutomationSettingsSchema,
    holding: (over) => ({
      maxRunsPerAutomationHour: 10_000 + over,
      maxRunsPerWorkspaceHour: 100_000 + over,
      liveRunsPerHost: 100 + over,
      staleTtlSeconds: Duration.days(7).toSeconds() + over,
      missedGraceSeconds: Duration.days(1).toSeconds() + over,
      maxRunSeconds: Duration.days(7).toSeconds() + over,
    }),
    fields: [
      'maxRunsPerAutomationHour',
      'maxRunsPerWorkspaceHour',
      'liveRunsPerHost',
      'staleTtlSeconds',
      'missedGraceSeconds',
      'maxRunSeconds',
    ],
  },
  {
    request: 'an access grant',
    schema: createAccessGrantSchema,
    holding: (over) => ({
      principalType: 'user',
      principalId: uuidAt(1),
      resourceType: letters(100 + over),
    }),
    fields: ['resourceType'],
  },
  {
    request: 'a cloud agent’s key',
    schema: putCloudAgentCredentialSchema,
    holding: (over) => ({ apiKey: letters(CLOUD_AGENT_KEY_MAX + over) }),
    fields: ['apiKey'],
  },
  {
    request: 'a GitHub token',
    schema: addGithubTokenSchema,
    holding: (over) => ({ label: letters(80 + over), token: letters(255 + over) }),
    fields: ['label', 'token'],
  },
  {
    request: 'a GitHub token’s new label',
    schema: renameGithubTokenSchema,
    holding: (over) => ({ label: letters(80 + over) }),
    fields: ['label'],
  },
  {
    request: 'the repositories read by id',
    schema: listInstallationRepositoriesQuerySchema,
    holding: (over) => ({ ids: listOf(REPOSITORY_IDS_MAX + over, (at) => at + 1).join(',') }),
    fields: ['ids'],
  },
  {
    request: 'a host’s folder',
    schema: hostFoldersQuerySchema,
    holding: (over) => ({ path: `/${letters(FIELD_BOUNDS.hostPath.max - 1 + over)}` }),
    fields: ['path'],
  },
  {
    request: 'a search of a host’s folders',
    schema: hostFolderSearchQuerySchema,
    holding: (over) => ({ q: letters(255 + over) }),
    fields: ['q'],
  },
  {
    request: 'a profile',
    schema: updateProfileSchema,
    holding: (over) => ({
      firstName: letters(100 + over),
      lastName: letters(100 + over),
      phone: letters(32 + over),
      jobTitle: letters(120 + over),
      username: letters(USERNAME_MAX_LENGTH + over),
    }),
    fields: ['firstName', 'lastName', 'phone', 'jobTitle', 'username'],
  },
  {
    request: 'a new e-mail',
    schema: changeEmailSchema,
    holding: (over) => ({
      newEmail: email(254 + over),
      callbackURL: `https://example.com/${letters(2048 - 'https://example.com/'.length + over)}`,
    }),
    fields: ['newEmail', 'callbackURL'],
  },
  {
    request: 'an account deleted',
    schema: deleteAccountSchema,
    holding: (over) => ({ confirmation: letters(254 + over) }),
    fields: ['confirmation'],
  },
  {
    request: 'the idle time attention ends at',
    schema: updateAttentionIdleSchema,
    holding: (over) => ({ seconds: ATTENTION_IDLE_SECONDS.max + over }),
    fields: ['seconds'],
  },
  {
    request: 'a search of the members',
    schema: listMembersSchema,
    holding: (over) => ({ search: letters(200 + over) }),
    fields: ['search'],
  },
  {
    request: 'a new workspace',
    schema: createWorkspaceSchema,
    holding: (over) => ({ name: letters(WORKSPACE_NAME_MAX + over) }),
    fields: ['name'],
  },
  {
    request: 'a renamed workspace',
    schema: updateWorkspaceSchema,
    holding: (over) => ({ name: letters(WORKSPACE_NAME_MAX + over) }),
    fields: ['name'],
  },
  ...[findTaskColumnQuerySchema, findTaskCountsQuerySchema, listMilestonesQuerySchema].map(
    (schema, at) => ({
      request: `the projects of ${['a column', 'the counts', 'the milestones'][at]}`,
      schema,
      holding: (over: number) => ({
        projectIds: listOf(TASK_COLUMN_PROJECTS_MAX + over, uuidAt).join(','),
        today: '2027-03-01',
      }),
      fields: ['projectIds'],
    }),
  ),
  {
    request: 'the milestones of the analytics',
    schema: workMilestonesQuerySchema,
    holding: (over) => ({
      from: '2027-03-01',
      to: '2027-03-02',
      timeZone: 'UTC',
      limit: WORK_MILESTONES_MAX_LIMIT + over,
    }),
    fields: ['limit'],
  },
  {
    request: 'a Telegram bot',
    schema: linkTelegramSchema,
    holding: (over) => ({
      hostId: uuidAt(1),
      token: `1:${letters(20)}`,
      label: letters(TELEGRAM_LABEL_MAX + over),
    }),
    fields: ['label'],
  },
];

/** Past its limit a value is refused at its field, before a column or a loop meets it. */
describe('A request’s limits', () => {
  it.each(LIMITS)('hold $field to $max', ({ field, max, schema, holding }) => {
    expect(refusedAt(schema, holding(max))).toEqual([]);
    expect(refusedAt(schema, holding(max + 1))).toEqual([field]);
  });

  it.each(REQUESTS)('hold every field of $request', ({ schema, holding, fields }) => {
    expect(limitsHeldBy(schema, holding)).toEqual(heldAt(...fields));
  });

  it('hold an organization’s slug to two characters at least', () => {
    const shortest = letters(ORGANIZATION_SLUG.min);
    expect(refusedAt(updateOrganizationSchema, { slug: shortest })).toEqual([]);
    expect(refusedAt(updateOrganizationSchema, { slug: shortest.slice(1) })).toEqual(['slug']);
  });

  it('hold a search of a host’s folders to two characters at least', () => {
    expect(refusedAt(hostFolderSearchQuerySchema, { q: 'ab' })).toEqual([]);
    expect(refusedAt(hostFolderSearchQuerySchema, { q: 'a' })).toEqual(['q']);
  });

  it('hold a Slack app to a bot token and a signing secret of Slack’s form', () => {
    const app = (token: string, secret: string) => ({
      botId: uuidAt(1),
      botToken: token,
      signingSecret: secret,
    });
    const [token, secret] = [`xoxb-${letters(250)}`, 'A'.repeat(32)];
    expect(refusedAt(connectSlackSchema, app(token, secret))).toEqual([]);
    expect(refusedAt(connectSlackSchema, app(`${token}a`, `${secret}A`))).toEqual([
      'botToken',
      'signingSecret',
    ]);
  });

  it('hold an organization to a name, and to a slug a URL can carry', () => {
    expect(refusedAt(createOrganizationSchema, { name: '' })).toEqual(['name']);
    expect(refusedAt(createOrganizationSchema, { name: 'Acme', slug: 'Acme Inc' })).toEqual([
      'slug',
    ]);
  });
});
