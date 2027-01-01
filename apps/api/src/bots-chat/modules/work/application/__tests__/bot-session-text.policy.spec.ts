import { describe, expect, it } from 'vitest';
import { PROJECT, project, repository } from '../../../../__tests__/session-project.spec-support';
import { closeSummary, promptSummary, sessionSummary } from '../sessions/bot-session-text.policy';

/**
 * What the person reads on the card of a session tool's call: a start, a
 * prompt, a close. What breaks it: a yes asked for without saying what it
 * lets run, where, or what it loses. Whether a start is allowed is
 * `bot-session-plan.policy.spec.ts`'s, an answer's line
 * `bot-session-decision.policy.spec.ts`'s.
 */

describe('sessionSummary', () => {
  // What breaks this: a card that asks for a yes without saying the session
  // runs with full access, or on which model.
  it('names the launch the person is approving, and only what they chose', () => {
    expect(
      sessionSummary(
        {
          task: 'Fix it',
          model: 'opus 5.5',
          effort: 'high',
          permission: 'full',
          base_branch: 'develop',
        },
        project(),
        'build-02',
      ),
    ).toBe(
      'Start Claude Code (Opus 5.5, high effort, full access) on build-02 in acme/app from develop, and hear back when it ends: Fix it',
    );
    expect(sessionSummary({ task: 'Fix it' }, project(), 'build-02')).toBe(
      'Start Claude Code on build-02 in acme/app, and hear back when it ends: Fix it',
    );
  });
});

describe('where the card says a session runs', () => {
  const start = 'Start Claude Code on build-02';
  const end = ', and hear back when it ends: Fix it';

  it('names the repository asked for, not the default, and no place when there is none', () => {
    const two = project({
      repositories: [
        repository(),
        repository({ githubRepoId: '43', repositoryFullName: 'acme/docs', isDefault: false }),
      ],
    });
    expect(sessionSummary({ task: 'Fix it', repository: 'acme/docs' }, two, 'build-02')).toBe(
      `${start} in acme/docs${end}`,
    );
    expect(sessionSummary({ task: 'Fix it' }, null, 'build-02')).toBe(`${start}${end}`);
  });
});

describe('the card’s line for a start', () => {
  it('says where it runs, that it is hidden, and when nobody will hear back', () => {
    expect(
      sessionSummary(
        { task: 'Tidy\n\n  up', folder: '/srv/app', base_branch: 'develop', watch: false },
        project(),
        null,
      ),
    ).toBe('Start Claude Code on no host yet in /srv/app: Tidy up');
    expect(
      sessionSummary(
        { task: 'Fix it', project_id: PROJECT, base_branch: 'develop', hidden: true },
        null,
        'build-02',
      ),
    ).toBe(
      `Start Claude Code on build-02 in project ${PROJECT} from develop, hidden from your sidebar, and hear back when it ends: Fix it`,
    );
    expect(sessionSummary({ task: 'Fix it' }, project({ defaultAgent: 'codex' }), 'build-02')).toBe(
      'Start Codex on build-02 in acme/app, and hear back when it ends: Fix it',
    );
    expect(sessionSummary({ task: 'Fix it' }, project({ defaultAgent: 'retired' }), 'b')).toBe(
      'Start Claude Code on b in acme/app, and hear back when it ends: Fix it',
    );
  });
});

describe('the card’s line for a prompt and a close', () => {
  const session = { id: 'session-1', name: 'Fix login', pendingDecision: null };

  it('says what the session is told, in one line of at most 200 characters', () => {
    expect(promptSummary({ text: ' Run the\n tests  again ' }, session)).toBe(
      'Tell the session "Fix login": Run the tests again',
    );
    expect(promptSummary({ text: 'x'.repeat(200) }, session)).toBe(
      `Tell the session "Fix login": ${'x'.repeat(200)}`,
    );
    expect(promptSummary({ text: 'x'.repeat(201) }, session)).toBe(
      `Tell the session "Fix login": ${'x'.repeat(199)}…`,
    );
  });

  it('says a close removes the worktree, and any work never pushed', () => {
    expect(closeSummary(session, false)).toBe(
      'Close the session "Fix login" (session-1) and remove its worktree',
    );
    expect(closeSummary(session, true)).toBe(
      'Close the session "Fix login" (session-1) and remove its worktree, even with work never pushed',
    );
  });
});
