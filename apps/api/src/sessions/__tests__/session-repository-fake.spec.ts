/**
 * The fakes the sessions specs build their handlers and resolvers over. They are
 * what makes those specs fail when the code under test reaches a repository
 * somewhere the test did not plan for, so their three promises are held here: an
 * unplanned call throws and names the port and the method, every method of the
 * port is on the fake, and no two tests share one.
 */
import { None } from 'oxide.ts';
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { UserRepositoryPort } from '../../users/database/user.repository.port';
import type { SessionTerminalWatchRepositoryPort } from '../database/session-terminal-watch.repository.port';
import type { WorkSessionRepositoryPort } from '../database/work-session.repository.port';
import {
  type SessionTerminalWatchRepositoryFake,
  sessionTerminalWatchRepositoryFake,
  type UserRepositoryFake,
  userRepositoryFake,
  type WorkSessionRepositoryFake,
  workSessionRepositoryFake,
} from './session-repository.spec-support';

const SCOPE = {
  userId: 'user-1',
  organizationId: 'org-acme',
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

describe('workSessionRepositoryFake', () => {
  it('throws, naming the port and the method, on a call the test did not plan for', async () => {
    const sessions = workSessionRepositoryFake({ findOneById: async () => None });

    await expect(sessions.findOneById(SCOPE, 's-1')).resolves.toBe(None);
    expect(() => sessions.findOneByIdForMachine('s-1')).toThrow(
      'WorkSessionRepositoryPort.findOneByIdForMachine was called, and this test did not expect it',
    );
    expect(sessions.findOneByIdForMachine).toHaveBeenCalledWith('s-1');
  });

  it('builds a fake of its own for each call, so no test sees another’s calls or answers', async () => {
    const first = workSessionRepositoryFake({ countRunningChildrenForMachine: async () => 1 });
    const second = workSessionRepositoryFake({ countRunningChildrenForMachine: async () => 2 });

    await first.countRunningChildrenForMachine('parent');
    first.countRunningChildrenForMachine.mockResolvedValue(9);

    expect(second.countRunningChildrenForMachine).not.toHaveBeenCalled();
    await expect(second.countRunningChildrenForMachine('parent')).resolves.toBe(2);
    expect(() => workSessionRepositoryFake().countRunningChildrenForMachine('parent')).toThrow(
      'WorkSessionRepositoryPort.countRunningChildrenForMachine was called',
    );
  });

  it('carries every method of the port, and only those', () => {
    // A method added to the port and not to the fake fails to compile in the
    // fake's return type; this is the same claim, checked at run time too.
    expectTypeOf<keyof WorkSessionRepositoryFake>().toEqualTypeOf<
      keyof WorkSessionRepositoryPort
    >();
    expectTypeOf(workSessionRepositoryFake()).toExtend<WorkSessionRepositoryPort>();
    expect(Object.keys(workSessionRepositoryFake())).toHaveLength(30);
  });
});

describe('sessionTerminalWatchRepositoryFake', () => {
  it('throws on an unplanned call and carries every method of the port', () => {
    const watches = sessionTerminalWatchRepositoryFake({ findForSessions: async () => [] });

    expect(() => watches.delete('org-acme', 's-1', 'w-1')).toThrow(
      'SessionTerminalWatchRepositoryPort.delete was called, and this test did not expect it',
    );
    expectTypeOf<keyof SessionTerminalWatchRepositoryFake>().toEqualTypeOf<
      keyof SessionTerminalWatchRepositoryPort
    >();
    expect(Object.keys(watches).sort()).toEqual(
      ['delete', 'findForSessions', 'findOne', 'insert', 'recordMatches'].sort(),
    );
  });
});

describe('userRepositoryFake', () => {
  it('throws on an unplanned call and carries every method of the port', async () => {
    const users = userRepositoryFake({ findOneById: async () => None });

    await expect(users.findOneById('user-1')).resolves.toBe(None);
    expect(() => users.findOneByEmail('a@example.com')).toThrow(
      'UserRepositoryPort.findOneByEmail was called, and this test did not expect it',
    );
    users.findOneById.mockResolvedValue(None);
    expect(userRepositoryFake().findOneById).not.toHaveBeenCalled();
    expectTypeOf<keyof UserRepositoryFake>().toEqualTypeOf<keyof UserRepositoryPort>();
    expectTypeOf(userRepositoryFake()).toExtend<UserRepositoryPort>();
    expect(Object.keys(users).sort()).toEqual(
      ['delete', 'findOneByEmail', 'findOneById', 'findUsers', 'insert', 'save'].sort(),
    );
  });
});
