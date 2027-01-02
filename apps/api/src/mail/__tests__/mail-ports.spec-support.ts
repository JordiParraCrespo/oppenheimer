import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { GmailConnectionRepositoryPort } from '../database/gmail-connection.repository.port';
import type { MailSendRepositoryPort } from '../database/mail-send.repository.port';
import type { MailWatchStateRepositoryPort } from '../database/mail-watch-state.repository.port';
import type { AttachmentReaderPort } from '../infrastructure/attachment-reader.port';
import type { GmailProviderPort } from '../infrastructure/gmail-provider.port';
import type { TokenSealerPort } from '../infrastructure/token-sealer.port';

/**
 * The mail module's ports as typed fakes: fresh per call, every method listed,
 * and a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export type GmailProviderFake = PortFake<GmailProviderPort>;

export function gmailProviderFake(answers: Partial<GmailProviderPort> = {}): GmailProviderFake {
  const fake = fakeOf<GmailProviderPort>('GmailProviderPort');
  return fake.track({
    isConfigured: vi.fn(answers.isConfigured ?? fake.unexpected('isConfigured')),
    authorizationUrl: vi.fn(answers.authorizationUrl ?? fake.unexpected('authorizationUrl')),
    exchange: vi.fn(answers.exchange ?? fake.unexpected('exchange')),
    search: vi.fn(answers.search ?? fake.unexpected('search')),
    readThread: vi.fn(answers.readThread ?? fake.unexpected('readThread')),
    listLabels: vi.fn(answers.listLabels ?? fake.unexpected('listLabels')),
    listDrafts: vi.fn(answers.listDrafts ?? fake.unexpected('listDrafts')),
    readAttachment: vi.fn(answers.readAttachment ?? fake.unexpected('readAttachment')),
    listSendAs: vi.fn(answers.listSendAs ?? fake.unexpected('listSendAs')),
    readMessage: vi.fn(answers.readMessage ?? fake.unexpected('readMessage')),
    readDraft: vi.fn(answers.readDraft ?? fake.unexpected('readDraft')),
    createDraft: vi.fn(answers.createDraft ?? fake.unexpected('createDraft')),
    updateDraft: vi.fn(answers.updateDraft ?? fake.unexpected('updateDraft')),
    deleteDraft: vi.fn(answers.deleteDraft ?? fake.unexpected('deleteDraft')),
    sendDraft: vi.fn(answers.sendDraft ?? fake.unexpected('sendDraft')),
    sendMessage: vi.fn(answers.sendMessage ?? fake.unexpected('sendMessage')),
    modifyThreads: vi.fn(answers.modifyThreads ?? fake.unexpected('modifyThreads')),
    modifyMessages: vi.fn(answers.modifyMessages ?? fake.unexpected('modifyMessages')),
    trashThreads: vi.fn(answers.trashThreads ?? fake.unexpected('trashThreads')),
    createLabel: vi.fn(answers.createLabel ?? fake.unexpected('createLabel')),
    currentHistoryId: vi.fn(answers.currentHistoryId ?? fake.unexpected('currentHistoryId')),
    newMessages: vi.fn(answers.newMessages ?? fake.unexpected('newMessages')),
    readSummaries: vi.fn(answers.readSummaries ?? fake.unexpected('readSummaries')),
    matchingIds: vi.fn(answers.matchingIds ?? fake.unexpected('matchingIds')),
    revoke: vi.fn(answers.revoke ?? fake.unexpected('revoke')),
  });
}

export type GmailConnectionRepositoryFake = PortFake<GmailConnectionRepositoryPort>;

export function gmailConnectionRepositoryFake(
  answers: Partial<GmailConnectionRepositoryPort> = {},
): GmailConnectionRepositoryFake {
  const fake = fakeOf<GmailConnectionRepositoryPort>('GmailConnectionRepositoryPort');
  return fake.track({
    findAllOwn: vi.fn(answers.findAllOwn ?? fake.unexpected('findAllOwn')),
    findOwnById: vi.fn(answers.findOwnById ?? fake.unexpected('findOwnById')),
    insert: vi.fn(answers.insert ?? fake.unexpected('insert')),
    saveGrant: vi.fn(answers.saveGrant ?? fake.unexpected('saveGrant')),
    saveLabel: vi.fn(answers.saveLabel ?? fake.unexpected('saveLabel')),
    markHistory: vi.fn(answers.markHistory ?? fake.unexpected('markHistory')),
    forgetHistoryExcept: vi.fn(
      answers.forgetHistoryExcept ?? fake.unexpected('forgetHistoryExcept'),
    ),
    findManyForSystem: vi.fn(answers.findManyForSystem ?? fake.unexpected('findManyForSystem')),
    recordWatchRead: vi.fn(answers.recordWatchRead ?? fake.unexpected('recordWatchRead')),
    recordWatchFailure: vi.fn(answers.recordWatchFailure ?? fake.unexpected('recordWatchFailure')),
    markRevoked: vi.fn(answers.markRevoked ?? fake.unexpected('markRevoked')),
    delete: vi.fn(answers.delete ?? fake.unexpected('delete')),
  });
}

export type MailSendRepositoryFake = PortFake<MailSendRepositoryPort>;

export function mailSendRepositoryFake(
  answers: Partial<MailSendRepositoryPort> = {},
): MailSendRepositoryFake {
  const fake = fakeOf<MailSendRepositoryPort>('MailSendRepositoryPort');
  return fake.track({
    findByApproval: vi.fn(answers.findByApproval ?? fake.unexpected('findByApproval')),
    claim: vi.fn(answers.claim ?? fake.unexpected('claim')),
    claimUnderCap: vi.fn(answers.claimUnderCap ?? fake.unexpected('claimUnderCap')),
    saveOutcome: vi.fn(answers.saveOutcome ?? fake.unexpected('saveOutcome')),
    findDue: vi.fn(answers.findDue ?? fake.unexpected('findDue')),
    claimDueUnderCap: vi.fn(answers.claimDueUnderCap ?? fake.unexpected('claimDueUnderCap')),
    cancelOwn: vi.fn(answers.cancelOwn ?? fake.unexpected('cancelOwn')),
    findScheduledOwn: vi.fn(answers.findScheduledOwn ?? fake.unexpected('findScheduledOwn')),
    findRecentOwn: vi.fn(answers.findRecentOwn ?? fake.unexpected('findRecentOwn')),
  });
}

export type TokenSealerFake = PortFake<TokenSealerPort>;

export function tokenSealerFake(answers: Partial<TokenSealerPort> = {}): TokenSealerFake {
  const fake = fakeOf<TokenSealerPort>('TokenSealerPort');
  return fake.track({
    isConfigured: vi.fn(answers.isConfigured ?? fake.unexpected('isConfigured')),
    seal: vi.fn(answers.seal ?? fake.unexpected('seal')),
    open: vi.fn(answers.open ?? fake.unexpected('open')),
  });
}

export type MailWatchStateRepositoryFake = PortFake<MailWatchStateRepositoryPort>;

export function mailWatchStateRepositoryFake(
  answers: Partial<MailWatchStateRepositoryPort> = {},
): MailWatchStateRepositoryFake {
  const fake = fakeOf<MailWatchStateRepositoryPort>('MailWatchStateRepositoryPort');
  return fake.track({
    findMany: vi.fn(answers.findMany ?? fake.unexpected('findMany')),
    write: vi.fn(answers.write ?? fake.unexpected('write')),
  });
}

export type AttachmentReaderFake = PortFake<AttachmentReaderPort>;

export function attachmentReaderFake(
  answers: Partial<AttachmentReaderPort> = {},
): AttachmentReaderFake {
  const fake = fakeOf<AttachmentReaderPort>('AttachmentReaderPort');
  return fake.track({
    read: vi.fn(answers.read ?? fake.unexpected('read')),
  });
}
