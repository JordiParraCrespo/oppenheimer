import { systemClock } from '@oppenheimer/backend-core';
import { vi } from 'vitest';
import { commandBusFake, queryBusFake } from '../../../../__tests__/nest-fakes.spec-support';
import { fakeOf } from '../../../../__tests__/port-fake.spec-support';
import { repositoryAccessFake } from '../../../../github/__tests__/github-ports.spec-support';
import { workspaceLookupFake } from '../../../../organizations/__tests__/organizations-ports.spec-support';
import { botOwnerScopeResolverFake } from '../../../__tests__/bots-chat-collaborators.spec-support';
import { BotGithubAskResolver } from '../application/github/bot-github-ask.resolver';
import { BotRepositoryLookupResolver } from '../application/github/bot-repository-lookup.resolver';
import { BotUrgentNoticeResolver } from '../application/notices/bot-urgent-notice.resolver';
import { BotPlanWatchResolver } from '../application/projects/bot-plan-watch.resolver';
import { BotSessionWatchResolver } from '../application/sessions/bot-session-watch.resolver';
import { botStallChecksFake, botSubscriptionRepositoryFake } from './work-ports.spec-support';

/** The work module's own collaborators as typed fakes, as the parent's are made. */

export function botSessionWatchResolverFake(answers: Partial<BotSessionWatchResolver> = {}) {
  const fake = fakeOf<BotSessionWatchResolver>('BotSessionWatchResolver');
  return fake.track(
    Object.assign(
      new BotSessionWatchResolver(
        botSubscriptionRepositoryFake(),
        botStallChecksFake(),
        queryBusFake(),
        commandBusFake(),
        systemClock,
      ),
      {
        follow: vi.fn(answers.follow ?? fake.unexpected('follow')),
        stageLooks: vi.fn(answers.stageLooks ?? fake.unexpected('stageLooks')),
        watch: vi.fn(answers.watch ?? fake.unexpected('watch')),
        watchTerminal: vi.fn(answers.watchTerminal ?? fake.unexpected('watchTerminal')),
        release: vi.fn(answers.release ?? fake.unexpected('release')),
      },
    ),
  );
}

export function botUrgentNoticeResolverFake(answers: Partial<BotUrgentNoticeResolver> = {}) {
  const fake = fakeOf<BotUrgentNoticeResolver>('BotUrgentNoticeResolver');
  return fake.track(
    Object.assign(new BotUrgentNoticeResolver(queryBusFake(), commandBusFake()), {
      send: vi.fn(answers.send ?? fake.unexpected('send')),
    }),
  );
}

export function botPlanWatchResolverFake(answers: Partial<BotPlanWatchResolver> = {}) {
  const fake = fakeOf<BotPlanWatchResolver>('BotPlanWatchResolver');
  return fake.track(
    Object.assign(new BotPlanWatchResolver(botSubscriptionRepositoryFake(), queryBusFake()), {
      watch: vi.fn(answers.watch ?? fake.unexpected('watch')),
      unwatch: vi.fn(answers.unwatch ?? fake.unexpected('unwatch')),
      nameOf: vi.fn(answers.nameOf ?? fake.unexpected('nameOf')),
    }),
  );
}

export function botRepositoryLookupResolverFake(
  answers: Partial<BotRepositoryLookupResolver> = {},
) {
  const fake = fakeOf<BotRepositoryLookupResolver>('BotRepositoryLookupResolver');
  return fake.track(
    Object.assign(new BotRepositoryLookupResolver(queryBusFake(), repositoryAccessFake()), {
      find: vi.fn(answers.find ?? fake.unexpected('find')),
    }),
  );
}

export function botGithubAskResolverFake(answers: Partial<BotGithubAskResolver> = {}) {
  const fake = fakeOf<BotGithubAskResolver>('BotGithubAskResolver');
  return fake.track(
    Object.assign(
      new BotGithubAskResolver(
        workspaceLookupFake(),
        botOwnerScopeResolverFake(),
        queryBusFake(),
        botRepositoryLookupResolverFake(),
      ),
      {
        owner: vi.fn(answers.owner ?? fake.unexpected('owner')),
        botsAsked: vi.fn(answers.botsAsked ?? fake.unexpected('botsAsked')),
        installationCovering: vi.fn(
          answers.installationCovering ?? fake.unexpected('installationCovering'),
        ),
      },
    ),
  );
}
