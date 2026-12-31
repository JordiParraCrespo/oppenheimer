import { emptyScope } from '@oppenheimer/backend-authz';
import type { UserId } from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { CreateSessionCommand } from '../../sessions/commands/create-session/create-session.command';
import { StartCloudSessionCommand } from '../../sessions/commands/start-cloud-session/start-cloud-session.command';
import { toLaunchCommand, toSessionLaunch } from '../application/runs/run-session-launch.factory';
import { AutomationEntity, type RevisionInput } from '../domain/automation.entity';
import { runRefusalOf } from '../domain/runs/run-refusal.policy';
import { triggerFromInput } from '../domain/triggers/trigger-config.policy';

/**
 * Where a run's session starts (`AUTOMATION_PLACES`): on the host with its
 * permission and effort, in Claude Code's cloud from the host as a
 * `cloud: true` create, or at a vendor with no host. A stored revision this
 * build cannot start is refused rather than started some other way. A launch
 * the vendor refuses for the owner's key pauses the automation rather than
 * failing every run. The guards and the commands that carry these out are the
 * integration suite's.
 */
const repository = { installationId: 'inst-1', githubRepoId: '101', fullName: 'acme/atlas' };

function automation(revision: Partial<RevisionInput>) {
  return AutomationEntity.createNew({
    organizationId: testId('org-1'),
    projectId: testId('project-1'),
    ownerUserId: testId('user-1'),
    name: 'Nightly audit',
    revision: {
      place: 'host',
      hostId: testId('host-1'),
      agent: 'claude-code',
      model: null,
      permission: 'full',
      effort: null,
      prompt: 'Audit the manifests.',
      repositories: [repository],
      createdByUserId: testId('user-1'),
      ...revision,
    },
    triggers: [
      triggerFromInput(
        { source: 'schedule', frequency: 'daily', hour: 9, minute: 0, timezone: 'UTC' },
        0,
      ),
    ],
    active: true,
    now: new Date(),
  });
}

const launchOf = (entity: AutomationEntity) =>
  toSessionLaunch(entity, { repository, baseBranch: 'main' }, 'Go');

describe('the session a run starts', () => {
  it('starts a worktree on the host with the permission the revision holds', () => {
    expect(launchOf(automation({}))).toEqual({
      kind: 'host',
      input: expect.objectContaining({
        hostId: 'host-1',
        agent: 'claude-code',
        checkouts: [{ installationId: 'inst-1', githubRepoId: 101, baseBranch: 'main' }],
        launch: { permission: 'full' },
        prompt: 'Go',
      }),
    });
  });

  it('starts Claude Code’s cloud from the host, with no permission to send', () => {
    const { kind, input } = launchOf(automation({ place: 'claude-cloud', model: 'opus' }));
    expect(kind).toBe('host');
    expect(input).toMatchObject({ hostId: 'host-1', cloud: true, launch: { model: 'opus' } });
    expect(input).not.toHaveProperty('launch.permission');
  });

  it('launches a vendor’s agent with no host, on the run’s repository', () => {
    expect(launchOf(automation({ place: 'cursor', hostId: null, agent: 'cursor' }))).toEqual({
      kind: 'vendor',
      input: {
        provider: 'cursor',
        projectId: 'project-1',
        checkout: { installationId: 'inst-1', githubRepoId: 101, baseBranch: 'main' },
        prompt: 'Go',
      },
    });
  });

  it('refuses a vendor’s place with a host, or a host place with a vendor’s agent', () => {
    expect(() => automation({ place: 'cursor', agent: 'cursor' })).toThrow(
      expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' }),
    );
    expect(() => automation({ place: 'host', agent: 'cursor' })).toThrow(
      expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' }),
    );
    expect(() => automation({ place: 'claude-cloud', agent: 'codex' })).toThrow(
      expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' }),
    );
    expect(() => automation({ place: 'host', hostId: null })).toThrow(
      expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' }),
    );
  });
});

describe('a launch read off a stored revision', () => {
  type SessionRevision = Extract<AutomationEntity['revision'], { kind: 'session' }>;

  /** An automation as its rows hold it: levels and agents no editor would save today. */
  function stored(revision: Partial<SessionRevision>) {
    return AutomationEntity.create({
      id: testId('automation-1'),
      props: {
        organizationId: testId('org-1'),
        target: {
          kind: 'session',
          projectId: testId('project-1'),
          revision: {
            kind: 'session',
            id: 'revision-1',
            number: 1,
            prompt: 'Audit the manifests.',
            createdByUserId: testId('user-1'),
            createdAt: new Date(0),
            place: 'host',
            hostId: testId('host-1'),
            agent: 'claude-code',
            model: 'claude-opus-5-5',
            permission: 'auto',
            effort: 'high',
            repositories: [repository],
            ...revision,
          },
        },
        ownerUserId: testId('user-1'),
        name: 'Nightly audit',
        triggers: [
          triggerFromInput(
            { source: 'schedule', frequency: 'daily', hour: 9, minute: 0, timezone: 'UTC' },
            0,
          ),
        ],
        pausedAt: null,
        pausedReason: null,
        deletedAt: null,
        overlap: null,
        maxRunsPerHour: null,
        version: 1,
      },
    });
  }
  const launch = (entity: AutomationEntity) => toSessionLaunch(entity, { repository }, 'Go');

  it('runs on the host with the revision’s whole launch, from the default branch', () => {
    expect(launch(stored({}))).toStrictEqual({
      kind: 'host',
      input: {
        hostId: 'host-1',
        agent: 'claude-code',
        projectId: 'project-1',
        checkouts: [{ installationId: 'inst-1', githubRepoId: 101 }],
        prompt: 'Go',
        launch: { model: 'claude-opus-5-5', permission: 'auto', effort: 'high' },
      },
    });
  });

  it('sends no effort for a level this build does not know', () => {
    expect(launch(stored({ effort: 'heroic', model: null })).input).toMatchObject({
      launch: { permission: 'auto' },
    });
    expect(launch(stored({ effort: 'heroic' })).input).not.toHaveProperty('launch.effort');
  });

  it('starts the cloud from the host with the model alone: no permission, no effort', () => {
    expect(launch(stored({ place: 'claude-cloud' }))).toStrictEqual({
      kind: 'host',
      input: {
        hostId: 'host-1',
        agent: 'claude-code',
        projectId: 'project-1',
        checkouts: [{ installationId: 'inst-1', githubRepoId: 101 }],
        prompt: 'Go',
        cloud: true,
        launch: { model: 'claude-opus-5-5' },
      },
    });
  });

  it('launches at the vendor with the model, and no branch when the event decided none', () => {
    const vendor = stored({ place: 'cursor', hostId: null, agent: 'cursor', model: 'composer-2' });
    expect(launch(vendor)).toStrictEqual({
      kind: 'vendor',
      input: {
        provider: 'cursor',
        projectId: 'project-1',
        checkout: { installationId: 'inst-1', githubRepoId: 101 },
        prompt: 'Go',
        model: 'composer-2',
      },
    });
  });

  const refusal = expect.objectContaining({
    code: 'AUTOMATIONS_005',
    detail: 'Automation automation-1 names an agent this build does not know',
  });

  it('refuses an agent this build no longer knows, for the dispatcher to record as a skip', () => {
    expect(() => launch(stored({ agent: 'aider' }))).toThrow(refusal);
  });

  it('refuses a place that needs a host and has none, rather than starting it nowhere', () => {
    const entity = stored({});
    // No constructor lets it in, so the host goes after: what the launch's own check is for.
    if (entity.revision.kind !== 'session') throw new Error('the fixture is a session automation');
    entity.revision.hostId = null;
    expect(() => launch(entity)).toThrow(refusal);
  });

  it('hands the command the launch’s input untouched, as the owner', () => {
    const scope = emptyScope(testId('user-1'), testId('org-1'));
    const props = {
      scope,
      userId: testId<UserId>('user-1'),
      idempotencyKey: 'automation-run:run-1',
      origin: 'automation' as const,
    };
    for (const place of ['host', 'cursor'] as const) {
      const held = launch(
        stored(place === 'cursor' ? { place, hostId: null, agent: 'cursor' } : { place }),
      );
      const command = toLaunchCommand(held, props);
      expect(command.input).toBe(held.input);
      expect(command).toMatchObject(props);
      expect(command.scope).toBe(scope);
    }
  });
});

describe('the command a launch dispatches', () => {
  const props = {
    scope: emptyScope(testId('user-1'), testId('org-1')),
    userId: testId<UserId>('user-1'),
    idempotencyKey: 'automation-run:run-1',
    origin: 'automation' as const,
  };

  it('starts a vendor’s launch at the vendor, and every host place through New session', () => {
    const vendor = launchOf(automation({ place: 'cursor', hostId: null, agent: 'cursor' }));
    expect(toLaunchCommand(vendor, props)).toBeInstanceOf(StartCloudSessionCommand);
    for (const place of ['host', 'claude-cloud'] as const) {
      const command = toLaunchCommand(launchOf(automation({ place })), props);
      expect(command).toBeInstanceOf(CreateSessionCommand);
      expect(command).toMatchObject({
        idempotencyKey: 'automation-run:run-1',
        origin: 'automation',
      });
    }
  });
});

describe('a vendor refusing a run', () => {
  it('pauses the automation when the owner has no key, or the vendor refused it', () => {
    expect(runRefusalOf('CLOUD_AGENTS_004')).toEqual({
      reason: 'not_launchable',
      pause: 'cloud_key_missing',
    });
    expect(runRefusalOf('CLOUD_AGENTS_005')?.pause).toBe('cloud_key_missing');
  });

  it('skips a launch the vendor refused, and retries one it did not answer', () => {
    expect(runRefusalOf('CLOUD_AGENTS_010')).toEqual({ reason: 'not_launchable', pause: null });
    expect(runRefusalOf('CLOUD_AGENTS_006')).toBeNull();
  });
});
