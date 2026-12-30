import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../../../__tests__/port-fake.spec-support';
import type { BotNoticeRepositoryPort } from '../database/bot-notice.repository.port';
import type { BotSubscriptionRepositoryPort } from '../database/bot-subscription.repository.port';
import type { BotStallChecksPort } from '../infrastructure/bot-stall-checks.port';

/** The work module's ports as typed fakes (`port-fake.spec-support.ts`). */

export type BotSubscriptionRepositoryFake = PortFake<BotSubscriptionRepositoryPort>;

export function botSubscriptionRepositoryFake(
  answers: Partial<BotSubscriptionRepositoryPort> = {},
): BotSubscriptionRepositoryFake {
  const fake = fakeOf<BotSubscriptionRepositoryPort>('BotSubscriptionRepositoryPort');
  return fake.track({
    subscribe: vi.fn(answers.subscribe ?? fake.unexpected('subscribe')),
    findForWake: vi.fn(answers.findForWake ?? fake.unexpected('findForWake')),
    findIdsForSession: vi.fn(answers.findIdsForSession ?? fake.unexpected('findIdsForSession')),
    findIdsForPullRequest: vi.fn(
      answers.findIdsForPullRequest ?? fake.unexpected('findIdsForPullRequest'),
    ),
    findIdsForPlan: vi.fn(answers.findIdsForPlan ?? fake.unexpected('findIdsForPlan')),
    findForBot: vi.fn(answers.findForBot ?? fake.unexpected('findForBot')),
    recordWake: vi.fn(answers.recordWake ?? fake.unexpected('recordWake')),
    claimWake: vi.fn(answers.claimWake ?? fake.unexpected('claimWake')),
    countWake: vi.fn(answers.countWake ?? fake.unexpected('countWake')),
    releaseWake: vi.fn(answers.releaseWake ?? fake.unexpected('releaseWake')),
    end: vi.fn(answers.end ?? fake.unexpected('end')),
    unsubscribe: vi.fn(answers.unsubscribe ?? fake.unexpected('unsubscribe')),
    unsubscribePullRequest: vi.fn(
      answers.unsubscribePullRequest ?? fake.unexpected('unsubscribePullRequest'),
    ),
    unsubscribePlan: vi.fn(answers.unsubscribePlan ?? fake.unexpected('unsubscribePlan')),
    endForMilestone: vi.fn(answers.endForMilestone ?? fake.unexpected('endForMilestone')),
    findForTerminalWatch: vi.fn(
      answers.findForTerminalWatch ?? fake.unexpected('findForTerminalWatch'),
    ),
    attachTerminalWatch: vi.fn(
      answers.attachTerminalWatch ?? fake.unexpected('attachTerminalWatch'),
    ),
  });
}

export type BotStallChecksFake = PortFake<BotStallChecksPort>;

export function botStallChecksFake(answers: Partial<BotStallChecksPort> = {}): BotStallChecksFake {
  const fake = fakeOf<BotStallChecksPort>('BotStallChecksPort');
  return fake.track({
    schedule: vi.fn(answers.schedule ?? fake.unexpected('schedule')),
  });
}

export type BotNoticeRepositoryFake = PortFake<BotNoticeRepositoryPort>;

export function botNoticeRepositoryFake(
  answers: Partial<BotNoticeRepositoryPort> = {},
): BotNoticeRepositoryFake {
  const fake = fakeOf<BotNoticeRepositoryPort>('BotNoticeRepositoryPort');
  return fake.track({
    put: vi.fn(answers.put ?? fake.unexpected('put')),
    findInWorkspace: vi.fn(answers.findInWorkspace ?? fake.unexpected('findInWorkspace')),
    findWorkspacePage: vi.fn(answers.findWorkspacePage ?? fake.unexpected('findWorkspacePage')),
  });
}
