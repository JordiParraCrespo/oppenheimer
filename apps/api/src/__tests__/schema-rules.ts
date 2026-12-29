import inventory from './schema.inventory.json';

/**
 * The rules of `.agents/rules/database-design.md` that Postgres's own catalogue
 * answers exactly. `schema.integration.spec.ts` asks each one of the schema the
 * migrations build, and checks what breaks it today (`allowed`) both ways: a new
 * breach fails, and so does an entry that no longer breaks anything.
 */
interface SchemaRule {
  rule: string;
  /** One row for each place that breaks the rule, as `name`. */
  breaches: string;
  /** What the author of a new breach changes, and where the rule is written. */
  fix: string;
  /** Each breach that stays, and why; a bare list where one reason covers them all. */
  allowed: Record<string, string> | readonly string[];
}

/** Better Auth's tables keep the names and types its own SQL expects; `migrations` is TypeORM's. */
const NOT_OURS = `('account', 'invitation', 'member', 'oauthAccessToken', 'oauthApplication',
  'oauthConsent', 'organization', 'rateLimit', 'session', 'team', 'teamMember', 'user',
  'verification', 'migrations')`;

/** Our tables that have no column fitting `column`, a condition on `information_schema.columns`. */
const tablesWithout = (column: string) =>
  `SELECT t.table_name AS name
     FROM information_schema.tables t
    WHERE t.table_schema = 'public' AND t.table_name NOT IN ${NOT_OURS}
      AND NOT EXISTS (
        SELECT 1 FROM information_schema.columns c
         WHERE c.table_schema = 'public' AND c.table_name = t.table_name AND ${column})`;

const OUTLIVES_ITS_SUBJECT = 'the event outlives the task or milestone it is about';
const CONSOLE_CHAT = "the bot's own id for its console chat, else a channel conversation's";
const KEPT_FOR_THE_SWEEP = 'the row stays until the sweep has deleted its file';
const OF_A_HOST = "a host's, and a host is its owner's in every workspace";
const OF_A_PERSON = "a person's, the same in every workspace";
const OF_THE_DEPLOYMENT = "the deployment's own";
const KEPT_TO_REVERT = 'what EffortsAsCliLevels1791000000000 needs to revert';
const GLOBAL_ROLES = 'null is a global role, which holds in every workspace';
const NOT_YET = 'not yet, and the parent has the unique on ("organizationId", "id") it needs';

export const SCHEMA_RULES: readonly SchemaRule[] = [
  {
    rule: 'gives a foreign key to every uuid that names a row of another table',
    breaches: `
      SELECT t.relname || '.' || a.attname AS name
        FROM pg_attribute a JOIN pg_class t ON t.oid = a.attrelid
       WHERE t.relnamespace = 'public'::regnamespace AND t.relkind = 'r'
         AND a.atttypid = 'uuid'::regtype AND a.attname <> 'id'
         AND NOT EXISTS (
           SELECT 1 FROM pg_constraint k
            WHERE k.contype = 'f' AND k.conrelid = a.attrelid AND a.attnum = ANY (k.conkey))`,
    fix: 'add the FOREIGN KEY with the ON DELETE you mean, or list it in schema-rules.ts with the reason its migration gives (database-design.md#Foreign keys)',
    allowed: {
      'access_grant.grantedBy':
        'no reason found in its entity or migration; the id stays after that account goes',
      'access_grant.principalId': 'polymorphic over principalType',
      'access_grant.resourceId': 'polymorphic over resourceType',
      'automation_revision.hostId':
        'unpairing a host pauses the automation, and its revisions are history',
      'automation_trigger_subject.organizationId': "a copy of its trigger's, which cascades here",
      'bot_attachment.botId': KEPT_FOR_THE_SWEEP,
      'bot_attachment.organizationId': KEPT_FOR_THE_SWEEP,
      'bot_follow_up.conversationId': CONSOLE_CHAT,
      'bot_goal_end.goalId': 'the ledger outlives the goal that ended',
      'bot_host_conversation.claudeConversationId': "Claude Code's id, not one of ours",
      'bot_host_conversation.conversationId': CONSOLE_CHAT,
      'bot_message.botId': "a copy of its conversation's, which cascades here",
      'bot_subscription.resourceId': 'polymorphic over resourceKind',
      'bot_subscription.terminalWatchId': 'a subscription that outlives the watch stops matching',
      'bot_turn.chainId': 'a correlation id: the first turn of the chain',
      'bot_turn_time.automationRunId': 'the ledger outlives the run, which is purged first',
      'bot_turn_time.turnId': 'the ledger outlives the turn, which a clear deletes',
      'feature_flag.updatedBy': 'as feature_flag_change.actorId',
      'feature_flag_change.actorId': 'the history of a kill switch outlives the account',
      'feature_flag_segment.updatedBy': 'as feature_flag_change.actorId',
      'mail_send.approvalId': 'the record outlives the approval, which a clear deletes',
      'plan_event.actorAgentId': 'agents have no table yet',
      'plan_event.milestoneId': OUTLIVES_ITS_SUBJECT,
      'plan_event.projectId': OUTLIVES_ITS_SUBJECT,
      'plan_event.subjectId': OUTLIVES_ITS_SUBJECT,
      'session_attention.spanId': "the console's id for one drawing of the pane",
    },
  },
  {
    rule: 'keeps a reference between two tables of a workspace inside it',
    breaches: `
      WITH tenant AS (
        SELECT attrelid AS "table", attnum FROM pg_attribute
         WHERE attname = 'organizationId' AND NOT attisdropped)
      SELECT k.conname AS name
        FROM pg_constraint k
        JOIN tenant child ON child."table" = k.conrelid
        JOIN tenant parent ON parent."table" = k.confrelid
       WHERE k.contype = 'f' AND child.attnum <> ALL (k.conkey)`,
    fix: 'reference the parent on ("organizationId", "id"), so that no row can point into another workspace (database-design.md#Foreign keys)',
    allowed: {
      FK_user_role_role: GLOBAL_ROLES,
      FK_work_session_cwd_checkout: "on the session's own id, which is narrower still",
      FK_invitation_team: "Better Auth's own table",
      FK_whatsapp_message_switches_to_bot: "intake resolves the name among the owner's own bots",
      FK_bot_conversation_summary_message: 'the write picks the message in the same workspace',
      FK_automation_current_revision: NOT_YET,
      FK_automation_run_inbound_event: NOT_YET,
      FK_automation_run_trigger: NOT_YET,
      FK_automation_trigger_subject_trigger: NOT_YET,
      FK_mail_send_bot: NOT_YET,
      FK_mail_send_connection: NOT_YET,
      FK_pull_request_review_session_installation: NOT_YET,
      FK_telegram_message_bot: NOT_YET,
      FK_watched_repository_installation: NOT_YET,
      FK_whatsapp_chat_grant_granted_by_bot: NOT_YET,
      FK_whatsapp_message_bot: NOT_YET,
      FK_bot_attachment_message: 'not yet, and bot_message lacks that unique',
    },
  },
  {
    rule: 'puts the workspace on every table that holds its data',
    breaches: tablesWithout(
      `c.column_name = 'organizationId' AND c.data_type = 'uuid' AND c.is_nullable = 'NO'`,
    ),
    fix: 'add "organizationId" uuid NOT NULL, even where a parent has it, or list the table in schema-rules.ts with whose it is (database-design.md#Multi-tenancy)',
    allowed: {
      api_token: OF_A_PERSON,
      credential_cutoff: OF_A_PERSON,
      effort_level_backup: KEPT_TO_REVERT,
      feature_flag: OF_THE_DEPLOYMENT,
      feature_flag_change: OF_THE_DEPLOYMENT,
      feature_flag_segment: OF_THE_DEPLOYMENT,
      github_token: OF_A_PERSON,
      github_token_pin: OF_A_PERSON,
      github_user_grant: OF_A_PERSON,
      host: "its owner's; what runs on it carries the workspace",
      host_event: OF_A_HOST,
      host_inventory: OF_A_HOST,
      host_network: OF_A_HOST,
      host_pairing_token: OF_A_HOST,
      host_presence: OF_A_HOST,
      inbound_delivery: 'a webhook as it arrived, before anyone knows whose it is',
      outbox_message: "every module's events, which only the relay reads",
      role: GLOBAL_ROLES,
      role_catalog_version: "the global roles' one version",
      user_role: GLOBAL_ROLES,
      user_role_version: OF_A_PERSON,
      user_settings: OF_A_PERSON,
      work_session_event: 'read only through its session, which carries it',
    },
  },
  {
    rule: 'dates every row with createdAt',
    breaches: tablesWithout(
      `c.column_name = 'createdAt' AND c.data_type = 'timestamp with time zone'
         AND c.is_nullable = 'NO' AND c.column_default = 'now()'`,
    ),
    fix: 'add "createdAt" timestamptz NOT NULL DEFAULT now() (database-design.md#Timestamps and lifecycle)',
    allowed: {
      automation_trigger_subject: 'written with its trigger, which is dated',
      bot_memory_dream: 'one row a bot: "createdAt" is its latest dream\'s, null before the first',
      effort_level_backup: KEPT_TO_REVERT,
      inbound_delivery: 'dated by "receivedAt"',
      inbound_event: 'dated by "receivedAt"',
      plan_event: 'dated by "occurredAt"',
      role_catalog_version: 'a counter',
      user_role_version: 'a counter',
      work_session_event: 'dated by "recordedAt"',
    },
  },
  {
    rule: 'limits every varchar, and has no float, json or enum type',
    breaches: `
      SELECT table_name || '.' || column_name AS name
        FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name NOT IN ${NOT_OURS}
         AND (data_type IN ('json', 'money', 'real', 'double precision', 'USER-DEFINED')
              OR (data_type = 'character varying' AND character_maximum_length IS NULL))`,
    fix: 'use varchar(n) for text with a limit and text without one, bigint or numeric for money, jsonb, and varchar(n) with a CHECK for a closed set (database-design.md#Columns and types)',
    // No reason found. All but `session_checkout.startCommit` are in the initial
    // schema, and a CHECK limits what some of them take.
    allowed: inventory.unlimitedVarchars,
  },
  {
    rule: 'names every table, column, constraint and index the one way',
    breaches: `
      WITH ours AS (
        SELECT oid, relname FROM pg_class
         WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND relname <> 'migrations')
      SELECT relname AS name FROM ours
       WHERE relname !~ '^[a-z][a-z0-9_]*$' AND relname NOT IN ${NOT_OURS}
      UNION ALL
      SELECT relname || '.' || attname FROM ours JOIN pg_attribute ON attrelid = ours.oid
       WHERE attnum > 0 AND NOT attisdropped AND attname !~ '^[a-z][a-zA-Z0-9]*$'
      UNION ALL
      SELECT conname FROM ours JOIN pg_constraint ON conrelid = ours.oid
       WHERE conname !~ ('^(PK|FK|UQ|CHK)_' || relname || '(_|$)')
      UNION ALL
      SELECT i.relname
        FROM ours JOIN pg_index ON indrelid = ours.oid JOIN pg_class i ON i.oid = indexrelid
       WHERE i.relname !~ ('^(PK|UQ|IDX)_' || ours.relname || '(_|$)')`,
    fix: 'name a table in snake_case, a column in camelCase, and a constraint or index PK_, FK_, UQ_, CHK_ or IDX_ and then its table (database-design.md#Naming)',
    allowed: [],
  },
  {
    rule: 'keeps no index that a longer one already serves',
    breaches: `
      SELECT DISTINCT i.relname AS name
        FROM pg_index short
        JOIN pg_index long ON long.indrelid = short.indrelid
         AND starts_with(long.indkey::text, short.indkey::text || ' ')
         AND starts_with(long.indclass::text, short.indclass::text || ' ')
        JOIN pg_class i ON i.oid = short.indexrelid
       WHERE i.relnamespace = 'public'::regnamespace AND NOT short.indisunique
         AND num_nonnulls(short.indpred, short.indexprs, long.indpred, long.indexprs) = 0`,
    fix: 'drop it: an index on (a, b) also serves the reads on a (database-design.md#Indexes)',
    allowed: {
      IDX_github_installation_organization: 'not yet: UQ_github_installation_organization_id',
      IDX_project_organization: 'not yet: UQ_project_organization_id and _slug',
      IDX_user_role_userId: 'not yet: IDX_user_role_user_org',
    },
  },
];

/** What TypeORM would still run on the migrated schema, where an entity says less than its migration. */
export const UNMIRRORED: readonly string[] = inventory.unmirrored;

/** What an entity cannot define as its migration did, because TypeORM has no words for it. */
export const BEYOND_TYPEORM: Readonly<Record<string, string>> = {
  UQ_watched_repository: '`@Unique` has no NULLS NOT DISTINCT',
};
