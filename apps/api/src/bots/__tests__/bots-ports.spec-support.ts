import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { BotLookupPort } from '../application/bot-lookup.port';
import type { BotHomeFilesPort } from '../application/home/bot-home-files.port';
import type { TurnCredentialsPort } from '../application/model-access/turn-credentials.port';
import type { UtilityLlmPort } from '../application/model-access/utility-llm.port';
import type { BotRepositoryPort } from '../database/bot.repository.port';
import type { BotChatStateRepositoryPort } from '../database/bot-chat-state.repository.port';
import type { BotCopyRepositoryPort } from '../database/bot-copy.repository.port';
import type { BotDocumentRepositoryPort } from '../database/bot-document.repository.port';
import type { BotGroupRepositoryPort } from '../database/bot-group.repository.port';
import type { BotMemoryClearRepositoryPort } from '../database/bot-memory-clear.repository.port';
import type { BotMemoryFactRepositoryPort } from '../database/bot-memory-fact.repository.port';
import type { BotMemoryRewriteRepositoryPort } from '../database/bot-memory-rewrite.repository.port';
import type { BotSkillRepositoryPort } from '../database/bot-skill.repository.port';
import type { ModelProviderCredentialRepositoryPort } from '../database/model-provider-credential.repository.port';
import type { PersonMemoryRepositoryPort } from '../database/person-memory.repository.port';
import type { UtilityModelSettingsRepositoryPort } from '../database/utility-model-settings.repository.port';
import type { BotHomeBundlesPort } from '../infrastructure/bot-home-bundles.port';
import { type ChatgptAuthPort } from '../infrastructure/chatgpt-auth.port';
import { type ProviderKeySealerPort } from '../infrastructure/provider-key-sealer.port';

/**
 * The bots module's ports as typed fakes: fresh per call, every method listed,
 * and a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export type BotRepositoryFake = PortFake<BotRepositoryPort>;

export function botRepositoryFake(answers: Partial<BotRepositoryPort> = {}): BotRepositoryFake {
  const fake = fakeOf<BotRepositoryPort>('BotRepositoryPort');
  return fake.track({
    findAll: vi.fn(answers.findAll ?? fake.unexpected('findAll')),
    findPage: vi.fn(answers.findPage ?? fake.unexpected('findPage')),
    findSoleByNames: vi.fn(answers.findSoleByNames ?? fake.unexpected('findSoleByNames')),
    findOneById: vi.fn(answers.findOneById ?? fake.unexpected('findOneById')),
    findForTurn: vi.fn(answers.findForTurn ?? fake.unexpected('findForTurn')),
    findForHomeHost: vi.fn(answers.findForHomeHost ?? fake.unexpected('findForHomeHost')),
    findOneByIdempotencyKey: vi.fn(
      answers.findOneByIdempotencyKey ?? fake.unexpected('findOneByIdempotencyKey'),
    ),
    namesById: vi.fn(answers.namesById ?? fake.unexpected('namesById')),
    namesIn: vi.fn(answers.namesIn ?? fake.unexpected('namesIn')),
    insert: vi.fn(answers.insert ?? fake.unexpected('insert')),
    save: vi.fn(answers.save ?? fake.unexpected('save')),
    acknowledge: vi.fn(answers.acknowledge ?? fake.unexpected('acknowledge')),
    delete: vi.fn(answers.delete ?? fake.unexpected('delete')),
  });
}

export type TurnCredentialsFake = PortFake<TurnCredentialsPort>;

export function turnCredentialsFake(
  answers: Partial<TurnCredentialsPort> = {},
): TurnCredentialsFake {
  const fake = fakeOf<TurnCredentialsPort>('TurnCredentialsPort');
  return fake.track({
    forTurn: vi.fn(answers.forTurn ?? fake.unexpected('forTurn')),
    has: vi.fn(answers.has ?? fake.unexpected('has')),
    spent: vi.fn(answers.spent ?? fake.unexpected('spent')),
    keyLeftAfter: vi.fn(answers.keyLeftAfter ?? fake.unexpected('keyLeftAfter')),
    worked: vi.fn(answers.worked ?? fake.unexpected('worked')),
  });
}

export type BotSkillRepositoryFake = PortFake<BotSkillRepositoryPort>;

export function botSkillRepositoryFake(
  answers: Partial<BotSkillRepositoryPort> = {},
): BotSkillRepositoryFake {
  const fake = fakeOf<BotSkillRepositoryPort>('BotSkillRepositoryPort');
  return fake.track({
    findAll: vi.fn(answers.findAll ?? fake.unexpected('findAll')),
    findAllForTurn: vi.fn(answers.findAllForTurn ?? fake.unexpected('findAllForTurn')),
    findOneById: vi.fn(answers.findOneById ?? fake.unexpected('findOneById')),
    findOneByName: vi.fn(answers.findOneByName ?? fake.unexpected('findOneByName')),
    insert: vi.fn(answers.insert ?? fake.unexpected('insert')),
    save: vi.fn(answers.save ?? fake.unexpected('save')),
    markUsed: vi.fn(answers.markUsed ?? fake.unexpected('markUsed')),
    delete: vi.fn(answers.delete ?? fake.unexpected('delete')),
  });
}

export type BotDocumentRepositoryFake = PortFake<BotDocumentRepositoryPort>;

export function botDocumentRepositoryFake(
  answers: Partial<BotDocumentRepositoryPort> = {},
): BotDocumentRepositoryFake {
  const fake = fakeOf<BotDocumentRepositoryPort>('BotDocumentRepositoryPort');
  return fake.track({
    findAll: vi.fn(answers.findAll ?? fake.unexpected('findAll')),
    findAllForTurn: vi.fn(answers.findAllForTurn ?? fake.unexpected('findAllForTurn')),
    findOne: vi.fn(answers.findOne ?? fake.unexpected('findOne')),
    save: vi.fn(answers.save ?? fake.unexpected('save')),
    findRevisions: vi.fn(answers.findRevisions ?? fake.unexpected('findRevisions')),
    findRevision: vi.fn(answers.findRevision ?? fake.unexpected('findRevision')),
  });
}

export type BotMemoryFactRepositoryFake = PortFake<BotMemoryFactRepositoryPort>;

export function botMemoryFactRepositoryFake(
  answers: Partial<BotMemoryFactRepositoryPort> = {},
): BotMemoryFactRepositoryFake {
  const fake = fakeOf<BotMemoryFactRepositoryPort>('BotMemoryFactRepositoryPort');
  return fake.track({
    findAll: vi.fn(answers.findAll ?? fake.unexpected('findAll')),
    findAboutPerson: vi.fn(answers.findAboutPerson ?? fake.unexpected('findAboutPerson')),
    countAboutPerson: vi.fn(answers.countAboutPerson ?? fake.unexpected('countAboutPerson')),
    findAllForTurn: vi.fn(answers.findAllForTurn ?? fake.unexpected('findAllForTurn')),
    findOneById: vi.fn(answers.findOneById ?? fake.unexpected('findOneById')),
    insert: vi.fn(answers.insert ?? fake.unexpected('insert')),
    save: vi.fn(answers.save ?? fake.unexpected('save')),
    saveTogether: vi.fn(answers.saveTogether ?? fake.unexpected('saveTogether')),
    delete: vi.fn(answers.delete ?? fake.unexpected('delete')),
    clear: vi.fn(answers.clear ?? fake.unexpected('clear')),
    findPageForBot: vi.fn(answers.findPageForBot ?? fake.unexpected('findPageForBot')),
  });
}

export type PersonMemoryRepositoryFake = PortFake<PersonMemoryRepositoryPort>;

export function personMemoryRepositoryFake(
  answers: Partial<PersonMemoryRepositoryPort> = {},
): PersonMemoryRepositoryFake {
  const fake = fakeOf<PersonMemoryRepositoryPort>('PersonMemoryRepositoryPort');
  return fake.track({
    find: vi.fn(answers.find ?? fake.unexpected('find')),
    put: vi.fn(answers.put ?? fake.unexpected('put')),
  });
}

export type BotLookupFake = PortFake<BotLookupPort>;

export function botLookupFake(answers: Partial<BotLookupPort> = {}): BotLookupFake {
  const fake = fakeOf<BotLookupPort>('BotLookupPort');
  return fake.track({
    bot: vi.fn(answers.bot ?? fake.unexpected('bot')),
  });
}

export type ModelProviderCredentialRepositoryFake = PortFake<ModelProviderCredentialRepositoryPort>;

export function modelProviderCredentialRepositoryFake(
  answers: Partial<ModelProviderCredentialRepositoryPort> = {},
): ModelProviderCredentialRepositoryFake {
  const fake = fakeOf<ModelProviderCredentialRepositoryPort>(
    'ModelProviderCredentialRepositoryPort',
  );
  return fake.track({
    findAll: vi.fn(answers.findAll ?? fake.unexpected('findAll')),
    hasKey: vi.fn(answers.hasKey ?? fake.unexpected('hasKey')),
    findForRun: vi.fn(answers.findForRun ?? fake.unexpected('findForRun')),
    findAllForRun: vi.fn(answers.findAllForRun ?? fake.unexpected('findAllForRun')),
    put: vi.fn(answers.put ?? fake.unexpected('put')),
    add: vi.fn(answers.add ?? fake.unexpected('add')),
    replaceKey: vi.fn(answers.replaceKey ?? fake.unexpected('replaceKey')),
    deleteKey: vi.fn(answers.deleteKey ?? fake.unexpected('deleteKey')),
    markSpent: vi.fn(answers.markSpent ?? fake.unexpected('markSpent')),
    clearSpent: vi.fn(answers.clearSpent ?? fake.unexpected('clearSpent')),
    defaultProvider: vi.fn(answers.defaultProvider ?? fake.unexpected('defaultProvider')),
    setDefault: vi.fn(answers.setDefault ?? fake.unexpected('setDefault')),
    delete: vi.fn(answers.delete ?? fake.unexpected('delete')),
    replaceSecretIfUnchanged: vi.fn(
      answers.replaceSecretIfUnchanged ?? fake.unexpected('replaceSecretIfUnchanged'),
    ),
    deleteIfUnchanged: vi.fn(answers.deleteIfUnchanged ?? fake.unexpected('deleteIfUnchanged')),
  });
}

export type BotGroupRepositoryFake = PortFake<BotGroupRepositoryPort>;

export function botGroupRepositoryFake(
  answers: Partial<BotGroupRepositoryPort> = {},
): BotGroupRepositoryFake {
  const fake = fakeOf<BotGroupRepositoryPort>('BotGroupRepositoryPort');
  return fake.track({
    findAll: vi.fn(answers.findAll ?? fake.unexpected('findAll')),
    findPage: vi.fn(answers.findPage ?? fake.unexpected('findPage')),
    findOneById: vi.fn(answers.findOneById ?? fake.unexpected('findOneById')),
    insert: vi.fn(answers.insert ?? fake.unexpected('insert')),
    save: vi.fn(answers.save ?? fake.unexpected('save')),
    delete: vi.fn(answers.delete ?? fake.unexpected('delete')),
  });
}

export type UtilityLlmFake = PortFake<UtilityLlmPort>;

export function utilityLlmFake(answers: Partial<UtilityLlmPort> = {}): UtilityLlmFake {
  const fake = fakeOf<UtilityLlmPort>('UtilityLlmPort');
  return fake.track({
    for: vi.fn(answers.for ?? fake.unexpected('for')),
  });
}

export type ChatgptAuthFake = PortFake<ChatgptAuthPort>;

export function chatgptAuthFake(answers: Partial<ChatgptAuthPort> = {}): ChatgptAuthFake {
  const fake = fakeOf<ChatgptAuthPort>('ChatgptAuthPort');
  return fake.track({
    requestDeviceCode: vi.fn(answers.requestDeviceCode ?? fake.unexpected('requestDeviceCode')),
    pollDeviceCode: vi.fn(answers.pollDeviceCode ?? fake.unexpected('pollDeviceCode')),
    refresh: vi.fn(answers.refresh ?? fake.unexpected('refresh')),
  });
}

export type ProviderKeySealerFake = PortFake<ProviderKeySealerPort>;

export function providerKeySealerFake(
  answers: Partial<ProviderKeySealerPort> = {},
): ProviderKeySealerFake {
  const fake = fakeOf<ProviderKeySealerPort>('ProviderKeySealerPort');
  return fake.track({
    isConfigured: vi.fn(answers.isConfigured ?? fake.unexpected('isConfigured')),
    seal: vi.fn(answers.seal ?? fake.unexpected('seal')),
    open: vi.fn(answers.open ?? fake.unexpected('open')),
  });
}

export type BotChatStateRepositoryFake = PortFake<BotChatStateRepositoryPort>;

export function botChatStateRepositoryFake(
  answers: Partial<BotChatStateRepositoryPort> = {},
): BotChatStateRepositoryFake {
  const fake = fakeOf<BotChatStateRepositoryPort>('BotChatStateRepositoryPort');
  return fake.track({
    recordWordsWithin: vi.fn(answers.recordWordsWithin ?? fake.unexpected('recordWordsWithin')),
    replaceWordsWithin: vi.fn(answers.replaceWordsWithin ?? fake.unexpected('replaceWordsWithin')),
    clearWordsWithin: vi.fn(answers.clearWordsWithin ?? fake.unexpected('clearWordsWithin')),
    isCurationDue: vi.fn(answers.isCurationDue ?? fake.unexpected('isCurationDue')),
    claimCurationWithin: vi.fn(
      answers.claimCurationWithin ?? fake.unexpected('claimCurationWithin'),
    ),
  });
}

export type BotMemoryRewriteRepositoryFake = PortFake<BotMemoryRewriteRepositoryPort>;

export function botMemoryRewriteRepositoryFake(
  answers: Partial<BotMemoryRewriteRepositoryPort> = {},
): BotMemoryRewriteRepositoryFake {
  const fake = fakeOf<BotMemoryRewriteRepositoryPort>('BotMemoryRewriteRepositoryPort');
  return fake.track({
    swapWithin: vi.fn(answers.swapWithin ?? fake.unexpected('swapWithin')),
    takeBackWithin: vi.fn(answers.takeBackWithin ?? fake.unexpected('takeBackWithin')),
    restoreWithin: vi.fn(answers.restoreWithin ?? fake.unexpected('restoreWithin')),
    trimWithin: vi.fn(answers.trimWithin ?? fake.unexpected('trimWithin')),
  });
}

export type BotMemoryClearRepositoryFake = PortFake<BotMemoryClearRepositoryPort>;

export function botMemoryClearRepositoryFake(
  answers: Partial<BotMemoryClearRepositoryPort> = {},
): BotMemoryClearRepositoryFake {
  const fake = fakeOf<BotMemoryClearRepositoryPort>('BotMemoryClearRepositoryPort');
  return fake.track({
    clearWithin: vi.fn(answers.clearWithin ?? fake.unexpected('clearWithin')),
  });
}

export type BotHomeFilesFake = PortFake<BotHomeFilesPort>;

export function botHomeFilesFake(answers: Partial<BotHomeFilesPort> = {}): BotHomeFilesFake {
  const fake = fakeOf<BotHomeFilesPort>('BotHomeFilesPort');
  return fake.track({
    write: vi.fn(answers.write ?? fake.unexpected('write')),
    look: vi.fn(answers.look ?? fake.unexpected('look')),
    read: vi.fn(answers.read ?? fake.unexpected('read')),
  });
}

export type BotCopyRepositoryFake = PortFake<BotCopyRepositoryPort>;

export function botCopyRepositoryFake(
  answers: Partial<BotCopyRepositoryPort> = {},
): BotCopyRepositoryFake {
  const fake = fakeOf<BotCopyRepositoryPort>('BotCopyRepositoryPort');
  return fake.track({
    copyWithin: vi.fn(answers.copyWithin ?? fake.unexpected('copyWithin')),
  });
}

export type UtilityModelSettingsRepositoryFake = PortFake<UtilityModelSettingsRepositoryPort>;

export function utilityModelSettingsRepositoryFake(
  answers: Partial<UtilityModelSettingsRepositoryPort> = {},
): UtilityModelSettingsRepositoryFake {
  const fake = fakeOf<UtilityModelSettingsRepositoryPort>('UtilityModelSettingsRepositoryPort');
  return fake.track({
    find: vi.fn(answers.find ?? fake.unexpected('find')),
    put: vi.fn(answers.put ?? fake.unexpected('put')),
  });
}

export type BotHomeBundlesFake = PortFake<BotHomeBundlesPort>;

export function botHomeBundlesFake(answers: Partial<BotHomeBundlesPort> = {}): BotHomeBundlesFake {
  const fake = fakeOf<BotHomeBundlesPort>('BotHomeBundlesPort');
  return fake.track({
    keep: vi.fn(answers.keep ?? fake.unexpected('keep')),
    digest: vi.fn(answers.digest ?? fake.unexpected('digest')),
    find: vi.fn(answers.find ?? fake.unexpected('find')),
  });
}
