import { emptyScope } from '@oppenheimer/backend-authz';
import { AppError } from '@oppenheimer/backend-core';
import { newId } from '@oppenheimer/backend-ddd';
import { PAGINATION, type ProjectId, type SessionId } from '@oppenheimer/shared';
import { testId } from '../../../../../__tests__/ids.spec-support';
import { commandBusFake, queryBusFake } from '../../../../../__tests__/nest-fakes.spec-support';
import { watchUnexpectedCalls } from '../../../../../__tests__/port-fake.spec-support';
import { ArchiveProjectCommand } from '../../../../../projects/commands/archive-project/archive-project.command';
import { CreateProjectCommand } from '../../../../../projects/commands/create-project/create-project.command';
import { RestoreProjectCommand } from '../../../../../projects/commands/restore-project/restore-project.command';
import { UpdateProjectCommand } from '../../../../../projects/commands/update-project/update-project.command';
import type { ProjectEntity } from '../../../../../projects/domain/project.entity';
import { ProjectErrors } from '../../../../../projects/domain/projects.errors';
import { FindProjectQuery } from '../../../../../projects/queries/find-project/find-project.query';
import { FindProjectsQuery } from '../../../../../projects/queries/find-projects/find-projects.query';
import { MoveSessionCommand } from '../../../../../sessions/commands/move-session/move-session.command';
import { SessionErrors } from '../../../../../sessions/domain/sessions.errors';
import type { WorkSessionEntity } from '../../../../../sessions/domain/work-session.entity';
import { FindSessionQuery } from '../../../../../sessions/queries/find-session/find-session.query';
import { FindSessionsQuery } from '../../../../../sessions/queries/find-sessions/find-sessions.query';
import { projectOf, sessionOf } from '../../../../__tests__/bot-entities.spec-support';
import { approvedWriteFake } from '../../../../__tests__/bots-chat-collaborators.spec-support';
import { CALL_CLOCK } from '../../../../__tests__/call-clock.spec-support';
import { projectPageOf } from '../../../../__tests__/project-page.spec-support';
import type { BotToolContext } from '../../../../application/tools/bot-tool.factory';
import { NO_PERMISSIONS } from '../../../../domain/approvals/bot-tool-permission.policy';
import { BotTurnBudget } from '../../../../domain/turns/bot-turn-budget.policy';
import { PROJECT_WALK_PAGES_MAX } from '../projects/bot-project-reads.resolver';
import { BotProjectToolsFactory } from '../projects/bot-project-tools.factory';

const watch = watchUnexpectedCalls();

/**
 * How a bot manages projects (issue #647): it makes, changes and archives
 * them, and moves an existing session between them, through the projects'
 * and sessions' own commands in the owner's scope and through the schemas
 * the console's routes validate with. What it must never do: make a second
 * project under a name the person already uses, archive without the person
 * saying yes (under any preset), file a session under a project the owner's
 * workspace does not hold or an archived one, or touch anything but the
 * session's project when it moves one. The commands' own rules (scoping,
 * the archive's lock, the move's log entry) are their modules' specs.
 */
const owner = emptyScope(testId('owner-1'), testId('org-1'));

const contextOf = (permission: BotToolContext['permission']): BotToolContext => ({
  owner,
  organizationId: testId('org-1'),
  botId: testId('99999999-9999-4999-8999-999999999999'),
  conversationId: '99999999-9999-4999-8999-999999999999',
  turnId: 'turn-1',
  homeHostId: null,
  timeZone: 'Europe/Madrid',
  permission,
  permissions: NO_PERMISSIONS,
  budget: new BotTurnBudget(),
  clock: CALL_CLOCK,
  credentialScopes: null,
  approvals: {
    request: vi.fn(async () => ({ status: 'requested' as const, approvalId: 'approval-1' })),
  },
});

const SEO_ID = testId<ProjectId>('11111111-1111-4111-8111-111111111111');
const WEBSITE_ID = testId<ProjectId>('22222222-2222-4222-8222-222222222222');
const UNASSIGNED_ID = testId<ProjectId>('33333333-3333-4333-8333-333333333333');
const ARCHIVED_ID = testId<ProjectId>('44444444-4444-4444-8444-444444444444');
const OTHER_WORKSPACE_PROJECT_ID = '55555555-5555-4555-8555-555555555555';
const SESSION_ID = testId<SessionId>('66666666-6666-4666-8666-666666666666');
const OTHER_SESSION_ID = testId<SessionId>('88888888-8888-4888-8888-888888888888');
const INSTALLATION_ID = '77777777-7777-4777-8777-777777777777';

const WORKSPACE = [
  projectOf(WEBSITE_ID, 'Website'),
  projectOf(UNASSIGNED_ID, 'Unassigned', { isUnassigned: true }),
  projectOf(ARCHIVED_ID, 'Old site', { archivedAt: new Date('2026-09-01T00:00:00Z') }),
];

const session = (
  props: { projectId?: ProjectId; state?: WorkSessionEntity['state']; id?: SessionId } = {},
) =>
  sessionOf({
    id: props.id ?? SESSION_ID,
    name: 'Fix the sitemap',
    projectId: props.projectId ?? WEBSITE_ID,
    state: props.state ?? 'open',
  });

/** The one project `query` names, in the owner's scope, or the projects module's own refusal. */
function findProject(projects: readonly ProjectEntity[], query: FindProjectQuery): ProjectEntity {
  const found = projects.find((project) => project.id === query.projectId);
  if (!found || query.scope !== owner) {
    throw new AppError(ProjectErrors.NOT_FOUND, { detail: 'No project' });
  }
  return found;
}

function setup(
  answers: {
    query?: (query: unknown) => unknown;
    command?: (command: unknown) => unknown;
    /** The project as it reads once the command has run. */
    stored?: ProjectEntity;
  } = {},
  permission: BotToolContext['permission'] = 'auto',
) {
  const queryBus = {
    execute: vi.fn(async (query: unknown) => {
      if (answers.stored && query instanceof FindProjectQuery) {
        return findProject([answers.stored], query);
      }
      if (answers.query) return answers.query(query);
      if (query instanceof FindProjectsQuery) return projectPageOf(WORKSPACE, query);
      return undefined;
    }),
  };
  const commandBus = { execute: vi.fn(async (command: unknown) => answers.command?.(command)) };
  const factory = new BotProjectToolsFactory(
    queryBusFake(queryBus.execute),
    commandBusFake(commandBus.execute),
  );
  const context = contextOf(permission);
  const definition = (name: string) => {
    const found = factory.definitions().find((candidate) => candidate.name === name);
    if (!found) throw new Error(`no tool ${name}`);
    return found;
  };
  const call = (name: string, input: unknown) =>
    definition(name).bind(context).run(input, { signal: new AbortController().signal });
  const runApproved = (name: string, input: Record<string, unknown>) =>
    definition(name).runApproved(
      input,
      { ...context, approvalId: 'approval-1', ...watch(approvedWriteFake()) },
      new AbortController().signal,
    );
  return { queryBus, commandBus, context, call, runApproved };
}

describe('BotProjectToolsFactory', () => {
  describe('create_project', () => {
    it('creates "local SEO" in the owner’s workspace and answers its id', async () => {
      const { commandBus, call } = setup({
        command: () => SEO_ID,
        stored: projectOf(SEO_ID, 'local SEO'),
      });

      const result = await call('create_project', {
        name: 'local SEO',
        repositories: [
          {
            installation_id: INSTALLATION_ID,
            github_repo_id: 42,
            base_branch: 'main',
            is_default: true,
          },
        ],
      });

      expect(result.isError).toBe(false);
      const command = commandBus.execute.mock.calls[0][0] as CreateProjectCommand;
      expect(command).toBeInstanceOf(CreateProjectCommand);
      expect(command.scope).toBe(owner);
      expect(command.input).toEqual({
        name: 'local SEO',
        repositories: [
          {
            installationId: INSTALLATION_ID,
            githubRepoId: 42,
            baseBranch: 'main',
            isDefault: true,
          },
        ],
      });
      expect(result.content).toContain(`Created project ${SEO_ID} "local SEO".`);
    });

    // The regression: a bot created a project, then called sessions_start for
    // its repository without project_id and was refused with no way forward.
    it('tells the bot to carry the new id into sessions_start as project_id', async () => {
      const { call } = setup({ command: () => SEO_ID, stored: projectOf(SEO_ID, 'local SEO') });
      const result = await call('create_project', { name: 'local SEO' });
      expect(result.content).toContain(`pass project_id ${SEO_ID} to sessions_start`);
    });

    it('refuses a name a project already has, ignoring case and spaces, and creates nothing', async () => {
      const { commandBus, call } = setup();

      const result = await call('create_project', { name: '  website ' });

      expect(result.isError).toBe(true);
      expect(result.content).toContain(`A project named "website" already exists: ${WEBSITE_ID}`);
      expect(commandBus.execute).not.toHaveBeenCalled();
    });

    // What breaks this: the namesake looked for in a walk over the projects whose
    // name holds its longest word, which stops after a thousand: a namesake past
    // them is missed and a second "Website" is made.
    it('finds a namesake past any walk of the projects, and creates nothing', async () => {
      const drafts = Array.from(
        { length: PROJECT_WALK_PAGES_MAX * PAGINATION.MAX_LIMIT },
        (_, at) => projectOf(newId(), `Website draft ${at}`),
      );
      const { commandBus, call } = setup({
        query: (query) => projectPageOf([...drafts, ...WORKSPACE], query as FindProjectsQuery),
      });

      const result = await call('create_project', { name: 'Website' });

      expect(result.isError).toBe(true);
      expect(result.content).toContain(`A project named "Website" already exists: ${WEBSITE_ID}`);
      expect(commandBus.execute).not.toHaveBeenCalled();
    });

    it('counts an archived project as a namesake, and says it is archived', async () => {
      const { commandBus, call } = setup();

      const result = await call('create_project', { name: 'Old site' });

      expect(result.content).toContain(`${ARCHIVED_ID} "Old site" (archived)`);
      expect(commandBus.execute).not.toHaveBeenCalled();
    });

    it('makes a second project with the name only when the bot passes allow_same_name', async () => {
      const { commandBus, call } = setup({
        command: () => SEO_ID,
        stored: projectOf(SEO_ID, 'Website'),
      });

      const result = await call('create_project', { name: 'Website', allow_same_name: true });

      expect(result.isError).toBe(false);
      expect(commandBus.execute).toHaveBeenCalledTimes(1);
    });

    it('refuses a repository set the console would refuse (no default), creating nothing', async () => {
      const { commandBus, call } = setup();

      const result = await call('create_project', {
        name: 'local SEO',
        repositories: [
          {
            installation_id: INSTALLATION_ID,
            github_repo_id: 42,
            base_branch: 'main',
            is_default: false,
          },
        ],
      });

      expect(result.isError).toBe(true);
      expect(result.content).toContain("repositories: breaks the rule in that field's description");
      expect(commandBus.execute).not.toHaveBeenCalled();
    });

    it('passes on the projects module’s refusal in words, such as a second Unassigned', async () => {
      const { call } = setup({
        query: (query) => projectPageOf([], query as FindProjectsQuery),
        command: () => {
          throw new AppError(ProjectErrors.NAME_RESERVED, { detail: 'reserved' });
        },
      });

      const result = await call('create_project', { name: 'Sin asignar' });

      expect(result.isError).toBe(true);
      expect(result.content).toMatch(/^PROJECTS_009: /);
    });
  });

  describe('update_project', () => {
    it('renames a project and clears a default, leaving the fields it was not given alone', async () => {
      const { commandBus, call } = setup({
        stored: projectOf(WEBSITE_ID, 'Marketing site'),
      });

      const result = await call('update_project', {
        project_id: WEBSITE_ID,
        name: 'Marketing site',
        default_agent: null,
      });

      const command = commandBus.execute.mock.calls[0][0] as UpdateProjectCommand;
      expect(command).toBeInstanceOf(UpdateProjectCommand);
      expect(command.scope).toBe(owner);
      expect(command.projectId).toBe(WEBSITE_ID);
      expect(command.changes).toEqual({ name: 'Marketing site', defaultAgent: null });
      expect(result.content).toContain(`Updated project ${WEBSITE_ID} "Marketing site".`);
    });

    it('refuses a rename onto another project’s name, but not a change of the project’s own case', async () => {
      const { commandBus, call } = setup({ stored: projectOf(WEBSITE_ID, 'WEBSITE') });

      const clash = await call('update_project', { project_id: SEO_ID, name: 'website' });
      expect(clash.isError).toBe(true);
      expect(commandBus.execute).not.toHaveBeenCalled();

      const own = await call('update_project', { project_id: WEBSITE_ID, name: 'WEBSITE' });
      expect(own.isError).toBe(false);
      expect(commandBus.execute).toHaveBeenCalledTimes(1);
    });

    it('answers a call that changes nothing as bad input, dispatching nothing', async () => {
      const { queryBus, commandBus, call } = setup();

      const result = await call('update_project', { project_id: WEBSITE_ID });

      expect(result.content).toMatch(/^Invalid input: .*Nothing to change/);
      expect(queryBus.execute).not.toHaveBeenCalled();
      expect(commandBus.execute).not.toHaveBeenCalled();
    });

    it('says a project of another workspace is not found, as the projects module answers', async () => {
      const { call } = setup({
        command: () => {
          throw new AppError(ProjectErrors.NOT_FOUND, { detail: 'No project' });
        },
      });

      const result = await call('update_project', {
        project_id: OTHER_WORKSPACE_PROJECT_ID,
        default_host_id: null,
      });

      expect(result.isError).toBe(true);
      expect(result.content).toMatch(/^PROJECTS_001: /);
    });
  });

  describe('archive_project', () => {
    const answers = (open: WorkSessionEntity[]) => ({
      query: (query: unknown) => {
        if (query instanceof FindProjectQuery) return findProject(WORKSPACE, query);
        if (query instanceof FindSessionsQuery && query.scope === owner) {
          return {
            data: open.filter(
              (one) => one.state === query.state && one.projectId === query.projectId,
            ),
          };
        }
        throw new Error('unexpected query');
      },
    });

    it.each(['ask', 'auto'] as const)(
      'asks the person first under %s, archiving nothing until they say yes',
      async (permission) => {
        const { commandBus, context, call } = setup(
          answers([session({ state: 'resolved' })]),
          permission,
        );

        const result = await call('archive_project', { project_id: WEBSITE_ID });

        expect(result.isError).toBeFalsy();
        expect(context.approvals.request).toHaveBeenCalledWith(
          expect.objectContaining({
            tool: 'archive_project',
            perCallOnly: true,
            summary: expect.stringContaining('its automations are paused'),
          }),
        );
        expect(commandBus.execute).not.toHaveBeenCalled();
      },
    );

    it('archives at once under Full access, which raises no card', async () => {
      const { commandBus, context, call } = setup(
        answers([session({ state: 'resolved' })]),
        'full',
      );

      const result = await call('archive_project', { project_id: WEBSITE_ID });

      expect(result.isError).toBeFalsy();
      expect(context.approvals.request).not.toHaveBeenCalled();
      expect(commandBus.execute).toHaveBeenCalledWith(expect.any(ArchiveProjectCommand));
    });

    it('archives once the person approved, through the projects’ own command', async () => {
      const { commandBus, runApproved } = setup(answers([]));

      const result = await runApproved('archive_project', { project_id: WEBSITE_ID });

      expect(result.isError).toBe(false);
      const command = commandBus.execute.mock.calls[0][0] as ArchiveProjectCommand;
      expect(command).toBeInstanceOf(ArchiveProjectCommand);
      expect(command.scope).toBe(owner);
      expect(command.projectId).toBe(WEBSITE_ID);
      expect(result.content).toBe(
        `Archived project ${WEBSITE_ID} "Website". Its tasks and past sessions stay listed under it; list_projects shows it only with include_archived.`,
      );
    });

    it('names the sessions the archive would refuse over, each state asked of the sessions’ own filter, and raises no card', async () => {
      const { commandBus, context, call } = setup(
        answers([session(), session({ id: OTHER_SESSION_ID, state: 'failed' })]),
      );

      const result = await call('archive_project', { project_id: WEBSITE_ID });

      expect(result.isError).toBe(true);
      expect(result.content).toContain(`${SESSION_ID} "Fix the sitemap" (open)`);
      expect(result.content).toContain(`${OTHER_SESSION_ID} "Fix the sitemap" (failed)`);
      expect(result.content).toContain('move_session');
      expect(context.approvals.request).not.toHaveBeenCalled();
      expect(commandBus.execute).not.toHaveBeenCalled();
    });

    it('refuses the Unassigned project before asking anyone', async () => {
      const { context, call } = setup(answers([]));

      const result = await call('archive_project', { project_id: UNASSIGNED_ID });

      expect(result.isError).toBe(true);
      expect(result.content).toContain('cannot be archived');
      expect(context.approvals.request).not.toHaveBeenCalled();
    });
  });

  describe('restore_project', () => {
    it('restores an archived project through the projects’ own command, without asking', async () => {
      const { commandBus, context, call } = setup({
        command: () => ({ restored: true }),
        stored: projectOf(ARCHIVED_ID, 'Old site'),
      });

      const result = await call('restore_project', { project_id: ARCHIVED_ID });

      expect(result.isError).toBe(false);
      const command = commandBus.execute.mock.calls[0][0] as RestoreProjectCommand;
      expect(command).toBeInstanceOf(RestoreProjectCommand);
      expect(command.scope).toBe(owner);
      expect(command.projectId).toBe(ARCHIVED_ID);
      expect(result.content).toContain(`Restored project ${ARCHIVED_ID} "Old site"`);
      expect(result.content).toContain('automations its archive paused are still paused');
      expect(context.approvals.request).not.toHaveBeenCalled();
    });

    it('says an active project is not archived, as the command found it', async () => {
      const { call } = setup({
        command: () => ({ restored: false }),
        stored: WORKSPACE[0],
      });

      const result = await call('restore_project', { project_id: WEBSITE_ID });

      expect(result.content).toContain('is not archived, so nothing changed.');
    });

    it('says a project of another workspace is not found, as the projects module answers', async () => {
      const { call } = setup({
        command: () => {
          throw new AppError(ProjectErrors.NOT_FOUND, { detail: 'No project' });
        },
      });

      const result = await call('restore_project', { project_id: OTHER_WORKSPACE_PROJECT_ID });

      expect(result.isError).toBe(true);
      expect(result.content).toMatch(/^PROJECTS_001: /);
    });
  });

  describe('move_session', () => {
    it('lists the session under the project, changing nothing else', async () => {
      const { queryBus, commandBus, call } = setup({
        query: (query) =>
          query instanceof FindSessionQuery
            ? session()
            : projectPageOf(WORKSPACE, query as FindProjectsQuery),
        command: () => ({ sessionId: SESSION_ID, hints: [] }),
      });

      const result = await call('move_session', { session_id: SESSION_ID, project_id: null });

      expect(queryBus.execute).toHaveBeenCalledWith(
        expect.objectContaining({ sessionId: SESSION_ID, scope: owner }),
      );
      expect(commandBus.execute).toHaveBeenCalledTimes(1);
      const command = commandBus.execute.mock.calls[0][0] as MoveSessionCommand;
      expect(command).toBeInstanceOf(MoveSessionCommand);
      expect(command.scope).toBe(owner);
      expect(command.sessionId).toBe(SESSION_ID);
      expect(command.projectId).toBe(UNASSIGNED_ID);
      expect(result.content).toContain(
        `Moved session ${SESSION_ID} "Fix the sitemap" from "Website" to "Unassigned"`,
      );
      expect(result.content).toContain('keeps its id, history, state (open) and worktree');
    });

    it('refuses a project the owner’s workspace does not hold, moving nothing', async () => {
      const { commandBus, call } = setup({
        query: (query) =>
          query instanceof FindSessionQuery
            ? session()
            : projectPageOf(WORKSPACE, query as FindProjectsQuery),
      });

      const result = await call('move_session', {
        session_id: SESSION_ID,
        project_id: OTHER_WORKSPACE_PROJECT_ID,
      });

      expect(result.isError).toBe(true);
      expect(result.content).toContain(
        `No project ${OTHER_WORKSPACE_PROJECT_ID} in this workspace`,
      );
      expect(commandBus.execute).not.toHaveBeenCalled();
    });

    it('refuses a session the owner cannot read, as the sessions module answers, moving nothing', async () => {
      const { commandBus, call } = setup({
        query: (query) => {
          if (query instanceof FindSessionQuery) {
            throw new AppError(SessionErrors.NOT_FOUND, { detail: 'No session' });
          }
          return WORKSPACE;
        },
      });

      const result = await call('move_session', { session_id: SESSION_ID, project_id: SEO_ID });

      expect(result.isError).toBe(true);
      expect(result.content).toMatch(/^SESSIONS_001: /);
      expect(commandBus.execute).not.toHaveBeenCalled();
    });

    it('refuses an archived project, moving nothing', async () => {
      const { commandBus, call } = setup({
        query: (query) =>
          query instanceof FindSessionQuery
            ? session()
            : projectPageOf(WORKSPACE, query as FindProjectsQuery),
      });

      const result = await call('move_session', {
        session_id: SESSION_ID,
        project_id: ARCHIVED_ID,
      });

      expect(result.isError).toBe(true);
      expect(result.content).toContain('"Old site" is archived');
      expect(commandBus.execute).not.toHaveBeenCalled();
    });

    it('says a session already in the project is there, writing nothing', async () => {
      const { commandBus, call } = setup({
        query: (query) =>
          query instanceof FindSessionQuery
            ? session()
            : projectPageOf(WORKSPACE, query as FindProjectsQuery),
      });

      const result = await call('move_session', { session_id: SESSION_ID, project_id: WEBSITE_ID });

      expect(result.isError).toBe(false);
      expect(result.content).toContain('already in "Website"');
      expect(commandBus.execute).not.toHaveBeenCalled();
    });

    it('passes on the sessions module’s refusal of a closed session in words', async () => {
      const { call } = setup({
        query: (query) =>
          query instanceof FindSessionQuery
            ? session()
            : projectPageOf(WORKSPACE, query as FindProjectsQuery),
        command: () => {
          throw new AppError(SessionErrors.ALREADY_RESOLVED, { detail: 'closed' });
        },
      });

      const result = await call('move_session', { session_id: SESSION_ID, project_id: null });

      expect(result.isError).toBe(true);
      expect(result.content).toMatch(/^SESSIONS_005: /);
    });

    it('runs without asking under Auto: a move stays inside Oppenheimer and can be put back', async () => {
      const { context, call } = setup({
        query: (query) =>
          query instanceof FindSessionQuery
            ? session()
            : projectPageOf(WORKSPACE, query as FindProjectsQuery),
        command: () => ({ sessionId: SESSION_ID, hints: [] }),
      });

      await call('move_session', { session_id: SESSION_ID, project_id: null });

      expect(context.approvals.request).not.toHaveBeenCalled();
    });
  });
});
