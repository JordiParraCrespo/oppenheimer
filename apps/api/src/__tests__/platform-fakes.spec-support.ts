import type { BotEngine } from '@oppenheimer/backend-agents';
import type { ScopeResolverPort } from '@oppenheimer/backend-authz';
import { OutboxService } from '@oppenheimer/backend-ddd';
import type { EmailService } from '@oppenheimer/backend-email';
import type { StorageService } from '@oppenheimer/backend-storage';
import { vi } from 'vitest';
import { dataSourceFake } from './nest-fakes.spec-support';
import { fakeOf, type PortFake } from './port-fake.spec-support';

/**
 * The backend packages' ports as typed fakes: fresh per call, every method
 * listed, and a method no answer was given for throws.
 */

export function outboxServiceFake(answers: Partial<OutboxService> = {}) {
  const fake = fakeOf<OutboxService>('OutboxService');
  return fake.track(
    Object.assign(new OutboxService(dataSourceFake()), {
      transaction: answers.transaction ?? fake.unexpected('transaction'),
      writeWithEvents: answers.writeWithEvents ?? fake.unexpected('writeWithEvents'),
      stageEvents: vi.fn(answers.stageEvents ?? fake.unexpected('stageEvents')),
      stageJob: vi.fn(answers.stageJob ?? fake.unexpected('stageJob')),
      stageJobs: vi.fn(answers.stageJobs ?? fake.unexpected('stageJobs')),
      claim: vi.fn(answers.claim ?? fake.unexpected('claim')),
      extendLease: vi.fn(answers.extendLease ?? fake.unexpected('extendLease')),
      markProcessed: vi.fn(answers.markProcessed ?? fake.unexpected('markProcessed')),
      deleteProcessedBefore: vi.fn(
        answers.deleteProcessedBefore ?? fake.unexpected('deleteProcessedBefore'),
      ),
      backlog: vi.fn(answers.backlog ?? fake.unexpected('backlog')),
      markFailed: vi.fn(answers.markFailed ?? fake.unexpected('markFailed')),
      registerDrainer: vi.fn(answers.registerDrainer ?? fake.unexpected('registerDrainer')),
      wake: vi.fn(answers.wake ?? fake.unexpected('wake')),
    }),
  );
}

export type ScopeResolverFake = PortFake<ScopeResolverPort>;

export function scopeResolverFake(answers: Partial<ScopeResolverPort> = {}): ScopeResolverFake {
  const fake = fakeOf<ScopeResolverPort>('ScopeResolverPort');
  return fake.track({
    resolve: vi.fn(answers.resolve ?? fake.unexpected('resolve')),
  });
}

export type StorageServiceFake = PortFake<StorageService>;

export function storageServiceFake(answers: Partial<StorageService> = {}): StorageServiceFake {
  const fake = fakeOf<StorageService>('StorageService');
  return fake.track({
    upload: vi.fn(answers.upload ?? fake.unexpected('upload')),
    delete: vi.fn(answers.delete ?? fake.unexpected('delete')),
    download: vi.fn(answers.download ?? fake.unexpected('download')),
    getUrl: vi.fn(answers.getUrl ?? fake.unexpected('getUrl')),
  });
}

export type EmailServiceFake = PortFake<EmailService>;

export function emailServiceFake(answers: Partial<EmailService> = {}): EmailServiceFake {
  const fake = fakeOf<EmailService>('EmailService');
  return fake.track({
    sendPasswordReset: vi.fn(answers.sendPasswordReset ?? fake.unexpected('sendPasswordReset')),
    sendEmailVerification: vi.fn(
      answers.sendEmailVerification ?? fake.unexpected('sendEmailVerification'),
    ),
    sendWelcome: vi.fn(answers.sendWelcome ?? fake.unexpected('sendWelcome')),
    sendInvitation: vi.fn(answers.sendInvitation ?? fake.unexpected('sendInvitation')),
    sendAction: vi.fn(answers.sendAction ?? fake.unexpected('sendAction')),
  });
}

export type BotEngineFake = PortFake<BotEngine>;

export function botEngineFake(answers: Partial<BotEngine> = {}): BotEngineFake {
  const fake = fakeOf<BotEngine>('BotEngine');
  return fake.track({
    run: vi.fn(answers.run ?? fake.unexpected('run')),
    complete: vi.fn(answers.complete ?? fake.unexpected('complete')),
    completeWithUsage: vi.fn(answers.completeWithUsage ?? fake.unexpected('completeWithUsage')),
  });
}
