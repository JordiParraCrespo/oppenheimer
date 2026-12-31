import type { AccessScope } from '@oppenheimer/backend-authz';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { commandBusFake, queryBusFake } from '../../__tests__/nest-fakes.spec-support';
import { ArchiveProjectCommand } from '../commands/archive-project/archive-project.command';
import { ArchiveProjectHttpController } from '../commands/archive-project/archive-project.http.controller';
import { CreateProjectCommand } from '../commands/create-project/create-project.command';
import { CreateProjectHttpController } from '../commands/create-project/create-project.http.controller';
import { RestoreProjectCommand } from '../commands/restore-project/restore-project.command';
import { RestoreProjectHttpController } from '../commands/restore-project/restore-project.http.controller';
import { UpdateProjectCommand } from '../commands/update-project/update-project.command';
import { UpdateProjectHttpController } from '../commands/update-project/update-project.http.controller';
import { ProjectEntity } from '../domain/project.entity';
import { ProjectResponseMapper } from '../dtos/project-response.mapper';
import { FindProjectQuery } from '../queries/find-project/find-project.query';

/**
 * Every write of a project answers the project as it reads once the write is
 * done, in the caller's scope. Read before it, or for another id, the console
 * draws the project it just changed as it was.
 */
const scope: AccessScope = {
  userId: testId('user-1'),
  organizationId: testId('org-1'),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};
const project = ProjectEntity.createNew({
  organizationId: testId('org-1'),
  name: 'Client sites',
  slug: 'client-sites',
  repositories: [],
});
const mapper = new ProjectResponseMapper();
const changes = { name: 'Client sites' };

function buses(answer?: unknown) {
  const dispatched: unknown[] = [];
  const answering = (reply: unknown) => async (message: unknown) => {
    dispatched.push(message);
    return reply;
  };
  return {
    dispatched,
    commandBus: commandBusFake(answering(answer)),
    queryBus: queryBusFake(answering(project)),
  };
}

describe('a write of a project', () => {
  it.each([
    [
      'create',
      project.id,
      CreateProjectCommand,
      { input: { ...changes, repositories: [] } },
      ({ commandBus, queryBus }: ReturnType<typeof buses>) =>
        new CreateProjectHttpController(commandBus, queryBus, mapper).create(scope, {
          ...changes,
          repositories: [],
        }),
    ],
    [
      'update',
      undefined,
      UpdateProjectCommand,
      { projectId: project.id, changes },
      ({ commandBus, queryBus }: ReturnType<typeof buses>) =>
        new UpdateProjectHttpController(commandBus, queryBus, mapper).update(
          scope,
          project.id,
          changes,
        ),
    ],
    [
      'archive',
      undefined,
      ArchiveProjectCommand,
      { projectId: project.id },
      ({ commandBus, queryBus }: ReturnType<typeof buses>) =>
        new ArchiveProjectHttpController(commandBus, queryBus, mapper).archive(scope, project.id),
    ],
    [
      'restore',
      { restored: false },
      RestoreProjectCommand,
      { projectId: project.id },
      ({ commandBus, queryBus }: ReturnType<typeof buses>) =>
        new RestoreProjectHttpController(commandBus, queryBus, mapper).restore(scope, project.id),
    ],
  ])(
    '%s is sent, then the project is read back and answered',
    async (_what, answer, Command, carried, call) => {
      const sent = buses(answer);

      expect(await call(sent)).toEqual(mapper.toResponse(project));

      const [command, query] = sent.dispatched;
      expect(command).toBeInstanceOf(Command);
      expect(command).toMatchObject({ scope, ...carried });
      expect(query).toBeInstanceOf(FindProjectQuery);
      expect(query).toMatchObject({ scope, projectId: project.id });
      expect(sent.dispatched).toHaveLength(2);
    },
  );
});
