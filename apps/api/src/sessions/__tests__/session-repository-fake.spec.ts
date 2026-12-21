/**
 * The fakes the sessions specs build their handlers and resolvers over. They are
 * what makes those specs fail when the code under test reaches a repository
 * somewhere the test did not plan for, so their three promises are held here: an
 * unplanned call throws and names the port and the method, every method of the
 * port is on the fake, and no two tests share one. Nothing in CI compiles the
 * API's specs, so the fake's mapped return type alone would not catch a method
 * added to a port; each port's methods are read from its source instead.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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

const SRC = join(__dirname, '..', '..');

/**
 * The method names an interface declares in its source, with those of the
 * interface it extends when that is named and passed. A member is a method when
 * its line is two-space indented and opens a call or generic signature.
 */
function declaredMethods(file: string, name: string, base?: [string, string]): string[] {
  const source = readFileSync(join(SRC, file), 'utf8');
  const start = source.indexOf(`export interface ${name}`);
  expect(start, `${name} in ${file}`).toBeGreaterThanOrEqual(0);
  const body = source.slice(start, source.indexOf('\n}', start));
  const own = [...body.matchAll(/^ {2}(\w+)(?:<[^>]*>)?\(/gm)].map(([, method]) => method);
  const inherited = base ? declaredMethods(base[0], base[1]) : [];
  return [...inherited, ...own].sort();
}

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
    // The type checks hold where the specs are compiled; the source read holds
    // in every run, so a method added to the port fails here until it is listed.
    expectTypeOf<keyof WorkSessionRepositoryFake>().toEqualTypeOf<
      keyof WorkSessionRepositoryPort
    >();
    expectTypeOf(workSessionRepositoryFake()).toExtend<WorkSessionRepositoryPort>();
    const declared = declaredMethods(
      'sessions/database/work-session.repository.port.ts',
      'WorkSessionRepositoryPort',
    );
    expect(declared.length).toBeGreaterThan(20);
    expect(Object.keys(workSessionRepositoryFake()).sort()).toEqual(declared);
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
      declaredMethods(
        'sessions/database/session-terminal-watch.repository.port.ts',
        'SessionTerminalWatchRepositoryPort',
      ),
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
      declaredMethods('users/database/user.repository.port.ts', 'UserRepositoryPort', [
        '../../../packages/backend/ddd/src/repository.port.ts',
        'RepositoryPort',
      ]),
    );
  });
});
