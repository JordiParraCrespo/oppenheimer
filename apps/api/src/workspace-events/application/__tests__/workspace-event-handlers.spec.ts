import { None, Some } from 'oxide.ts';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../__tests__/ids.spec-support';
import { automationRunRepositoryFake } from '../../../automations/__tests__/automations-ports.spec-support';
import { AutomationRunEntity } from '../../../automations/domain/runs/automation-run.entity';
import { AutomationRunChangesDomainEventHandler } from '../event-handlers/automation-run-changes.domain-event-handler';
import { BotApprovalChangesDomainEventHandler } from '../event-handlers/bot-approval-changes.domain-event-handler';
import { BotNoticeChangesDomainEventHandler } from '../event-handlers/bot-notice-changes.domain-event-handler';
import { ChannelChangesDomainEventHandler } from '../event-handlers/channel-changes.domain-event-handler';
import { HostChangesDomainEventHandler } from '../event-handlers/host-changes.domain-event-handler';
import { InboxMarkChangesDomainEventHandler } from '../event-handlers/inbox-mark-changes.domain-event-handler';
import { InboxReportChangesDomainEventHandler } from '../event-handlers/inbox-report-changes.domain-event-handler';
import { ProjectChangesDomainEventHandler } from '../event-handlers/project-changes.domain-event-handler';
import { SessionChangesDomainEventHandler } from '../event-handlers/session-changes.domain-event-handler';

function bus() {
  return { publish: vi.fn(async () => undefined), subscribe: vi.fn() };
}

describe('SessionChangesDomainEventHandler', () => {
  it("announces the session to its workspace's console", async () => {
    const events = bus();
    await new SessionChangesDomainEventHandler(events).handle({
      aggregateId: testId('s-1'),
      organizationId: testId('org-1'),
    });
    expect(events.publish).toHaveBeenCalledWith(
      { organizationId: 'org-1' },
      { type: 'session.changed', id: 's-1' },
    );
  });

  /** The outbox delivers again only when the handler fails. */
  it('fails when the publish does, so the outbox delivers the event again', async () => {
    const events = bus();
    events.publish.mockRejectedValueOnce(new Error('down'));
    await expect(
      new SessionChangesDomainEventHandler(events).handle({
        aggregateId: testId('s-1'),
        organizationId: testId('org-1'),
      }),
    ).rejects.toThrow('down');
  });
});

/**
 * A dispatched run is running and then finished only through its session, so
 * without the session half its screens would learn neither until they poll.
 */
describe('AutomationRunChangesDomainEventHandler', () => {
  const run = AutomationRunEntity.fire(
    {
      organizationId: testId('org-1'),
      automationId: testId('auto-1'),
      revisionId: 'rev-1',
      triggerId: null,
      cause: 'manual',
      causeKey: 'manual:1',
      causeSummary: { label: 'Manual run', text: 'Started from the page', eventType: 'manual' },
      inboundEventId: null,
      scheduledFor: null,
      requestedByUserId: testId('user-1'),
    },
    new Date('2026-12-19T10:00:00Z'),
  );
  function setup(found: AutomationRunEntity | null) {
    const runs = automationRunRepositoryFake({
      findOneBySessionForSystem: async () => (found ? Some(found) : None),
    });
    const events = bus();
    return { runs, events, handler: new AutomationRunChangesDomainEventHandler(events, runs) };
  }

  it("announces a run's own change", async () => {
    const { events, handler } = setup(null);
    await handler.onRun({
      aggregateId: 'run-1',
      organizationId: testId('org-1'),
      automationId: testId('auto-1'),
    });
    expect(events.publish).toHaveBeenCalledWith(
      { organizationId: 'org-1' },
      { type: 'automationRun.changed', id: 'run-1', automationId: 'auto-1' },
    );
  });

  it('announces the run a changed automation session belongs to', async () => {
    const { events, handler } = setup(run);
    await handler.onSession({ aggregateId: testId('s-1'), origin: 'automation' });
    expect(events.publish).toHaveBeenCalledWith(
      { organizationId: 'org-1' },
      { type: 'automationRun.changed', id: run.id, automationId: 'auto-1' },
    );
  });

  it("never looks up a person's session, which is no run's", async () => {
    const { runs, events, handler } = setup(run);
    await handler.onSession({ aggregateId: testId('s-1'), origin: 'person' });
    expect(runs.findOneBySessionForSystem).not.toHaveBeenCalled();
    expect(events.publish).not.toHaveBeenCalled();
  });
});

/** A host has no workspace: announced to one, its change would reach nobody. */
describe('HostChangesDomainEventHandler', () => {
  it('tells the owner a token was spent, on which machine, and that their list changed', async () => {
    const events = bus();
    await new HostChangesDomainEventHandler(events).onRegistered({
      aggregateId: testId('host-1'),
      ownerUserId: testId('jordi'),
      pairingTokenId: 'token-1',
    });
    expect(events.publish.mock.calls).toEqual([
      [{ userId: 'jordi' }, { type: 'pairing.spent', id: 'token-1', hostId: 'host-1' }],
      [{ userId: 'jordi' }, { type: 'host.changed', id: 'host-1' }],
    ]);
  });

  it('tells the owner a host was renamed or unpaired', async () => {
    const events = bus();
    const handler = new HostChangesDomainEventHandler(events);
    await handler.onRenamed({ aggregateId: testId('host-1'), ownerUserId: testId('jordi') });
    await handler.onUnpaired({ aggregateId: testId('host-2'), ownerUserId: testId('jordi') });
    expect(events.publish.mock.calls).toEqual([
      [{ userId: 'jordi' }, { type: 'host.changed', id: 'host-1' }],
      [{ userId: 'jordi' }, { type: 'host.changed', id: 'host-2' }],
    ]);
  });
});

/** A number and a mailbox are a person's: announced to the workspace, others would hear of them. */
describe('ChannelChangesDomainEventHandler', () => {
  it('tells the owner alone that a number or an account was lost or came back', async () => {
    const events = bus();
    const handler = new ChannelChangesDomainEventHandler(events);
    await handler.onWhatsapp({ aggregateId: 'wa-1', userId: testId('jordi') });
    await handler.onGmail({ aggregateId: 'gm-1', userId: testId('jordi') });
    expect(events.publish.mock.calls).toEqual([
      [{ userId: 'jordi' }, { type: 'whatsappAccount.changed', id: 'wa-1' }],
      [{ userId: 'jordi' }, { type: 'gmailConnection.changed', id: 'gm-1' }],
    ]);
  });
});

/** The Inbox lists pending approvals across bots: without this it learns of one only on a poll. */
describe('BotApprovalChangesDomainEventHandler', () => {
  it("announces the approval, and whose bot asked, to its workspace's console", async () => {
    const events = bus();
    await new BotApprovalChangesDomainEventHandler(events).handle({
      aggregateId: 'ap-1',
      organizationId: testId('org-1'),
      botId: testId('bot-1'),
    });
    expect(events.publish).toHaveBeenCalledWith(
      { organizationId: 'org-1' },
      { type: 'botApproval.changed', id: 'ap-1', botId: 'bot-1' },
    );
  });
});

/**
 * A bot's notice reaches the Inbox of whoever is not in its chat: without
 * this the Inbox learns of one only when it next reads.
 */
describe('BotNoticeChangesDomainEventHandler', () => {
  it("announces the notice, and whose bot sent it, to its workspace's console", async () => {
    const events = bus();
    await new BotNoticeChangesDomainEventHandler(events).handle({
      aggregateId: 'n-1',
      organizationId: testId('org-1'),
      botId: testId('bot-1'),
    });
    expect(events.publish).toHaveBeenCalledWith(
      { organizationId: 'org-1' },
      { type: 'botNotice.changed', id: 'n-1', botId: 'bot-1' },
    );
  });
});

/** A mark is a person's: announced to the workspace, it would reach everyone in it. */
describe('InboxMarkChangesDomainEventHandler', () => {
  it('tells the person, and only them, which occurrence moved', async () => {
    const events = bus();
    await new InboxMarkChangesDomainEventHandler(events).handle({
      userId: testId('jordi'),
      itemKey: 'approval:ap-1',
    });
    expect(events.publish.mock.calls).toEqual([
      [{ userId: 'jordi' }, { type: 'inboxMark.changed', itemKey: 'approval:ap-1' }],
    ]);
  });
});

/** A report is the workspace's: announced to its sender alone, the owner's Inbox would not hear of it. */
describe('InboxReportChangesDomainEventHandler', () => {
  it("announces the report to its workspace's console", async () => {
    const events = bus();
    await new InboxReportChangesDomainEventHandler(events).handle({
      organizationId: testId('org-1'),
      reportId: 'r-1',
    });
    expect(events.publish.mock.calls).toEqual([
      [{ organizationId: 'org-1' }, { type: 'inboxReport.changed', id: 'r-1' }],
    ]);
  });
});

/**
 * A project a bot made, renamed or archived from chat reaches the sidebar
 * without a reload only through this announcement.
 */
describe('ProjectChangesDomainEventHandler', () => {
  it.each(['changed', 'archived'] as const)(
    "announces a project %s to its workspace's console",
    async (kind) => {
      const events = bus();
      await new ProjectChangesDomainEventHandler(events)[kind]({
        aggregateId: testId('p-1'),
        organizationId: testId('org-1'),
      });
      expect(events.publish).toHaveBeenCalledWith(
        { organizationId: 'org-1' },
        { type: 'project.changed', id: 'p-1' },
      );
    },
  );
});
