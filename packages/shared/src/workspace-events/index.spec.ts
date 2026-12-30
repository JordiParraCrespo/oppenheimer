import { describe, expect, it } from 'vitest';
import { isWorkspaceEvent } from './index';

/** The guard is the contract: a variant missing a field it names is not one. */
describe('isWorkspaceEvent', () => {
  it('accepts each variant with its fields', () => {
    expect(isWorkspaceEvent({ type: 'session.changed', id: 's' })).toBe(true);
    expect(isWorkspaceEvent({ type: 'project.changed', id: 'p' })).toBe(true);
    expect(isWorkspaceEvent({ type: 'pairing.spent', id: 't', hostId: 'h' })).toBe(true);
    expect(isWorkspaceEvent({ type: 'automationRun.changed', id: 'r', automationId: 'a' })).toBe(
      true,
    );
    expect(isWorkspaceEvent({ type: 'botApproval.changed', id: 'ap', botId: 'b' })).toBe(true);
    expect(isWorkspaceEvent({ type: 'botNotice.changed', id: 'n', botId: 'b' })).toBe(true);
    expect(isWorkspaceEvent({ type: 'botTurn.changed', id: 't', botId: 'b' })).toBe(true);
    expect(isWorkspaceEvent({ type: 'inboxMark.changed', itemKey: 'approval:ap' })).toBe(true);
    expect(isWorkspaceEvent({ type: 'inboxReport.changed', id: 'r' })).toBe(true);
    expect(isWorkspaceEvent({ type: 'whatsappAccount.changed', id: 'w' })).toBe(true);
    expect(isWorkspaceEvent({ type: 'gmailConnection.changed', id: 'g' })).toBe(true);
  });

  it('refuses a variant without the field it names, or a type it does not know', () => {
    expect(isWorkspaceEvent({ type: 'pairing.spent', id: 't' })).toBe(false);
    expect(isWorkspaceEvent({ type: 'automationRun.changed', id: 'r' })).toBe(false);
    expect(isWorkspaceEvent({ type: 'botApproval.changed', id: 'ap' })).toBe(false);
    expect(isWorkspaceEvent({ type: 'botNotice.changed', id: 'n' })).toBe(false);
    expect(isWorkspaceEvent({ type: 'botTurn.changed', id: 't' })).toBe(false);
    expect(isWorkspaceEvent({ type: 'inboxMark.changed', id: 'x' })).toBe(false);
    expect(isWorkspaceEvent({ type: 'inboxReport.changed', itemKey: 'report:r' })).toBe(false);
    expect(isWorkspaceEvent({ type: 'whatsappAccount.changed' })).toBe(false);
    expect(isWorkspaceEvent({ type: 'gmailConnection.changed' })).toBe(false);
    expect(isWorkspaceEvent({ type: 'invoice.paid', id: 'x' })).toBe(false);
    expect(isWorkspaceEvent({ type: 'session.changed' })).toBe(false);
    expect(isWorkspaceEvent({ type: 'project.changed' })).toBe(false);
    expect(isWorkspaceEvent(null)).toBe(false);
  });
});
