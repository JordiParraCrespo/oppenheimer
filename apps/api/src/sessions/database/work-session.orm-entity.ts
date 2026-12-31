import { sqlList, TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import type { BotId, HostId, OrganizationId, ProjectId, UserId } from '@oppenheimer/shared';
import {
  SESSION_PLACES,
  type SessionEffortDto,
  type SessionId,
  type SessionPermissionDto,
  type SessionPlace,
  type SessionState,
} from '@oppenheimer/shared';
import { DETAIL_MAX_CHARS, type ObservedAgentState } from '@oppenheimer/shared/protocol';
import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import type { SessionNameSource } from '../domain/session-state.policy';
import type { SessionOrigin } from '../domain/transcript/session-turn.policy';

/**
 * A session: one piece of work inside a project, and the fold of its own log.
 *
 * Three constraints are not checks a handler could forget. `uq (organizationId, id)`
 * lets `session_checkout` reference a session **with its workspace in the key**.
 * `uq (organizationId, slug)` is a tombstone: rows are hard-deleted only with their
 * workspace, so a retired session's directory name and branch are never reissued,
 * and it is per workspace because the directory is `workspaces/<org>/sessions/<slug>`
 * (a project is metadata; `projectId` is only where the session is listed). The migration's
 * `(organizationId, projectId)` composite foreign key makes a session in another
 * workspace's project unrepresentable.
 *
 * `hostId` is the one reference whose scope a handler guards instead: a host belongs
 * to a person, with no workspace column, and a grant is a row, so no composite key can
 * reference it (its plain foreign key only proves the host exists). Create loads the
 * host through the own-or-grant-scoped repository and refuses on a miss. A cloud
 * session has none, and only a
 * cloud session (`CHK_work_session_cloud_host`): its vendor's half is
 * `session_cloud_run`.
 */
@Entity('work_session')
@Check('CHK_work_session_place', `place IN (${sqlList(SESSION_PLACES)})`)
@Check('CHK_work_session_cloud_host', `"hostId" IS NOT NULL OR place = 'cloud'`)
@Check('CHK_work_session_folder_path', `(place = 'folder') = ("folderPath" IS NOT NULL)`)
@Check(
  'CHK_work_session_close_accepts',
  `"closeRequestedAt" IS NOT NULL OR NOT "closeAcceptsUnpushedWork"`,
)
@Check(
  'CHK_work_session_close_owed_or_refused',
  `num_nonnulls("closeRequestedAt", "closeRefusalCode") <= 1`,
)
@Check(
  'CHK_work_session_close_refusal',
  `"closeRefusalDetail" IS NULL OR "closeRefusalCode" IS NOT NULL`,
)
@Check('CHK_work_session_bot', `"botId" IS NULL OR origin = 'bot'`)
@Check('CHK_work_session_parent_options', `"parentSessionId" IS NULL OR "childOptions" IS NOT NULL`)
// A session's children, for its tree and the live-children cap.
@Index('IDX_work_session_parent', ['parentSessionId', 'organizationId'], {
  where: '"parentSessionId" IS NOT NULL',
})
@Index('IDX_work_session_bot', ['organizationId', 'botId'], { where: '"botId" IS NOT NULL' })
@Index('IDX_work_session_project_state', ['projectId', 'state'])
@Index('IDX_work_session_host_state', ['hostId', 'state'])
@Index('IDX_work_session_created_by', ['createdByUserId'])
// The folder picker's recent folders: this person's folder sessions on this host.
@Index('IDX_work_session_recent_folders', ['hostId', 'createdByUserId', 'createdAt'], {
  where: `place = 'folder'`,
})
// The extension's status report: these Claude Code cloud ids, in this workspace.
@Index('IDX_work_session_cloud_id', ['organizationId', 'agentSessionId'], {
  where: `place = 'cloud'`,
})
// A GitHub event's sessions to wake: those in its workspace that watch a pull
// request. Partial, so only those rows are in it; the list changes rarely.
@Index('IDX_work_session_watching_pulls', ['organizationId'], {
  where: `"watchedPulls" <> '[]'::jsonb`,
})
// GIN over to_tsvector('simple', "name"), for sessions_list (`AddSessionSearch`).
@Index('IDX_work_session_name_search', { synchronize: false })
@Unique('UQ_work_session_organization_slug', ['organizationId', 'slug'])
@Unique('UQ_work_session_organization_id', ['organizationId', 'id'])
export class WorkSessionOrmEntity {
  /**
   * Unguessable by construction, and also (prefixed) the tmux session name on the
   * host, so one id names the row and the thing it controls.
   */
  @PrimaryGeneratedColumn('uuid')
  id!: SessionId;

  @Column({ type: 'uuid' })
  organizationId!: OrganizationId;

  @Column({ type: 'uuid' })
  projectId!: ProjectId;

  @Column({ type: 'uuid' })
  createdByUserId!: UserId;

  /** Null exactly for a cloud session, which runs at its vendor. */
  @Column({ type: 'uuid', nullable: true })
  hostId!: HostId | null;

  /** Display name. Starts equal to the slug, then the first prompt names it. */
  @Column({ type: 'varchar' })
  name!: string;

  /**
   * Who last named the session. A title derived from the first prompt never
   * overwrites a name a person typed, and this column is how that survives a
   * restart of the process that decided it.
   */
  @Column({ type: 'varchar', nullable: true })
  nameSource!: SessionNameSource | null;

  /** `<adjective>-<noun>-<6 base36>`. A directory name, and immutable. */
  @Column({ type: 'varchar' })
  slug!: string;

  /** The coding agent, from the closed catalog in `@oppenheimer/shared`. */
  @Column({ type: 'varchar' })
  agent!: string;

  /**
   * Where the session runs: a
   * `worktree` the runner made per checkout, a `folder` already on the host, or
   * `cloud`, a vendor's agent. Immutable, like `agent`.
   */
  @Column({ type: 'varchar', length: 16, default: 'worktree' })
  place!: SessionPlace;

  /** A folder session's absolute path on the host; null exactly for a worktree session. */
  @Column({ type: 'text', nullable: true })
  folderPath!: string | null;

  /**
   * The client's `Idempotency-Key`, so a retry after a lost response returns the
   * session already created rather than minting a second directory and a second
   * branch. Absent header, absent protection; the console always sends one.
   */
  @Column({ type: 'varchar', nullable: true })
  idempotencyKey!: string | null;

  /**
   * The fold of the log, from here down. Never written except by that fold.
   *
   * The block is longer than the lifecycle because the **derived group** is a
   * function of the row: a sidebar cannot walk a log per listing row, so what the
   * agent was last observed doing, when it entered that state, and the two report
   * hashes are columns the fold projects exactly as it projects `state`.
   */
  @Column({ type: 'varchar', default: 'starting' })
  state!: SessionState;

  /** Bumped on every state change, so a reader can order two folds. */
  @Column({ type: 'integer', default: 0 })
  stateSeq!: number;

  @Column({ type: 'varchar', nullable: true })
  agentSessionId!: string | null;

  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  lastEventAt!: Date | null;

  /** When the agent and the tmux session last ended. The checkouts stay on disk. */
  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  stoppedAt!: Date | null;

  /**
   * Since when a stop is owed to the host: one the API recorded and the host
   * has not been seen to carry out. A hello and a heartbeat send it again.
   */
  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  stopOwedSince!: Date | null;

  /**
   * Where the agent is launched: inside that checkout, with the others as
   * siblings. Null starts it in the session directory with every checkout a peer.
   * A boolean on the checkout row could only express the first.
   */
  @Column({ type: 'uuid', nullable: true })
  cwdCheckoutId!: string | null;

  /** What the screen manifest last reported. An input to the group, never a state. */
  @Column({ type: 'varchar', nullable: true })
  lastObservedState!: ObservedAgentState | null;

  /** When the transition **into** that state was recorded; see `SessionFold.observedSince`. */
  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  observedSince!: Date | null;

  /**
   * The model, permission level and effort the composer's foot row launched with.
   * Three columns, not one JSON value, because each is a closed union, which a
   * `varchar` column is for. They are folded from
   * `session.requested`, and exist because a restart must reproduce the launch and
   * the console shows it.
   */
  @Column({ type: 'varchar', nullable: true })
  launchModel!: string | null;

  /**
   * Null only for an agent with no approvals (the blank terminal). Every other
   * session was launched at some level, and `ask` is the absent one.
   */
  @Column({ type: 'varchar', nullable: true, default: 'ask' })
  launchPermission!: SessionPermissionDto | null;

  /** Null leaves the agent its own default. */
  @Column({ type: 'varchar', nullable: true })
  launchEffort!: SessionEffortDto | null;

  /**
   * A Codex cloud session's environment, as the person picked it (its id or
   * label). Null is the host's pick: the environment linked to the repository.
   */
  @Column({ type: 'varchar', length: 128, nullable: true })
  launchEnvironment!: string | null;

  /**
   * The Claude Code cloud session this one continues (`claude --teleport`).
   * Null for every session that started a conversation of its own.
   */
  @Column({ type: 'varchar', length: 80, nullable: true })
  launchTeleport!: string | null;

  /**
   * The vendor's remote project the agent runs its conversations in, with the
   * session's terminal as their client (`agy --remote-agent --project`): the
   * session's project's name when it was created. Null runs it on the host.
   */
  @Column({ type: 'varchar', length: 200, nullable: true })
  launchRemoteProject!: string | null;

  @Column({ type: 'varchar', nullable: true })
  reportHash!: string | null;

  /** When `reportHash` was left: the last turn's end. */
  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  reportAt!: Date | null;

  @Column({ type: 'varchar', nullable: true })
  ackedReportHash!: string | null;

  /** When conversation activity last occurred on this session: what the idle timer counts from. */
  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  lastActivityAt!: Date | null;

  /** The `work_session_event.seq` of the event that set `lastActivityAt`. */
  @Column({ type: 'int', nullable: true })
  lastActivitySeq!: number | null;

  /**
   * Since when a close is owed to the host: a `session.close_requested` with no
   * `session.closed`, refusal or restart request after it. The hello
   * reconciliation sends it again and the console draws the row as deleting.
   */
  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  closeRequestedAt!: Date | null;

  /** What the owed close sends with it. False whenever no close is owed. */
  @Column({ type: 'boolean', default: false })
  closeAcceptsUnpushedWork!: boolean;

  /** The host's refusal of the last close (`GIT_003`), until a new request or a restart. */
  @Column({ type: 'varchar', length: 32, nullable: true })
  closeRefusalCode!: string | null;

  @Column({ type: 'varchar', length: DETAIL_MAX_CHARS, nullable: true })
  closeRefusalDetail!: string | null;

  /**
   * What the agent waits on the person for (`SessionDecision`), folded from
   * `agent.decision`. Read back through the schema by the mapper, never trusted
   * as typed.
   */
  @Column({ type: 'jsonb', nullable: true })
  pendingDecision!: unknown;

  /**
   * The agent's own word on what it is doing (`SessionAgentReport`), folded
   * from the `program` of `agent.observed`. Read back through the schema by the
   * mapper, never trusted as typed.
   */
  @Column({ type: 'jsonb', nullable: true })
  agentReport!: unknown;

  /**
   * The last line the agent sent the person (`SessionNotice`), folded from
   * `agent.notified`. Read back through the schema by the mapper.
   */
  @Column({ type: 'jsonb', nullable: true })
  notice!: unknown;

  /**
   * The pull requests the agent asked to be woken by (`SessionWatchedPull[]`),
   * folded from `pull.watched`; `[]` for none. Read back through the schema.
   */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  watchedPulls!: unknown;

  /**
   * The files the agent shared (`SessionSharedFile[]`), folded from
   * `file.shared`, the last 20; `[]` for none. Read back through the schema.
   */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  sharedFiles!: unknown;

  /**
   * Left out of the console's sidebar until the person shows hidden sessions,
   * folded from `session.visibility_set`. Display only.
   */
  @Column({ type: 'boolean', default: false })
  hidden!: boolean;

  /**
   * Who asked for the session: `person`, `automation` (whose run points back
   * here), `review` (a pull request's review session) or `bot` (a bot acting
   * for its owner).
   */
  @Column({ type: 'varchar', length: 16, default: 'person' })
  origin!: SessionOrigin;

  /**
   * The bot that started it (`1795193805274-AddWorkSessionBot`), only on a
   * `bot` session (`CHK_work_session_bot`); null on the ones from before.
   * Cleared when the bot is deleted: the session stays its owner's.
   */
  @Column({ type: 'uuid', nullable: true })
  botId!: BotId | null;

  /**
   * The session whose agent started this one (`AddWorkSessionParent`), in the
   * same workspace by its composite key; null for every other session.
   */
  @Column({ type: 'uuid', nullable: true })
  parentSessionId!: SessionId | null;

  /** How the host keeps a child (`session.create`'s `child`); set exactly when it was spawned. */
  @Column({ type: 'jsonb', nullable: true })
  childOptions!: { outliveParent: boolean; quiet: boolean; keep: boolean } | null;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
