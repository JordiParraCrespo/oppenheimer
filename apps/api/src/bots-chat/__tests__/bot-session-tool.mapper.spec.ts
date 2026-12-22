import type { SessionDecision } from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import { ProjectEntity, type ProjectProps } from '../../projects/domain/project.entity';
import {
  clippedTask,
  closeSummary,
  decisionAnswerOf,
  decisionAnswerSummary,
  describeDecision,
  groupScanOf,
  invalidBodyRefusal,
  pickRepository,
  planSession,
  promptSummary,
  readAfterHint,
  repositoryOf,
  SESSION_GROUP_PHRASES,
  sentTurnOf,
  sessionActionAnswer,
  sessionHostId,
  sessionLaunchRefusal,
  sessionPlaceRefusal,
  sessionSummary,
  waitViewOf,
} from '../bot-session-tool.mapper';

/**
 * How `sessions_start` decides what to start, before anything is dispatched:
 * the host falls back from the one named to the project's default to the
 * home host, the repository to the project's default, and a missing or
 * wrong part comes back as the sentence the model needs. Then the words the
 * other session tools answer and put on a card: a decision waiting, its
 * answer, a stop, a close. The dispatch is the session tools' spec.
 */
const HOME = '11111111-1111-4111-8111-111111111111';
const PROJECT_HOST = '22222222-2222-4222-8222-222222222222';
const PROJECT = '33333333-3333-4333-8333-333333333333';
const INSTALLATION = '44444444-4444-4444-8444-444444444444';

function repository(
  overrides: Partial<ProjectProps['repositories'][number]> = {},
): ProjectProps['repositories'][number] {
  return {
    installationId: INSTALLATION,
    githubRepoId: '42',
    repositoryFullName: 'acme/app',
    baseBranch: 'main',
    isDefault: true,
    ...overrides,
  };
}

const project = (overrides: Partial<ProjectProps> = {}) =>
  ProjectEntity.create({
    id: PROJECT,
    props: {
      organizationId: 'org-1',
      name: 'App',
      slug: 'app',
      archivedAt: null,
      createdByUserId: null,
      repositories: [repository()],
      defaultHostId: null,
      defaultAgent: null,
      isUnassigned: false,
      ...overrides,
    },
  });

describe('planSession', () => {
  it('runs on the project’s default host before the home host, in its default repository', () => {
    const plan = planSession({ task: 'Fix it' }, project({ defaultHostId: PROJECT_HOST }), HOME);
    expect(plan).toMatchObject({
      hostId: PROJECT_HOST,
      body: { checkouts: [{ githubRepoId: 42, baseBranch: 'main' }], prompt: 'Fix it' },
    });
  });

  it('falls back to the home host, and starts Claude Code unless told otherwise', () => {
    expect(planSession({ task: 'Fix it' }, project(), HOME)).toMatchObject({
      hostId: HOME,
      body: { agent: 'claude-code' },
    });
  });

  // Nobody sits at a bot's terminal: left to the API's default (`ask`), the
  // agent would wait on its first approval forever.
  it('starts every session at auto, in a worktree or a folder', () => {
    expect(planSession({ task: 'Fix it' }, project(), HOME)).toMatchObject({
      body: { launch: { permission: 'auto' } },
    });
    expect(planSession({ task: 'Fix it', folder: '/srv/app' }, null, HOME)).toMatchObject({
      body: { launch: { permission: 'auto' } },
    });
  });

  // What breaks this: a bot asked to start work in the background whose
  // session still lands in the person's sidebar.
  it('starts the session hidden when the bot asks, and shown otherwise', () => {
    expect(planSession({ task: 'Fix it', hidden: true }, project(), HOME)).toMatchObject({
      body: { hidden: true },
    });
    const shown = planSession({ task: 'Fix it' }, project(), HOME);
    expect('body' in shown && shown.body.hidden).toBeFalsy();
  });

  it('asks for a project or a folder, and for a host when there is no default', () => {
    expect(planSession({ task: 'x' }, null, HOME)).toEqual({
      refusal: expect.stringContaining('named neither a project_id'),
    });
    // A repository alone names no project: refused, never matched to one.
    expect(planSession({ task: 'x', repository: 'acme/app' }, null, HOME)).toEqual({
      refusal: expect.stringContaining('repository acme/app was given without a project_id'),
    });
    expect(planSession({ task: 'x', folder: '/srv/app' }, null, null)).toMatchObject({
      refusal: expect.stringContaining('Ask which host to use'),
    });
  });

  it('names the project’s repositories when the one asked for is not among them', () => {
    expect(planSession({ task: 'x', repository: 'acme/other' }, project(), HOME)).toEqual({
      refusal: 'The project has no repository acme/other. Its repositories: acme/app.',
    });
  });

  it('refuses a session the sessions’ schema would refuse, naming the field', () => {
    expect(planSession({ task: 'x', folder: 'relative/path' }, null, HOME)).toMatchObject({
      refusal: expect.stringContaining('folder'),
    });
  });

  // What breaks this: a bot that answers "I can't choose the model when I
  // start a session" because its session never carries the person's choice.
  it('launches on the model, effort and permission the person named, from the branch they named', () => {
    const plan = planSession(
      {
        task: 'Fix it',
        model: 'Opus 5.5',
        effort: 'high',
        permission: 'full',
        base_branch: 'develop',
      },
      project(),
      HOME,
    );
    expect(plan).toMatchObject({
      body: {
        agent: 'claude-code',
        launch: { model: 'claude-opus-5-5', effort: 'high', permission: 'full' },
        checkouts: [{ githubRepoId: 42, baseBranch: 'develop' }],
      },
    });
  });

  it('checks the model against the agent the session runs, the project’s default included', () => {
    expect(
      planSession({ task: 'x', model: 'GPT-6.1 Sol' }, project({ defaultAgent: 'codex' }), HOME),
    ).toMatchObject({ body: { agent: 'codex', launch: { model: 'gpt-6.1-sol' } } });
    expect(planSession({ task: 'x', model: 'GPT-6.1 Sol' }, project(), HOME)).toMatchObject({
      refusal: expect.stringContaining('Claude Code has no model "GPT-6.1 Sol"'),
    });
  });

  it('refuses a base branch for a folder session, which checks nothing out', () => {
    expect(
      planSession({ task: 'x', folder: '/srv/app', base_branch: 'develop' }, null, HOME),
    ).toMatchObject({ refusal: expect.stringContaining('base_branch') });
  });

  it('names a rejected prompt as the tool’s task, the field the model wrote', () => {
    expect(planSession({ task: 'a'.repeat(5_000) }, project(), HOME)).toMatchObject({
      refusal: expect.stringContaining('(task)'),
    });
  });
});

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

describe('sentTurnOf', () => {
  // What breaks this: send_to_session watching a task its prompt did not
  // open, so the bot waits for a wake that never comes.
  it('is the next task after a finished one, the live one it joins, or the first', () => {
    expect(sentTurnOf({ seq: 2, state: 'completed' })).toBe(3);
    expect(sentTurnOf({ seq: 2, state: 'in_progress' })).toBe(2);
    expect(sentTurnOf(null)).toBe(1);
  });
});

/** The refusals whose words the model acts on in the same turn. */
const NAME_A_PLACE =
  "Nothing was started: sessions_start needs where to work, and this call named neither a project_id (to work in one of its repositories) nor a folder on the host. Call sessions_start again in this turn with the same task and one of them. If create_project or list_projects already answered the project's id in this conversation, pass that id as project_id. Otherwise call list_projects and use the id of the project the person named; if more than one could fit, or none does, ask the person which they mean rather than picking one.";
const NAME_ITS_PROJECT =
  "Nothing was started: repository acme/app was given without a project_id, and sessions_start finds a repository only through the project that holds it. Call sessions_start again in this turn with the same task, the same repository and that project's id as project_id. If create_project or list_projects already answered it in this conversation, pass that id; otherwise call list_projects and use the project whose repositories include acme/app. If more than one holds it, or none does, ask the person which they mean rather than picking one.";

describe('the session a plan starts, whole', () => {
  // The regression: a field the composer sends and a bot's session silently lacks.
  it('is a worktree of the named repository, cut from the named branch', () => {
    expect(
      planSession(
        {
          task: 'Fix it',
          project_id: PROJECT,
          repository: 'ACME/Docs',
          host_id: HOME,
          agent: 'codex',
          base_branch: 'develop',
          name: 'Fix docs',
          hidden: true,
        },
        project({
          defaultHostId: PROJECT_HOST,
          repositories: [
            repository(),
            repository({
              githubRepoId: '43',
              repositoryFullName: 'acme/docs',
              baseBranch: 'trunk',
              isDefault: false,
            }),
          ],
        }),
        null,
      ),
    ).toEqual({
      hostId: HOME,
      body: {
        hostId: HOME,
        agent: 'codex',
        projectId: PROJECT,
        name: 'Fix docs',
        prompt: 'Fix it',
        launch: { permission: 'auto' },
        hidden: true,
        checkouts: [{ installationId: INSTALLATION, githubRepoId: 43, baseBranch: 'develop' }],
        cwdGithubRepoId: 43,
      },
    });
  });

  it('is the folder alone, in the project when one is named', () => {
    expect(
      planSession({ task: 'Tidy', project_id: PROJECT, folder: '/srv/app' }, project(), HOME),
    ).toEqual({
      hostId: HOME,
      body: {
        hostId: HOME,
        agent: 'claude-code',
        projectId: PROJECT,
        prompt: 'Tidy',
        launch: { permission: 'auto' },
        folder: '/srv/app',
        checkouts: [],
      },
    });
  });
});

describe('what a plan refuses, in the words the model reads', () => {
  it('names a place first, before the host, the branch and the launch', () => {
    const wrong = { task: 'x', base_branch: 'develop', model: 'nope' };
    expect(planSession(wrong, null, null)).toEqual({ refusal: NAME_A_PLACE });
    expect(planSession({ ...wrong, repository: 'acme/app' }, null, null)).toEqual({
      refusal: NAME_ITS_PROJECT,
    });
    // The id was given and no project came back: the place is named, the project is not.
    expect(planSession({ task: 'x', project_id: PROJECT }, null, HOME)).toEqual({
      refusal: NAME_A_PLACE,
    });
    expect(planSession({ ...wrong, folder: '/srv/app' }, null, null)).toEqual({
      refusal:
        'No host given, and neither the project nor you have a default one. Ask which host to use (list_hosts).',
    });
    expect(planSession({ ...wrong, folder: '/srv/app' }, null, HOME)).toEqual({
      refusal:
        'A folder session runs in the folder as it is: base_branch takes a repository. Leave one out.',
    });
  });

  it('says a project with no repository needs a folder or one', () => {
    expect(planSession({ task: 'x' }, project({ repositories: [] }), HOME)).toEqual({
      refusal:
        'The project has no repository. Use a folder, or ask the person to add one to the project.',
    });
    expect(
      planSession({ task: 'x', repository: 'acme/app' }, project({ repositories: [] }), HOME),
    ).toEqual({ refusal: 'The project has no repository acme/app. Its repositories: none.' });
  });

  it('names each rejected field once, as the tool’s input spells it', () => {
    expect(
      planSession(
        { task: '', project_id: PROJECT, host_id: 'build-02', base_branch: '-bad' },
        project(),
        null,
      ),
    ).toEqual({
      refusal:
        'Not started: the session would be invalid (host_id, task). Check the task, folder, base branch and name.',
    });
    expect(
      invalidBodyRefusal(
        [
          { path: ['prompt'] },
          { path: ['prompt'] },
          { path: ['hostId'] },
          { path: ['projectId'] },
          { path: ['checkouts', 0, 'baseBranch'] },
          { path: ['launch', 'effort'] },
          { path: [] },
        ],
        'Check them.',
      ),
    ).toBe(
      'Not started: the session would be invalid (task, host_id, project_id, base_branch, launch.effort, input). Check them.',
    );
    expect(planSession({ task: 'x', folder: 'relative' }, null, HOME)).toEqual({
      refusal:
        'Not started: the session would be invalid (folder). Check the task, folder, base branch and name.',
    });
  });

  it('refuses the same place and launch before any card is made', () => {
    expect(sessionPlaceRefusal({})).toBe(NAME_A_PLACE);
    expect(sessionPlaceRefusal({ repository: 'acme/app' })).toBe(NAME_ITS_PROJECT);
    expect(sessionPlaceRefusal({ project_id: PROJECT })).toBeNull();
    expect(sessionPlaceRefusal({ folder: '/srv/app', repository: 'acme/app' })).toBeNull();

    expect(sessionLaunchRefusal({ task: 'x' }, null)).toBeNull();
    expect(sessionLaunchRefusal({ task: 'x', model: 'opus 5.5' }, project())).toBeNull();
    expect(
      sessionLaunchRefusal({ task: 'x', model: 'opus 5.5' }, project({ defaultAgent: 'codex' })),
    ).toMatch(/^Codex has no model "opus 5\.5"\. Its models: /);
  });
});

describe('the host and the repository a call falls back to', () => {
  it('is the host named, then the project’s, then the bot’s home', () => {
    const hosted = project({ defaultHostId: PROJECT_HOST });
    expect(sessionHostId({ host_id: 'named' }, hosted, HOME)).toBe('named');
    expect(sessionHostId({}, hosted, HOME)).toBe(PROJECT_HOST);
    expect(sessionHostId({}, project(), HOME)).toBe(HOME);
    expect(sessionHostId({}, null, null)).toBeNull();
  });

  it('is the repository named in any case, else the default, else none', () => {
    const two = project({
      repositories: [
        repository({ isDefault: false }),
        repository({ githubRepoId: '43', repositoryFullName: 'acme/docs', baseBranch: 'trunk' }),
      ],
    });
    expect(repositoryOf(two, 'ACME/App')).toBe('acme/app');
    expect(repositoryOf(two, undefined)).toBe('acme/docs');
    expect(repositoryOf(two, 'acme/other')).toBeNull();
    expect(repositoryOf(project({ repositories: [] }), undefined)).toBeNull();
    expect(pickRepository(two, undefined)).toEqual({
      installationId: INSTALLATION,
      githubRepoId: 43,
      baseBranch: 'trunk',
    });
    expect(pickRepository(two, 'acme/other')).toEqual({
      reason: 'The project has no repository acme/other. Its repositories: acme/app, acme/docs.',
    });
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

  it('cuts the task to 200 characters, the mark among them', () => {
    expect(clippedTask(`${'x'.repeat(200)}  `)).toBe('x'.repeat(200));
    expect(clippedTask('x'.repeat(201))).toBe(`${'x'.repeat(199)}…`);
  });
});

function permission(
  overrides: Partial<Extract<SessionDecision, { kind: 'permission' }>> = {},
): SessionDecision {
  return {
    kind: 'permission',
    id: 'dialog-1',
    title: 'Run pnpm test?',
    detail: 'pnpm test',
    options: [{ label: 'Yes' }, { label: 'No' }],
    ...overrides,
  };
}

function questions(): Extract<SessionDecision, { kind: 'question' }> {
  return {
    kind: 'question',
    id: 'ask-1',
    questions: [
      {
        header: 'Scope',
        question: 'Which package?',
        multiSelect: false,
        options: [
          { label: 'api', description: 'd'.repeat(121) },
          { label: 'web', description: null },
        ],
      },
      {
        header: null,
        question: 'Which checks?',
        multiSelect: true,
        options: [
          { label: 'lint', description: null },
          { label: 'test', description: 'Unit only' },
        ],
      },
    ],
  };
}

describe('a decision a session waits on, as the bot reads it', () => {
  it('lists a permission dialog’s options by the number the answer takes', () => {
    expect(describeDecision(permission())).toEqual([
      '- waiting on a permission dialog (decision dialog-1): Run pnpm test?',
      '  about: pnpm test',
      '  option 0: Yes',
      '  option 1: No',
    ]);
    expect(describeDecision(permission({ detail: null }))).toHaveLength(3);
    expect(describeDecision(permission({ detail: 'x'.repeat(501) }))[1]).toBe(
      `  about: ${'x'.repeat(500)}… (cut)`,
    );
  });

  it('lists each question, its picks, and which take several', () => {
    expect(describeDecision(questions())).toEqual([
      '- waiting on 2 questions (decision ask-1):',
      '  question 0: Which package?',
      `    pick 0: api (${'d'.repeat(120)}… (cut))`,
      '    pick 1: web',
      '  question 1 (several may be picked): Which checks?',
      '    pick 0: lint',
      '    pick 1: test (Unit only)',
    ]);
    const one = { ...questions(), questions: questions().questions.slice(1) };
    expect(describeDecision(one)[0]).toBe('- waiting on a question (decision ask-1):');
  });
});

describe('an answer to a decision', () => {
  const session = (pendingDecision: SessionDecision | null) => ({
    id: 'session-1',
    name: 'Fix login',
    pendingDecision,
  });

  it('goes on the card by the labels it picks, never their numbers', () => {
    expect(
      decisionAnswerSummary({ decision_id: 'dialog-1', option: 0 }, session(permission())),
    ).toEqual({ line: 'Answer "Fix login"\'s dialog "Run pnpm test?": Yes' });
    expect(
      decisionAnswerSummary(
        {
          decision_id: 'ask-1',
          answers: [{ picks: [], other: '  the CLI ' }, { picks: [0, 1, 5] }],
        },
        session(questions()),
      ),
    ).toEqual({
      line: 'Answer "Fix login": Which package? "the CLI"; Which checks? lint, test, option 5',
    });
    expect(
      decisionAnswerSummary(
        { decision_id: 'ask-1', answers: [{ picks: [1] }, { picks: [], other: ' ' }] },
        session(questions()),
      ),
    ).toEqual({ line: 'Answer "Fix login": Which package? web; Which checks? (nothing)' });
  });

  it('is cut to 200 characters on the card', () => {
    const long = permission({ title: `Run ${'x'.repeat(200)}` });
    expect(decisionAnswerSummary({ decision_id: 'dialog-1', option: 1 }, session(long))).toEqual({
      line: `Answer "Fix login"'s dialog "Run ${'x'.repeat(195)}…": No`,
    });
  });

  it('is refused when it is for another decision, or none waits', () => {
    expect(
      decisionAnswerSummary({ decision_id: 'dialog-0', option: 0 }, session(permission())),
    ).toEqual({
      refusal:
        'Session session-1 now waits on decision dialog-1, not dialog-0. Read it again with get_session, then answer that one.',
    });
    expect(decisionAnswerSummary({ decision_id: 'dialog-1', option: 0 }, session(null))).toEqual({
      refusal:
        'Session session-1 waits on no decision now. Read it again with get_session to see where it is.',
    });
  });

  it('is refused when it does not fit what was asked', () => {
    const needsOption = {
      refusal: 'A permission dialog takes option, one of 0 to 1. Call again with option.',
    };
    expect(
      decisionAnswerSummary({ decision_id: 'dialog-1', option: 2 }, session(permission())),
    ).toEqual(needsOption);
    expect(decisionAnswerSummary({ decision_id: 'dialog-1' }, session(permission()))).toEqual(
      needsOption,
    );
    const needsAnswers = {
      refusal:
        'That decision has 2 question(s): give one answer for each, in order, and call again.',
    };
    expect(decisionAnswerSummary({ decision_id: 'ask-1' }, session(questions()))).toEqual(
      needsAnswers,
    );
    expect(
      decisionAnswerSummary(
        { decision_id: 'ask-1', answers: [{ picks: [0] }] },
        session(questions()),
      ),
    ).toEqual(needsAnswers);
  });

  it('reaches the session with its own words trimmed, and none as null', () => {
    expect(
      decisionAnswerOf({
        decision_id: 'ask-1',
        answers: [
          { picks: [1], other: '  only the API ' },
          { picks: [0], other: ' ' },
          { picks: [] },
        ],
      }),
    ).toEqual({
      id: 'ask-1',
      answers: [
        { picks: [1], other: 'only the API' },
        { picks: [0], other: null },
        { picks: [], other: null },
      ],
      option: undefined,
    });
    expect(decisionAnswerOf({ decision_id: 'dialog-1', option: 1 })).toEqual({
      id: 'dialog-1',
      answers: undefined,
      option: 1,
    });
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

describe('what a stop, a restart or a close answers', () => {
  it.each([
    [
      'stop',
      'Session s1 is stopped.',
      'Asked session s1 to stop. It stops once its host hears it; get_session shows when it has.',
      "Session s1's host is offline, so the stop did not reach it and is not sent again. When the host is back, check with get_session and call stop_session again if its agent still runs.",
    ],
    [
      'restart',
      'Session s1 is restarted.',
      'Asked session s1 to restart. It is back once its host brings the terminal up, usually within a minute: get_session shows it no longer stopped; send your prompt then, not before.',
      "Session s1's host is offline, so the restart did not reach it and is not sent again. When the host is back (list_hosts), call restart_session again.",
    ],
    [
      'close',
      'Session s1 is closed.',
      'Asked session s1 to close. It closes once its host hears it; get_session shows when it has, or why the host refused.',
      'Asked session s1 to close. Its host is offline: the close is sent when it comes back. It closes once its host hears it; get_session shows when it has, or why the host refused.',
    ],
  ] as const)('tells a %s done here from one sent and one its host missed', (verb, ...answers) => {
    const answer = (doneHere: boolean, hints: string[]) =>
      sessionActionAnswer({ verb, sessionId: 's1', hints, doneHere });
    const [done, sent, offline] = answers;
    expect(answer(true, ['host_offline'])).toBe(done);
    expect(answer(false, ['something_else'])).toBe(sent);
    expect(answer(false, ['host_offline'])).toBe(offline);
  });
});

describe('what the reads of a session say', () => {
  it('names every group as the person’s sidebar means it', () => {
    expect(SESSION_GROUP_PHRASES).toEqual({
      working: 'the agent is at work',
      'waiting-on-you': 'needs a person: it failed, is blocked on a question, or is stuck starting',
      'ready-for-review': 'finished, with a report nobody has read yet',
      landing: 'its pull request is open and approved, not yet merged',
      idle: 'at its prompt, nothing new to read',
      resolved: 'closed',
    });
  });

  it('scans for a group that is derived, and filters on the one that is stored', () => {
    expect(groupScanOf(undefined, 200)).toBeNull();
    expect(groupScanOf('resolved', 200)).toEqual({ state: 'resolved' });
    expect(groupScanOf('idle', 200)).toEqual({ scan: 200, group: 'idle' });
  });

  it('waits on the session’s latest task, or its close', () => {
    expect(waitViewOf({ isResolved: true, latestTurn: null })).toEqual({
      resolved: true,
      latestTurn: null,
    });
    expect(waitViewOf({ isResolved: false, latestTurn: { seq: 2, state: 'failed' } })).toEqual({
      resolved: false,
      latestTurn: { seq: 2, state: 'failed' },
    });
  });

  it('ends with where its log was, the first entry included, or with nothing', () => {
    expect(readAfterHint(0)).toBe(
      ' Its log was at entry 0: sessions_read with after_seq 0 reads only what followed.',
    );
    expect(readAfterHint(undefined)).toBe('');
  });
});
