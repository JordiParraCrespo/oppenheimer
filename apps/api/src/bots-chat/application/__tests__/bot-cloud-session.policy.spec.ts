import type { ProjectEntity } from '../../../projects/domain/project.entity';
import { SessionCloudRunEntity } from '../../../sessions/domain/session-cloud-run.entity';
import { SESSION_EVENT_KINDS } from '../../../sessions/domain/session-state.policy';
import { WorkSessionEntity } from '../../../sessions/domain/work-session.entity';
import {
  type CloudSessionPlan,
  cloudLinkOf,
  cloudSessionsItemLabel,
  cloudSessionsSummary,
  cloudStartAnswer,
  describeCloudSession,
} from '../bot-cloud-session.policy';

/**
 * One describer for a session's cloud half, whichever kind it is: what
 * `get_session` prints and what `start_cloud_session` waits for. A host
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

  // What breaks this: 2026-11-15, a bot told only "read_session says why"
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
      'so try another online host that has claude (list_hosts shows it installed; whether it is signed in shows only when it starts)',
    );
  });
});

/**
 * The batch's card line: one place said once when every session shares it,
 * each session's own place beside it when they do not, and a long name cut
 * on code points so the stored summary never holds half an emoji.
 */
describe('a batch of cloud sessions on its card', () => {
  const project = {
    id: 'project-1',
    repositories: [{ repositoryFullName: 'acme/app', isDefault: true }],
  } as unknown as ProjectEntity;

  it('names the place each session runs when they differ, with the entries it holds', () => {
    const summary = cloudSessionsSummary(
      [
        {
          input: { task: 'a', project_id: 'project-1', name: 'One' },
          project,
          hostName: 'build-02',
        },
        {
          input: { task: 'b', project_id: 'project-1', name: 'Two', agent: 'cursor' },
          project,
          hostName: null,
        },
      ],
      500,
    );
    expect(summary).toBe(
      'Start 2 cloud sessions: Claude Code from build-02 in acme/app (1); Cursor in acme/app, on your Cursor key (2): 1. One; 2. Two',
    );
  });

  // What breaks this: a long batch cut at the card's 500 characters before
  // the entry that runs on the owner's vendor key is named.
  it('keeps every place within the card’s limit, counting the names that do not fit', () => {
    const items = Array.from({ length: 10 }, (_, index) => ({
      input: {
        task: `Review the payments module number ${index} for race conditions and limits`,
        project_id: 'project-1',
        ...(index === 9 ? { agent: 'cursor' as const, model: 'gpt-5' } : {}),
      },
      project,
      hostName: 'build-02',
    }));
    const summary = cloudSessionsSummary(items, 500);
    expect(Array.from(summary).length).toBeLessThanOrEqual(500);
    expect(summary).toContain('Cursor in acme/app, on your Cursor key, model gpt-5 (10)');
    expect(summary).toMatch(/and \d+ more$/);
  });

  it('cuts a long name on code points, never inside an emoji', () => {
    const label = cloudSessionsItemLabel({
      task: 'x',
      project_id: 'p',
      name: `${'a'.repeat(46)}🚀🚀🚀`,
    });
    expect(label).toBe(`${'a'.repeat(46)}🚀…`);
  });
});
