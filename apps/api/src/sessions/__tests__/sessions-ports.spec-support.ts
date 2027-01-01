import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { SessionIdleChecksPort } from '../application/activity/session-idle-checks.port';
import type { SessionInteractionPort } from '../application/activity/session-interaction.port';
import type { SessionWakesPort } from '../application/activity/session-wakes.port';
import type { SessionChangesPort } from '../application/checkouts/session-changes.port';
import type { CloudFilesPort } from '../application/cloud/cloud-files.port';
import type { CloudSessionReplyPort } from '../application/cloud/cloud-session-reply.port';
import type { SessionDispatchPort } from '../application/launch/session-dispatch.port';
import type { SessionSpawnPort } from '../application/launch/session-spawn.port';
import type { RecentFoldersPort } from '../application/recent-folders.port';
import type { RecordSessionEventsPort } from '../application/runner-events/record-session-events.port';
import type { SessionReconciliationPort } from '../application/runner-events/session-reconciliation.port';
import type { SessionLoaderPort } from '../application/session-loader.port';
import type { SessionLookupPort } from '../application/session-lookup.port';
import type { AttachTicketIssuerPort } from '../application/terminal/attach-ticket-issuer.port';
import type { SessionTerminalPort } from '../application/terminal/session-terminal.port';
import type { SessionWindowsPort } from '../application/terminal/session-windows.port';
import type { SessionSharedFilesPort } from '../application/transcript/session-shared-files.port';
import type { SessionTranscriptPort } from '../application/transcript/session-transcript.port';
import type { SessionAnalyticsReader } from '../database/session-analytics.repository.port';
import type { SessionAttentionRepositoryPort } from '../database/session-attention.repository.port';
import type { SessionCloudChatRepositoryPort } from '../database/session-cloud-chat.repository.port';
import { type SessionMeterRepositoryPort } from '../database/session-meter.repository.port';
import type { SessionMuteRepositoryPort } from '../database/session-mute.repository.port';

/**
 * The sessions module's ports as typed fakes: fresh per call, every method listed,
 * and a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export type SessionLookupFake = PortFake<SessionLookupPort>;

export function sessionLookupFake(answers: Partial<SessionLookupPort> = {}): SessionLookupFake {
  const fake = fakeOf<SessionLookupPort>('SessionLookupPort');
  return fake.track({
    findAttachTarget: vi.fn(answers.findAttachTarget ?? fake.unexpected('findAttachTarget')),
    findCredentialTarget: vi.fn(
      answers.findCredentialTarget ?? fake.unexpected('findCredentialTarget'),
    ),
  });
}

export type SessionSpawnFake = PortFake<SessionSpawnPort>;

export function sessionSpawnFake(answers: Partial<SessionSpawnPort> = {}): SessionSpawnFake {
  const fake = fakeOf<SessionSpawnPort>('SessionSpawnPort');
  return fake.track({
    spawn: vi.fn(answers.spawn ?? fake.unexpected('spawn')),
  });
}

export type SessionChangesFake = PortFake<SessionChangesPort>;

export function sessionChangesFake(answers: Partial<SessionChangesPort> = {}): SessionChangesFake {
  const fake = fakeOf<SessionChangesPort>('SessionChangesPort');
  return fake.track({
    read: vi.fn(answers.read ?? fake.unexpected('read')),
  });
}

export type SessionWindowsFake = PortFake<SessionWindowsPort>;

export function sessionWindowsFake(answers: Partial<SessionWindowsPort> = {}): SessionWindowsFake {
  const fake = fakeOf<SessionWindowsPort>('SessionWindowsPort');
  return fake.track({
    list: vi.fn(answers.list ?? fake.unexpected('list')),
    open: vi.fn(answers.open ?? fake.unexpected('open')),
    close: vi.fn(answers.close ?? fake.unexpected('close')),
  });
}

export type SessionWakesFake = PortFake<SessionWakesPort>;

export function sessionWakesFake(answers: Partial<SessionWakesPort> = {}): SessionWakesFake {
  const fake = fakeOf<SessionWakesPort>('SessionWakesPort');
  return fake.track({
    schedule: vi.fn(answers.schedule ?? fake.unexpected('schedule')),
  });
}

export type SessionCloudChatRepositoryFake = PortFake<SessionCloudChatRepositoryPort>;

export function sessionCloudChatRepositoryFake(
  answers: Partial<SessionCloudChatRepositoryPort> = {},
): SessionCloudChatRepositoryFake {
  const fake = fakeOf<SessionCloudChatRepositoryPort>('SessionCloudChatRepositoryPort');
  return fake.track({
    appendLines: vi.fn(answers.appendLines ?? fake.unexpected('appendLines')),
    appendEvents: vi.fn(answers.appendEvents ?? fake.unexpected('appendEvents')),
    countLinesBefore: vi.fn(answers.countLinesBefore ?? fake.unexpected('countLinesBefore')),
    findSource: vi.fn(answers.findSource ?? fake.unexpected('findSource')),
    findLastLines: vi.fn(answers.findLastLines ?? fake.unexpected('findLastLines')),
    findLines: vi.fn(answers.findLines ?? fake.unexpected('findLines')),
    addReply: vi.fn(answers.addReply ?? fake.unexpected('addReply')),
    findReplies: vi.fn(answers.findReplies ?? fake.unexpected('findReplies')),
    collectReply: vi.fn(answers.collectReply ?? fake.unexpected('collectReply')),
    claimReplyForHost: vi.fn(answers.claimReplyForHost ?? fake.unexpected('claimReplyForHost')),
    claimRepliesForBrowser: vi.fn(
      answers.claimRepliesForBrowser ?? fake.unexpected('claimRepliesForBrowser'),
    ),
    deferWakeWhileLeased: vi.fn(
      answers.deferWakeWhileLeased ?? fake.unexpected('deferWakeWhileLeased'),
    ),
    confirmBrowserDelivery: vi.fn(
      answers.confirmBrowserDelivery ?? fake.unexpected('confirmBrowserDelivery'),
    ),
    releaseBrowserClaim: vi.fn(
      answers.releaseBrowserClaim ?? fake.unexpected('releaseBrowserClaim'),
    ),
    releaseHostClaim: vi.fn(answers.releaseHostClaim ?? fake.unexpected('releaseHostClaim')),
  });
}

export type SessionDispatchFake = PortFake<SessionDispatchPort>;

export function sessionDispatchFake(
  answers: Partial<SessionDispatchPort> = {},
): SessionDispatchFake {
  const fake = fakeOf<SessionDispatchPort>('SessionDispatchPort');
  return fake.track({
    create: vi.fn(answers.create ?? fake.unexpected('create')),
    stop: vi.fn(answers.stop ?? fake.unexpected('stop')),
    restart: vi.fn(answers.restart ?? fake.unexpected('restart')),
    close: vi.fn(answers.close ?? fake.unexpected('close')),
    addCheckout: vi.fn(answers.addCheckout ?? fake.unexpected('addCheckout')),
    pasteFile: vi.fn(answers.pasteFile ?? fake.unexpected('pasteFile')),
    typeKeys: vi.fn(answers.typeKeys ?? fake.unexpected('typeKeys')),
    watchTerminal: vi.fn(answers.watchTerminal ?? fake.unexpected('watchTerminal')),
    unwatchTerminal: vi.fn(answers.unwatchTerminal ?? fake.unexpected('unwatchTerminal')),
    removeCheckout: vi.fn(answers.removeCheckout ?? fake.unexpected('removeCheckout')),
    prepareRefusal: vi.fn(answers.prepareRefusal ?? fake.unexpected('prepareRefusal')),
    prepare: vi.fn(answers.prepare ?? fake.unexpected('prepare')),
  });
}

export type CloudFilesFake = PortFake<CloudFilesPort>;

export function cloudFilesFake(answers: Partial<CloudFilesPort> = {}): CloudFilesFake {
  const fake = fakeOf<CloudFilesPort>('CloudFilesPort');
  return fake.track({
    keep: vi.fn(answers.keep ?? fake.unexpected('keep')),
    link: vi.fn(answers.link ?? fake.unexpected('link')),
    sampleLink: vi.fn(answers.sampleLink ?? fake.unexpected('sampleLink')),
    open: vi.fn(answers.open ?? fake.unexpected('open')),
  });
}

export type SessionTranscriptFake = PortFake<SessionTranscriptPort>;

export function sessionTranscriptFake(
  answers: Partial<SessionTranscriptPort> = {},
): SessionTranscriptFake {
  const fake = fakeOf<SessionTranscriptPort>('SessionTranscriptPort');
  return fake.track({
    read: vi.fn(answers.read ?? fake.unexpected('read')),
  });
}

export type SessionSharedFilesFake = PortFake<SessionSharedFilesPort>;

export function sessionSharedFilesFake(
  answers: Partial<SessionSharedFilesPort> = {},
): SessionSharedFilesFake {
  const fake = fakeOf<SessionSharedFilesPort>('SessionSharedFilesPort');
  return fake.track({
    preview: vi.fn(answers.preview ?? fake.unexpected('preview')),
  });
}

export type SessionAnalyticsReaderFake = PortFake<SessionAnalyticsReader>;

export function sessionAnalyticsReaderFake(
  answers: Partial<SessionAnalyticsReader> = {},
): SessionAnalyticsReaderFake {
  const fake = fakeOf<SessionAnalyticsReader>('SessionAnalyticsReader');
  return fake.track({
    attentionByDay: vi.fn(answers.attentionByDay ?? fake.unexpected('attentionByDay')),
    tokensByHour: vi.fn(answers.tokensByHour ?? fake.unexpected('tokensByHour')),
    toolTotals: vi.fn(answers.toolTotals ?? fake.unexpected('toolTotals')),
    toolsByDay: vi.fn(answers.toolsByDay ?? fake.unexpected('toolsByDay')),
    planReadings: vi.fn(answers.planReadings ?? fake.unexpected('planReadings')),
    bounds: vi.fn(answers.bounds ?? fake.unexpected('bounds')),
    activity: vi.fn(answers.activity ?? fake.unexpected('activity')),
    labels: vi.fn(answers.labels ?? fake.unexpected('labels')),
  });
}

export type SessionMeterRepositoryFake = PortFake<SessionMeterRepositoryPort>;

export function sessionMeterRepositoryFake(
  answers: Partial<SessionMeterRepositoryPort> = {},
): SessionMeterRepositoryFake {
  const fake = fakeOf<SessionMeterRepositoryPort>('SessionMeterRepositoryPort');
  return fake.track({
    recordForHost: vi.fn(answers.recordForHost ?? fake.unexpected('recordForHost')),
  });
}

export type SessionLoaderFake = PortFake<SessionLoaderPort>;

export function sessionLoaderFake(answers: Partial<SessionLoaderPort> = {}): SessionLoaderFake {
  const fake = fakeOf<SessionLoaderPort>('SessionLoaderPort');
  return fake.track({
    find: vi.fn(answers.find ?? fake.unexpected('find')),
    findOnHost: vi.fn(answers.findOnHost ?? fake.unexpected('findOnHost')),
    findForMachine: vi.fn(answers.findForMachine ?? fake.unexpected('findForMachine')),
    requireLive: vi.fn(answers.requireLive ?? fake.unexpected('requireLive')),
    requireLiveOnHost: vi.fn(answers.requireLiveOnHost ?? fake.unexpected('requireLiveOnHost')),
  });
}

export type AttachTicketIssuerFake = PortFake<AttachTicketIssuerPort>;

export function attachTicketIssuerFake(
  answers: Partial<AttachTicketIssuerPort> = {},
): AttachTicketIssuerFake {
  const fake = fakeOf<AttachTicketIssuerPort>('AttachTicketIssuerPort');
  return fake.track({ issue: vi.fn(answers.issue ?? fake.unexpected('issue')) });
}

export type RecentFoldersFake = PortFake<RecentFoldersPort>;

export function recentFoldersFake(answers: Partial<RecentFoldersPort> = {}): RecentFoldersFake {
  const fake = fakeOf<RecentFoldersPort>('RecentFoldersPort');
  return fake.track({
    findRecentFolders: vi.fn(answers.findRecentFolders ?? fake.unexpected('findRecentFolders')),
  });
}

export type SessionIdleChecksFake = PortFake<SessionIdleChecksPort>;

export function sessionIdleChecksFake(
  answers: Partial<SessionIdleChecksPort> = {},
): SessionIdleChecksFake {
  const fake = fakeOf<SessionIdleChecksPort>('SessionIdleChecksPort');
  return fake.track({
    schedule: vi.fn(answers.schedule ?? fake.unexpected('schedule')),
    announce: vi.fn(answers.announce ?? fake.unexpected('announce')),
  });
}

export type SessionMuteRepositoryFake = PortFake<SessionMuteRepositoryPort>;

export function sessionMuteRepositoryFake(
  answers: Partial<SessionMuteRepositoryPort> = {},
): SessionMuteRepositoryFake {
  const fake = fakeOf<SessionMuteRepositoryPort>('SessionMuteRepositoryPort');
  return fake.track({
    set: vi.fn(answers.set ?? fake.unexpected('set')),
    mutedAmong: vi.fn(answers.mutedAmong ?? fake.unexpected('mutedAmong')),
  });
}

export type SessionInteractionFake = PortFake<SessionInteractionPort>;

export function sessionInteractionFake(
  answers: Partial<SessionInteractionPort> = {},
): SessionInteractionFake {
  const fake = fakeOf<SessionInteractionPort>('SessionInteractionPort');
  return fake.track({
    recordTerminalInput: vi.fn(
      answers.recordTerminalInput ?? fake.unexpected('recordTerminalInput'),
    ),
    recordCloudActivity: vi.fn(
      answers.recordCloudActivity ?? fake.unexpected('recordCloudActivity'),
    ),
  });
}

export type CloudSessionReplyFake = PortFake<CloudSessionReplyPort>;

export function cloudSessionReplyFake(
  answers: Partial<CloudSessionReplyPort> = {},
): CloudSessionReplyFake {
  const fake = fakeOf<CloudSessionReplyPort>('CloudSessionReplyPort');
  return fake.track({
    send: vi.fn(answers.send ?? fake.unexpected('send')),
  });
}

export type RecordSessionEventsFake = PortFake<RecordSessionEventsPort>;

export function recordSessionEventsFake(
  answers: Partial<RecordSessionEventsPort> = {},
): RecordSessionEventsFake {
  const fake = fakeOf<RecordSessionEventsPort>('RecordSessionEventsPort');
  return fake.track({
    record: vi.fn(answers.record ?? fake.unexpected('record')),
  });
}

export type SessionReconciliationFake = PortFake<SessionReconciliationPort>;

export function sessionReconciliationFake(
  answers: Partial<SessionReconciliationPort> = {},
): SessionReconciliationFake {
  const fake = fakeOf<SessionReconciliationPort>('SessionReconciliationPort');
  return fake.track({
    reconcile: vi.fn(answers.reconcile ?? fake.unexpected('reconcile')),
    settleStops: vi.fn(answers.settleStops ?? fake.unexpected('settleStops')),
  });
}

export type SessionTerminalFake = PortFake<SessionTerminalPort>;

export function sessionTerminalFake(
  answers: Partial<SessionTerminalPort> = {},
): SessionTerminalFake {
  const fake = fakeOf<SessionTerminalPort>('SessionTerminalPort');
  return fake.track({
    drive: vi.fn(answers.drive ?? fake.unexpected('drive')),
  });
}

export type SessionAttentionRepositoryFake = PortFake<SessionAttentionRepositoryPort>;

export function sessionAttentionRepositoryFake(
  answers: Partial<SessionAttentionRepositoryPort> = {},
): SessionAttentionRepositoryFake {
  const fake = fakeOf<SessionAttentionRepositoryPort>('SessionAttentionRepositoryPort');
  return fake.track({
    record: vi.fn(answers.record ?? fake.unexpected('record')),
  });
}
