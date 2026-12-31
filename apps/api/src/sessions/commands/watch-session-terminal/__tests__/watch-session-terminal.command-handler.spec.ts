import { emptyScope } from '@oppenheimer/backend-authz';
import { ArgumentInvalidException } from '@oppenheimer/backend-ddd';
import { Some } from 'oxide.ts';
import { describe, expect, it } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import {
  sessionTerminalWatchRepositoryFake,
  workSessionRepositoryFake,
} from '../../../__tests__/session-repository.spec-support';
import { storedSession } from '../../../__tests__/session-rows.spec-support';
import { sessionDispatchFake } from '../../../__tests__/sessions-ports.spec-support';
import { SessionLoaderResolver } from '../../../application/session-loader.resolver';
import { WatchSessionTerminalCommand } from '../watch-session-terminal.command';
import { WatchSessionTerminalCommandHandler } from '../watch-session-terminal.command-handler';

describe('WatchSessionTerminalCommandHandler', () => {
  it('refuses a pattern RE2 cannot take with SESSIONS_042, keeps why, and stores nothing', async () => {
    const session = storedSession(testId('session-1'));
    const watches = sessionTerminalWatchRepositoryFake();
    const handler = new WatchSessionTerminalCommandHandler(
      new SessionLoaderResolver(
        workSessionRepositoryFake({ findOneById: async () => Some(session) }),
      ),
      watches,
      sessionDispatchFake(),
    );

    await expect(
      handler.execute(
        new WatchSessionTerminalCommand({
          scope: emptyScope(testId('user-1'), testId('org-1')),
          sessionId: session.id,
          pattern: '(?=ahead)',
        }),
      ),
    ).rejects.toMatchObject({
      code: 'SESSIONS_042',
      detail: expect.stringMatching(/\S/),
      cause: expect.any(ArgumentInvalidException),
    });
    expect(watches.insert).not.toHaveBeenCalled();
  });
});
