import type { CommandBus, QueryBus } from '@nestjs/cqrs';
import { describe, expect, it, vi } from 'vitest';
import { PutSessionShareHttpController } from '../commands/put-session-share/put-session-share.http.controller';
import { SetSessionSharePeopleHttpController } from '../commands/set-session-share-people/set-session-share-people.http.controller';
import { SessionShareResponseMapper } from '../dtos/session-share-response.mapper';

/**
 * Both routes write a share and answer what they read back. A member who stops
 * sharing in between leaves nothing to read: that is "not shared" (`SESSIONS_021`),
 * where a plain `Error` was a 500 with no code.
 */

const SCOPE = {
  userId: 'user-1',
  organizationId: 'org-1',
  teamIds: [],
  grants: new Map(),
  bypass: false,
};
const commands = { execute: vi.fn(async () => 'share-1') } as Partial<CommandBus> as CommandBus;
const queries = { execute: vi.fn(async () => null) } as Partial<QueryBus> as QueryBus;

describe('a share stopped between the write and the answer', () => {
  it('answers SESSIONS_021 to whoever shared', async () => {
    const controller = new PutSessionShareHttpController(
      commands,
      queries,
      new SessionShareResponseMapper(),
    );
    await expect(
      controller.put(SCOPE, 'user-1', 's1', { audience: 'link', access: 'read', lifetime: null }),
    ).rejects.toMatchObject({ code: 'SESSIONS_021' });
  });

  it('answers SESSIONS_021 to whoever set its people', async () => {
    const controller = new SetSessionSharePeopleHttpController(
      commands,
      queries,
      new SessionShareResponseMapper(),
    );
    await expect(controller.setPeople(SCOPE, 's1', { people: ['a@x.dev'] })).rejects.toMatchObject({
      code: 'SESSIONS_021',
    });
  });
});
