import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { Some } from 'oxide.ts';
import { beforeEach, describe, expect, it } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { workSessionRepositoryFake } from '../../../__tests__/session-repository.spec-support';
import {
  type SessionSharedFilesFake,
  sessionSharedFilesFake,
} from '../../../__tests__/sessions-ports.spec-support';
import { SessionLoaderResolver } from '../../../application/session-loader.resolver';
import type { SessionSharedPreviewOutcome } from '../../../application/transcript/session-shared-files.port';
import { SESSION_EVENT_KINDS } from '../../../domain/session-state.policy';
import { WorkSessionEntity } from '../../../domain/work-session.entity';
import { FindSessionSharedPreviewQuery } from '../find-session-shared-preview.query';
import { FindSessionSharedPreviewQueryHandler } from '../find-session-shared-preview.query-handler';

/**
 * A bot's read of a shared file's preview: only a file the session lists, and
 * one the runner kept a preview of, is asked of the host, and of the
 * session's own host about this session; a runner's refusal is `gone` with
 * its code, never a thrown turn. The wire is the relay adapter's spec.
 */

const SCOPE = {
  userId: testId<UserId>('user-1'),
  organizationId: testId<OrganizationId>('org-acme'),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

describe('FindSessionSharedPreviewQueryHandler', () => {
  let outcome: SessionSharedPreviewOutcome;
  let shared: SessionSharedFilesFake;
  let handler: FindSessionSharedPreviewQueryHandler;
  let work: WorkSessionEntity;

  beforeEach(() => {
    work = WorkSessionEntity.request({
      organizationId: testId('org-acme'),
      projectId: testId('project-1'),
      createdByUserId: testId('user-1'),
      hostId: testId('host-1'),
      slug: 'bold-otter-3f9a7k',
      agent: 'claude-code',
    });
    const at = new Date('2026-11-03T10:00:00.000Z');
    work.recordEvents([
      { seq: 1, kind: SESSION_EVENT_KINDS.STARTED, payload: {}, occurredAt: at },
      {
        seq: 2,
        kind: SESSION_EVENT_KINDS.FILE_SHARED,
        payload: {
          id: 'img1',
          name: 'home.png',
          mediaType: 'image/png',
          size: 9,
          hasPreview: true,
        },
        occurredAt: at,
      },
      {
        seq: 3,
        kind: SESSION_EVENT_KINDS.FILE_SHARED,
        payload: {
          id: 'txt1',
          name: 'notes.md',
          mediaType: 'text/markdown',
          size: 9,
          hasPreview: false,
        },
        occurredAt: at,
      },
    ]);
    const sessions = workSessionRepositoryFake({ findOneById: async () => Some(work) });
    shared = sessionSharedFilesFake({ preview: async () => outcome });
    handler = new FindSessionSharedPreviewQueryHandler(new SessionLoaderResolver(sessions), shared);
  });

  const read = (fileId: string) =>
    handler.execute(
      new FindSessionSharedPreviewQuery({ scope: SCOPE, sessionId: work.id, fileId }),
    );

  it("answers the preview, asking the session's own host about this session", async () => {
    outcome = { kind: 'preview', mediaType: 'image/jpeg', data: '/9j/' };
    await expect(read('img1')).resolves.toMatchObject({
      kind: 'preview',
      file: { id: 'img1', name: 'home.png' },
      data: '/9j/',
    });
    expect(shared.preview).toHaveBeenCalledWith('host-1', work.id, 'img1');
  });

  // The regression: any id a bot makes up, or a text file, sent to the host,
  // which would answer it only with a refusal after a round trip.
  it('never asks the host about a file the session does not list, or one with no preview', async () => {
    await expect(read('made-up')).resolves.toEqual({ kind: 'unknown_file' });
    await expect(read('txt1')).resolves.toMatchObject({ kind: 'no_preview', file: { id: 'txt1' } });
    expect(shared.preview).not.toHaveBeenCalled();
  });

  it('answers a refusal from the host as gone, with its code', async () => {
    outcome = { kind: 'failed', code: 'SESS_016', detail: 'cleaned up' };
    await expect(read('img1')).resolves.toMatchObject({ kind: 'gone', code: 'SESS_016' });
    outcome = { kind: 'timed_out' };
    await expect(read('img1')).resolves.toMatchObject({ kind: 'timed_out' });
  });
});
