import { SessionCloudRunEntity } from '../../../sessions/domain/session-cloud-run.entity';
import { SESSION_EVENT_KINDS } from '../../../sessions/domain/session-state.policy';
import { WorkSessionEntity } from '../../../sessions/domain/work-session.entity';
import {
  type CloudSessionPlan,
  cloudLinkOf,
  cloudStartAnswer,
  describeCloudSession,
  sessionStartOf,
} from '../bot-cloud-session.policy';

/**
 * One describer for a session's cloud half, whichever kind it is: what
 * `get_session` prints and what `sessions_start` waits for. A host
 * session has none; a host-started cloud is linked by the id its host
 * reported; a launched one by the page its vendor gave, with the run.
 */
const base = {
  organizationId: 'org-1',
  projectId: 'project-1',
  createdByUserId: 'owner-1',
  slug: 'bold-otter-3f9a7k',
};

function hostStarted(agent: 'claude-code' | 'codex', id: string | null): WorkSessionEntity {
  const session = WorkSessionEntity.request({ ...base, hostId: 'host-1', agent, place: 'cloud' });
  if (id) {
    session.recordEvent({
      seq: 1,
      kind: SESSION_EVENT_KINDS.STARTED,
      payload: { agentSessionId: id, checkouts: [] },
      occurredAt: new Date(),
    });
  }
  return session;
}

function launched(pullRequestUrl: string | null): WorkSessionEntity {
  return WorkSessionEntity.requestCloud({
    ...base,
    id: 'session-1',
    agent: 'cursor',
    cloudRun: SessionCloudRunEntity.launched(
      {
        organizationId: 'org-1',
        sessionId: 'session-1',
        provider: 'cursor',
        externalId: 'bc-session-1',
        url: 'https://cursor.com/agents?id=bc-session-1',
        repositoryUrl: 'https://github.com/acme/xrp-mobile',
        run: { runId: 'run-1', status: 'finished', branch: null, pullRequestUrl, summary: null },
      },
      new Date(),
    ),
  });
}

describe('the cloud half of a session', () => {
  it('is nothing for a session that runs on its host', () => {
    const session = WorkSessionEntity.request({ ...base, hostId: 'host-1', agent: 'claude-code' });
    expect(cloudLinkOf(session)).toBeNull();
    expect(describeCloudSession(session)).toBeNull();
  });

  it('links a host-started cloud by the id its host reported, at its own vendor', () => {
    expect(cloudLinkOf(hostStarted('claude-code', 'session_014a8EH8DJs95X1i'))).toBe(
      'https://claude.ai/code/session_014a8EH8DJs95X1i',
    );
    expect(cloudLinkOf(hostStarted('codex', 'task_e_6823abc'))).toBe(
      'https://chatgpt.com/codex/tasks/task_e_6823abc',
    );
  });

  it('says a host-started cloud has no link until its host reports one', () => {
    expect(cloudLinkOf(hostStarted('claude-code', null))).toBeNull();
    expect(describeCloudSession(hostStarted('claude-code', null))).toBe(
      '- cloud session: no link yet',
    );
  });

  it('links a launched cloud by its vendor page, with its run and pull request', () => {
    expect(describeCloudSession(launched('https://github.com/acme/xrp-mobile/pull/7'))).toBe(
      '- cloud session: https://cursor.com/agents?id=bc-session-1 (finished, pull request https://github.com/acme/xrp-mobile/pull/7)',
    );
    expect(describeCloudSession(launched(null))).toBe(
      '- cloud session: https://cursor.com/agents?id=bc-session-1 (finished)',
    );
  });

  // What breaks this: 2026-11-15, a bot told only "sessions_read says why"
  // when its Claude Code cloud session failed on a host not signed in to
  // claude.ai, which stopped there with other hosts online.
  it('points a failed host-started cloud at another signed-in host', () => {
    const session = hostStarted('claude-code', null);
    session.recordEvent({
      seq: 1,
      kind: SESSION_EVENT_KINDS.FAILED,
      payload: { reason: 'agent_failed' },
      occurredAt: new Date(),
    });
    const plan = { kind: 'host', agent: 'claude-code', hostId: 'host-1' } as CloudSessionPlan;
    const answer = cloudStartAnswer(plan, 'session-1', session);
    expect(answer).toContain('could not start its Claude Code cloud session');
    expect(answer).toContain(
      'try another online host that has claude (list_hosts shows it installed; signed-in shows only when it starts)',
    );
  });
});

/**
 * The batch's card line: one place said once when every session shares it,
 * each session's own place beside it when they do not, and a long name cut
 * on code points so the stored summary never holds half an emoji.
 */
// What breaks these: a default that sends repository work to a host, or a
// field one place does not take starting a session the person did not mean.
describe('where sessions_start runs a session', () => {
  const task = 'Fix the failing test';

  it('runs work on a repository in the cloud by default', () => {
    expect(sessionStartOf({ task, project_id: 'project-1' })).toMatchObject({
      where: 'cloud',
      input: { task, project_id: 'project-1' },
    });
  });

  it('runs on a host what only a host runs: a folder, a host agent, full access', () => {
    expect(sessionStartOf({ task, folder: '/srv/app' })).toMatchObject({ where: 'host' });
    expect(sessionStartOf({ task, project_id: 'p', agent: 'opencode' })).toMatchObject({
      where: 'host',
    });
    expect(sessionStartOf({ task, project_id: 'p', permission: 'full' })).toMatchObject({
      where: 'host',
    });
  });

  it('runs on a host when the call says so, without its cloud-only fields', () => {
    const start = sessionStartOf({ task, project_id: 'p', where: 'host', wait_seconds: 60 });
    expect(start).toMatchObject({ where: 'host', input: { project_id: 'p' } });
    expect('input' in start && 'where' in start.input).toBe(false);
  });

  it('refuses what the place it names cannot take, before anything starts', () => {
    expect(sessionStartOf({ task, folder: '/srv/app', where: 'cloud' })).toHaveProperty('refusal');
    expect(
      sessionStartOf({ task, project_id: 'p', where: 'cloud', permission: 'full' }),
    ).toHaveProperty('refusal');
    expect(
      sessionStartOf({ task, project_id: 'p', where: 'cloud', agent: 'opencode' }),
    ).toHaveProperty('refusal');
    expect(
      sessionStartOf({ task, project_id: 'p', where: 'host', agent: 'cursor' }),
    ).toHaveProperty('refusal');
    expect(
      sessionStartOf({ task, project_id: 'p', where: 'host', codex_environment: 'env-1' }),
    ).toHaveProperty('refusal');
  });

  it('refuses a cloud start that names no project, saying how to call again', () => {
    expect(sessionStartOf({ task })).toEqual({
      refusal: expect.stringContaining('project_id'),
    });
  });
});
