import type { OrganizationId, SessionId, UserId } from '@oppenheimer/shared';
import { Some } from 'oxide.ts';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { workSessionRepositoryFake } from '../../../__tests__/session-repository.spec-support';
import { sessionDispatchFake } from '../../../__tests__/sessions-ports.spec-support';
import { SessionLoaderResolver } from '../../../application/session-loader.resolver';
import { SESSION_EVENT_KINDS } from '../../../domain/session-state.policy';
import { WorkSessionEntity } from '../../../domain/work-session.entity';
import { PasteSessionImageCommand } from '../paste-session-image.command';
import { PasteSessionImageCommandHandler } from '../paste-session-image.command-handler';

/**
 * A pasted image reaches the host only when it is an image by its bytes and
 * the session has a pane to paste it into; everything else is refused before
 * a byte is sent.
 */

const SCOPE = {
  userId: testId<UserId>('user-1'),
  organizationId: testId<OrganizationId>('org-acme'),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);

function openSession() {
  return WorkSessionEntity.request({
    organizationId: testId('org-acme'),
    projectId: testId('project-1'),
    createdByUserId: testId('user-1'),
    hostId: testId('host-1'),
    slug: 'swift-wren-7gyezw',
    agent: 'claude-code',
  });
}

function harness(
  session: WorkSessionEntity,
  outcome: { delivered: boolean; hints: string[] } = { delivered: true, hints: [] },
) {
  const sessions = workSessionRepositoryFake({ findOneById: async () => Some(session) });
  const dispatch = sessionDispatchFake({
    pasteFile: vi.fn().mockResolvedValue(outcome),
  });
  return {
    dispatch,
    handler: new PasteSessionImageCommandHandler(new SessionLoaderResolver(sessions), dispatch),
  };
}

const paste = (
  sessionId: SessionId,
  data: Buffer,
  window = 0,
  hint: { mediaType?: string; fileName?: string } = {},
) => new PasteSessionImageCommand({ scope: SCOPE, sessionId, window, data, hint });

describe('PasteSessionImageCommandHandler', () => {
  it('sends the image with the type its bytes declare', async () => {
    const session = openSession();
    const { handler, dispatch } = harness(session);

    await expect(handler.execute(paste(session.id, PNG, 1))).resolves.toBeUndefined();
    expect(dispatch.pasteFile).toHaveBeenCalledWith(session, {
      window: 1,
      mediaType: 'image/png',
      data: PNG,
    });
  });

  it('sends a dropped text file as the text type its name picks', async () => {
    const session = openSession();
    const { handler, dispatch } = harness(session);
    const csv = Buffer.from('a,b\n1,2\n');

    await handler.execute(paste(session.id, csv, 0, { mediaType: '', fileName: 'data.csv' }));
    expect(dispatch.pasteFile).toHaveBeenCalledWith(session, {
      window: 0,
      mediaType: 'text/csv',
      data: csv,
    });
  });

  it('refuses a script labelled as text with SESSIONS_013', async () => {
    const session = openSession();
    const { handler, dispatch } = harness(session);

    await expect(
      handler.execute(
        paste(session.id, Buffer.from('#!/usr/bin/env python\n'), 0, {
          mediaType: 'text/plain',
          fileName: 'notes.txt',
        }),
      ),
    ).rejects.toMatchObject({ code: 'SESSIONS_013' });
    expect(dispatch.pasteFile).not.toHaveBeenCalled();
  });

  it('refuses bytes that are not an image with SESSIONS_013, whatever the browser called them', async () => {
    const session = openSession();
    const { handler, dispatch } = harness(session);

    await expect(
      handler.execute(paste(session.id, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))),
    ).rejects.toMatchObject({ code: 'SESSIONS_013' });
    expect(dispatch.pasteFile).not.toHaveBeenCalled();
  });

  it('refuses a session that cannot take input, with the reason the session gives', async () => {
    const stopped = openSession();
    stopped.recordEvents([
      { seq: 1, kind: SESSION_EVENT_KINDS.STARTED, payload: {}, occurredAt: new Date() },
      { seq: 2, kind: SESSION_EVENT_KINDS.STOPPED, payload: {}, occurredAt: new Date() },
    ]);
    const { handler, dispatch } = harness(stopped);
    await expect(handler.execute(paste(stopped.id, PNG))).rejects.toMatchObject({
      code: 'SESSIONS_014',
    });
    expect(dispatch.pasteFile).not.toHaveBeenCalled();
  });

  it('answers SESSIONS_016 for a host with no link, rather than a paste that never lands', async () => {
    const session = openSession();
    const { handler } = harness(session, { delivered: false, hints: ['host_offline'] });
    await expect(handler.execute(paste(session.id, PNG))).rejects.toMatchObject({
      code: 'SESSIONS_016',
    });
  });

  it('answers SESSIONS_017 for a runner that predates images', async () => {
    const session = openSession();
    const { handler } = harness(session, { delivered: false, hints: ['not_supported'] });
    await expect(handler.execute(paste(session.id, PNG))).rejects.toMatchObject({
      code: 'SESSIONS_017',
    });
  });
});
