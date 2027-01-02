import type { CodingAgentId } from '@oppenheimer/shared/agents';
import type { AutomationStatus } from '@oppenheimer/shared/automations';
import type {
  BotApprovalStatus,
  BotMessageRole,
  BotTurnStatus,
} from '@oppenheimer/shared/schemas/bot';
import type {
  SessionGroup,
  SessionState as SessionLifecycle,
  SessionPlace,
} from '@oppenheimer/shared/schemas/session';
import type { SessionAgentReportState } from '@oppenheimer/shared/schemas/session-agent-report';
import type { PermissionGroup, Scope } from '@oppenheimer/shared/scopes';

/** `GET /sessions/{id}/transcript`: the shared schema's type, which the API answers verbatim. */
export type { SessionTranscriptPage } from '@oppenheimer/shared/schemas/session-transcript';

/**
 * Response shapes the CLI consumes, narrowed to the fields it reads. They
 * mirror the API's DTOs (`apps/api/openapi.json`); the CLI is written against
 * the HTTP contract rather than a build of the API, so it runs against any
 * deployment of the same version.
 */

export interface CurrentCredential {
  kind: 'session' | 'api-token' | 'oauth';
  userId: string;
  email: string;
  grantedScopes: Scope[] | null;
  effectiveScopes: Scope[];
  organizationIds: string[] | null;
  expiresAt: string | null;
}

/** One page of a list walked by cursor (`GET …/page`). */
export interface ListPage<T> {
  data: T[];
  meta: { limit: number; nextCursor: string | null; total: number };
}

export interface PermissionCatalog {
  groups: PermissionGroup[];
  grantable: Scope[];
}

export interface ApiToken {
  id: string;
  name: string;
  prefix: string;
  scopes: Scope[];
  organizationIds: string[] | null;
  ipAllowlist: string[] | null;
  expiresAt: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface CreatedApiToken extends ApiToken {
  /** Shown once, at creation. */
  token: string;
}

export interface Host {
  id: string;
  name: string;
  hostname?: string | null;
  os?: string | null;
  online: boolean;
  status: string;
  runningSessionCount: number;
  lastSeenAt?: string | null;
}

export interface ProjectRepository {
  installationId: string;
  /** GitHub's id, sent as a string because it can outgrow a JSON number one day. */
  githubRepoId: string;
  repositoryFullName: string;
  baseBranch: string;
  isDefault: boolean;
}

export interface Project {
  id: string;
  name: string;
  slug: string;
  repositories: ProjectRepository[];
  defaultHostId?: string | null;
  defaultAgent?: CodingAgentId | null;
  isUnassigned: boolean;
}

/** One page of `GET /bots`, in the Employees order. */
export interface BotPage {
  data: Bot[];
  meta: { total: number; page: number; limit: number; totalPages: number };
}

/** One page of `GET /installations/:id/repositories`, in GitHub's order. */
export interface RepositoryPage {
  data: Repository[];
  meta: { total: number; page: number; limit: number; totalPages: number };
}

/** One page of `GET /projects`, newest first; `nextCursor` asks for the next. */
export interface ProjectPage {
  data: Project[];
  meta: { total: number; limit: number; nextCursor: string | null };
}

export interface Installation {
  id: string;
  accountLogin: string;
  suspendedAt?: string | null;
}

export interface Repository {
  githubRepoId: number;
  fullName: string;
  defaultBranch: string;
}

/** What a session's dot says: the derived group, computed on read. */
export type SessionState = SessionGroup;

/** What the agent waits on: a question it asked, or a permission dialog. */
export type SessionDecision =
  | { kind: 'question'; id: string; questions: { question?: string; header?: string }[] }
  | { kind: 'permission'; id: string; title: string; detail: string | null };

export interface SessionAgentReport {
  state: SessionAgentReportState;
  message: string | null;
  title: string | null;
}

export interface Session {
  id: string;
  projectId: string;
  hostId: string | null;
  name: string;
  slug: string;
  agent: string;
  place: SessionPlace;
  state: SessionState;
  lifecycle: SessionLifecycle;
  lastEventAt?: string | null;
  checkouts: { repositoryFullName: string; branch: string; baseBranch: string }[];
  hints: string[];
  decision: SessionDecision | null;
  agentReport: SessionAgentReport | null;
  createdAt: string;
  updatedAt: string;
}

/** `GET /sessions/{id}/events`: the append-only log, by `seq`. */
export interface SessionLogPage {
  data: { seq: number; kind: string; payload: Record<string, unknown> }[];
  nextSeq: number | null;
}

/** `POST /sessions/{id}/prompt`: where the prompt landed in the log, and the session. */
export interface SentPrompt {
  seq: number;
  session: Session;
}

export interface SessionPage {
  data: Session[];
  meta: { total?: number; page?: number; limit: number; nextCursor: string | null };
}

export interface Automation {
  id: string;
  projectId: string;
  name: string;
  status: AutomationStatus;
  nextRunAt?: string | null;
  runCount: number;
  createdAt: string;
}

/** One page of `GET /automations`, oldest first. */
export interface AutomationPage {
  data: Automation[];
  meta: { total: number; page: number; limit: number; totalPages: number };
}

export interface Bot {
  id: string;
  name: string;
  description: string;
  homeHostId: string | null;
  provider: string;
  model: string | null;
  lastActivityAt: string;
}

export interface BotTurn {
  id: string;
  status: BotTurnStatus;
  error: string | null;
}

export interface BotMessage {
  id: string;
  turnId: string | null;
  role: BotMessageRole;
  content: string;
  createdAt: string;
}

/** A tool call the bot wants to make that waits on a person's decision. */
export interface BotApproval {
  id: string;
  turnId: string;
  tool: string;
  summary: string;
  status: BotApprovalStatus;
}

/** One page of `GET /bots/:id/approvals`. */
export interface BotApprovalPage {
  data: BotApproval[];
  meta: { limit: number; nextCursor: string | null };
}

export interface BotConversation {
  messages: BotMessage[];
  turns: BotTurn[];
}

export type { TaskPriority, TaskStatus } from '@oppenheimer/shared/schemas/task';

import type { TaskPriority, TaskStatus } from '@oppenheimer/shared/schemas/task';

export interface Task {
  id: string;
  projectId: string;
  status: TaskStatus;
  title: string;
  notes: string;
  dueDate?: string | null;
  priority?: TaskPriority | null;
  version: number;
  sessions: unknown[];
  createdAt: string;
}

/** `GET /tasks`: one page in board order, and the cursor of the next (null on the last). */
export interface TaskPage {
  data: Task[];
  meta: { total: number; limit: number; nextCursor: string | null };
}
