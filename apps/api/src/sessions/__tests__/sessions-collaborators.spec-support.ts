import { ConfigService } from '@nestjs/config';
import { systemClock } from '@oppenheimer/backend-core';
import { vi } from 'vitest';
import { queryBusFake } from '../../__tests__/nest-fakes.spec-support';
import { fakeOf } from '../../__tests__/port-fake.spec-support';
import { utilityLlmFake } from '../../bots/__tests__/bots-ports.spec-support';
import { repositoryAccessFake } from '../../github/__tests__/github-ports.spec-support';
import { hostKeyFake } from '../../hosts/__tests__/hosts-ports.spec-support';
import { workspaceLookupFake } from '../../organizations/__tests__/organizations-ports.spec-support';
import { projectLookupFake } from '../../projects/__tests__/projects-ports.spec-support';
import { userRepositoryFake } from '../../users/__tests__/users-ports.spec-support';
import { CloudTaskFactory } from '../application/cloud/cloud-task.factory';
import { RepositoryTokenFactory } from '../application/launch/repository-token.factory';
import { SessionLaunchSpecFactory } from '../application/launch/session-launch.factory';
import { SessionLaunchCredentials } from '../application/launch/session-launch-credentials.resolver';
import { SessionPlanFactory } from '../application/launch/session-plan.factory';
import { SessionConversationResolver } from '../application/naming/session-conversation.resolver';
import { SessionNamingResolver } from '../application/naming/session-naming.resolver';
import { SessionOwnerGithubResolver } from '../application/session-owner-github.resolver';
import { workSessionRepositoryFake } from './session-repository.spec-support';
import {
  cloudFilesFake,
  sessionCloudChatRepositoryFake,
  sessionTranscriptFake,
} from './sessions-ports.spec-support';

/**
 * The sessions module's own collaborators as typed fakes. Each is the real class
 * over throwing dependencies, with every public method replaced by the spec's
 * answer; a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export function repositoryTokenFactoryFake(answers: Partial<RepositoryTokenFactory> = {}) {
  const fake = fakeOf<RepositoryTokenFactory>('RepositoryTokenFactory');
  return fake.track(
    Object.assign(new RepositoryTokenFactory(repositoryAccessFake(), hostKeyFake()), {
      sealed: vi.fn(answers.sealed ?? fake.unexpected('sealed')),
    }),
  );
}

export function sessionLaunchCredentialsFake(answers: Partial<SessionLaunchCredentials> = {}) {
  const fake = fakeOf<SessionLaunchCredentials>('SessionLaunchCredentials');
  return fake.track(
    Object.assign(new SessionLaunchCredentials(repositoryTokenFactoryFake()), {
      for: vi.fn(answers.for ?? fake.unexpected('for')),
    }),
  );
}

export function sessionOwnerGithubResolverFake(answers: Partial<SessionOwnerGithubResolver> = {}) {
  const fake = fakeOf<SessionOwnerGithubResolver>('SessionOwnerGithubResolver');
  return fake.track(
    Object.assign(new SessionOwnerGithubResolver(queryBusFake()), {
      idsOf: vi.fn(answers.idsOf ?? fake.unexpected('idsOf')),
    }),
  );
}

export function sessionPlanFactoryFake(answers: Partial<SessionPlanFactory> = {}) {
  const fake = fakeOf<SessionPlanFactory>('SessionPlanFactory');
  return fake.track(
    Object.assign(new SessionPlanFactory(repositoryAccessFake(), projectLookupFake()), {
      resolveProject: vi.fn(answers.resolveProject ?? fake.unexpected('resolveProject')),
      attachCheckout: vi.fn(answers.attachCheckout ?? fake.unexpected('attachCheckout')),
      cloudSourceOf: vi.fn(answers.cloudSourceOf ?? fake.unexpected('cloudSourceOf')),
      cwdCheckoutIdFor: vi.fn(answers.cwdCheckoutIdFor ?? fake.unexpected('cwdCheckoutIdFor')),
    }),
  );
}

export function sessionLaunchSpecFactoryFake(answers: Partial<SessionLaunchSpecFactory> = {}) {
  const fake = fakeOf<SessionLaunchSpecFactory>('SessionLaunchSpecFactory');
  return fake.track(
    Object.assign(
      new SessionLaunchSpecFactory(
        workspaceLookupFake(),
        sessionLaunchCredentialsFake(),
        new CloudTaskFactory(cloudFilesFake()),
        userRepositoryFake(),
      ),
      {
        build: vi.fn(answers.build ?? fake.unexpected('build')),
      },
    ),
  );
}

export function sessionConversationResolverFake(
  answers: Partial<SessionConversationResolver> = {},
) {
  const fake = fakeOf<SessionConversationResolver>('SessionConversationResolver');
  return fake.track(
    Object.assign(
      new SessionConversationResolver(sessionTranscriptFake(), sessionCloudChatRepositoryFake()),
      {
        readable: vi.fn(answers.readable ?? fake.unexpected('readable')),
        read: vi.fn(answers.read ?? fake.unexpected('read')),
      },
    ),
  );
}

export function sessionNamingResolverFake(answers: Partial<SessionNamingResolver> = {}) {
  const fake = fakeOf<SessionNamingResolver>('SessionNamingResolver');
  return fake.track(
    Object.assign(
      new SessionNamingResolver(
        workSessionRepositoryFake(),
        sessionConversationResolverFake(),
        utilityLlmFake(),
        new ConfigService({}),
        systemClock,
      ),
      {
        nameFromBatch: vi.fn(answers.nameFromBatch ?? fake.unexpected('nameFromBatch')),
        propose: vi.fn(answers.propose ?? fake.unexpected('propose')),
        record: vi.fn(answers.record ?? fake.unexpected('record')),
        nameFromPrompt: vi.fn(answers.nameFromPrompt ?? fake.unexpected('nameFromPrompt')),
        renameFromConversation: vi.fn(
          answers.renameFromConversation ?? fake.unexpected('renameFromConversation'),
        ),
      },
    ),
  );
}
