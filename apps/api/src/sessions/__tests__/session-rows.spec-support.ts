import type { SessionId } from '@oppenheimer/shared';
import { testId } from '../../__tests__/ids.spec-support';
import { INITIAL_SESSION_FOLD } from '../domain/session-state.policy';
import { WorkSessionEntity, type WorkSessionProps } from '../domain/work-session.entity';

/**
 * A session read back from its row as `id`, just requested on a host: for the
 * specs that need one in a state, or under an id, no command leaves it in.
 */
export function storedSession(
  id: SessionId,
  props: Partial<WorkSessionProps> = {},
): WorkSessionEntity {
  return WorkSessionEntity.create({
    id,
    props: {
      ...INITIAL_SESSION_FOLD,
      organizationId: testId('org-1'),
      projectId: testId('project-1'),
      createdByUserId: testId('user-1'),
      hostId: testId('host-1'),
      slug: 'bold-otter-3f9a7k',
      agent: 'claude-code',
      folderPath: null,
      place: 'worktree',
      idempotencyKey: null,
      checkouts: [],
      cloudRun: null,
      origin: 'person',
      botId: null,
      parentSessionId: null,
      childOptions: null,
      latestTurn: null,
      ...props,
    },
  });
}
