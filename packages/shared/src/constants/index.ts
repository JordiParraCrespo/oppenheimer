export const PAGINATION = {
  DEFAULT_PAGE: 1,
  /**
   * The last page an offset list takes: past it a `page` is a 400, not an
   * `OFFSET` Postgres cannot read. A million pages of the largest limit is
   * 100 million rows, past any list a workspace holds.
   */
  MAX_PAGE: 1_000_000,
  DEFAULT_LIMIT: 20,
  MAX_LIMIT: 100,
} as const;

/**
 * The shortest password a *new* credential may be, from the MVP screens
 * ("Twelve characters minimum."). It governs every route that sets a password —
 * sign-up, reset, change, accepting an invitation — and Better Auth's own
 * `minPasswordLength`, so the server refuses what the form refuses rather than
 * leaving the rule to the client. Signing *in* is not bound by it
 * (`loginSchema` says why).
 */
export const PASSWORD_MIN_LENGTH = 12;

/**
 * The floor accounts created before {@link PASSWORD_MIN_LENGTH} were held to,
 * and the only thing signing *in* checks a length against.
 * It moves only if every such account has been migrated.
 */
export const PASSWORD_LEGACY_MIN_LENGTH = 8;

export const ROLES = {
  /** Platform super administrator: full access + Better Auth admin plugin powers. */
  SUPERADMIN: 'superadmin',
  ADMIN: 'admin',
  USER: 'user',
  /**
   * Tenant administrator. Only ever assigned **scoped to an organization**
   * (`user_role.organizationId`); its grants (`SYSTEM_ROLE_PERMISSIONS.owner`)
   * stop at that organization's edge.
   */
  OWNER: 'owner',
} as const;

/**
 * The roles an account holds on the whole deployment (`user.role`): what Better
 * Auth's admin plugin knows and `/admin` may give. The subset of {@link ROLES}
 * without `owner`, which exists only inside an organization.
 */
export const PLATFORM_ROLES = {
  SUPERADMIN: ROLES.SUPERADMIN,
  ADMIN: ROLES.ADMIN,
  USER: ROLES.USER,
} as const;

export type PlatformRole = (typeof PLATFORM_ROLES)[keyof typeof PLATFORM_ROLES];

/** The platform roles that administer the deployment. */
export const PLATFORM_ADMIN_ROLES = [PLATFORM_ROLES.SUPERADMIN, PLATFORM_ROLES.ADMIN] as const;

/**
 * Roles seeded by the platform. System roles cannot be renamed or deleted
 * through the API so the application's own authorization keeps working.
 */
export const SYSTEM_ROLES = [ROLES.SUPERADMIN, ROLES.ADMIN, ROLES.OWNER, ROLES.USER] as const;

/**
 * The system roles that stand for a membership: an organization's owners and
 * admins hold `owner` scoped to it, every other member holds `user` there. A
 * member holds exactly one of them in each organization they belong to.
 */
export const MEMBERSHIP_ROLES = [ROLES.OWNER, ROLES.USER] as const;

/**
 * Organization-level roles from the Better Auth organization plugin. Unlike the
 * global {@link ROLES} above (which govern the app's own REST routes via CASL),
 * these gate organization/member/workspace management within a single org.
 */
export const ORGANIZATION_ROLES = {
  OWNER: 'owner',
  ADMIN: 'admin',
  MEMBER: 'member',
} as const;

export const QUEUE_NAMES = {
  EMAIL: 'email',
  /** The daily purge of host networks and timeline past their retention. */
  HOST_RETENTION: 'host-retention',
  /** Normalise a stored webhook delivery and publish it to its consumers. */
  INBOUND_EVENTS: 'inbound-events',
  /** Run the dispatch-time guards of an automation run and start its session. */
  AUTOMATION_RUNS: 'automation-runs',
  /** The one-minute tick that fires due schedule triggers. */
  AUTOMATION_SCHEDULES: 'automation-schedules',
  /** The nightly purge of inbound events and old automation runs. */
  AUTOMATION_RETENTION: 'automation-retention',
  /** The daily purge of delivered outbox rows past their retention. */
  OUTBOX_RETENTION: 'outbox-retention',
  /** Run one bot turn on its provider's engine, then start the bot's next queued one. */
  BOT_TURNS: 'bot-turns',
  /**
   * Run one turn nobody waits on (a goal's continuation, a loop's run, a
   * routine's): its own queue and workers, so a turn that runs for hours
   * never holds the slots a person's message waits on.
   */
  BOT_BACKGROUND_TURNS: 'bot-background-turns',
  /** Carry out a call its bot's owner approved, then queue the turn that reports it. */
  BOT_APPROVALS: 'bot-approvals',
  /** Fold a bot's oldest messages into its conversation summary, once they pass the history budget. */
  BOT_SUMMARIES: 'bot-summaries',
  /** Rewrite a bot's own memory with its model: merged, deduplicated, checked against the chat. */
  BOT_DREAMS: 'bot-dreams',
  /** The silent check, a few minutes after a bot hands a session a task, that the task got going. */
  BOT_STALL_CHECKS: 'bot-stall-checks',
  /** A look a bot asked for with `check_back`, at work it delegated or waits on, due at its time. */
  BOT_CHECK_BACKS: 'bot-check-backs',
  /**
   * A line typed into a session for its own agent once it is at its prompt: a
   * pull request it watches moved, or a time it set came.
   */
  SESSION_WAKES: 'session-wakes',
  /**
   * Checks a live session once it has sat quiet past the unattended threshold and publishes a
   * change event so every connected client sees it become unattended right on time.
   */
  SESSION_IDLE_CHECKS: 'session-idle-checks',
  /**
   * A reply typed in a Claude Code cloud session's chat that its Stop hook did
   * not take in time, sent from a host signed in to the session's claude.ai
   * account so it wakes the session.
   */
  CLOUD_REPLY_WAKES: 'cloud-reply-wakes',
  /** The daily sweep of chat images: uploads never sent, and those whose message is gone. */
  BOT_ATTACHMENT_RETENTION: 'bot-attachment-retention',
  /** The one-minute tick that sends scheduled bot mail and reads the mail routines watch. */
  MAIL_MINUTE: 'mail-minute',
  /**
   * The stored pull requests of watched repositories: the one-minute tick
   * that claims the repositories due a reconcile, each repository's
   * reconcile, and the refresh of one pull request a webhook asks for.
   */
  PULL_REQUEST_SYNC: 'pull-request-sync',
} as const;
