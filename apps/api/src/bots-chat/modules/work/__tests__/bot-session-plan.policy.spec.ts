import { describe, expect, it } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import {
  HOME,
  INSTALLATION,
  PROJECT,
  PROJECT_HOST,
  project,
  repository,
} from '../../../__tests__/session-project.spec-support';
import {
  invalidBodyRefusal,
  pickRepository,
  planSession,
  repositoryOf,
  sessionHostId,
  sessionLaunchRefusal,
  sessionPlaceRefusal,
} from '../application/sessions/bot-session-plan.policy';

/**
 * How `sessions_start` decides what to start, before anything is dispatched:
 * the host falls back from the one named to the project's default to the
 * home host, the repository to the project's default, and a missing or
 * wrong part comes back as the sentence the model needs. The dispatch is the
 * session tools' spec.
 */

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
        { task: '', project_id: PROJECT, host_id: testId('build-02'), base_branch: '-bad' },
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
    expect(sessionHostId({ host_id: testId('named') }, hosted, HOME)).toBe('named');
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
