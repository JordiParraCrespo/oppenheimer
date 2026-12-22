import {
  defineAbilitiesFromPermissions,
  type Scope,
  type Subjects,
  toResourceScope,
} from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import type { ScopeContext } from '../../../auth/domain/scope-context.types';
import { readableTypes } from '../workspace-event-access.policy';

/** An API token of a person, holding only `scopes`. */
const credentialWith = (...scopes: Scope[]): ScopeContext => ({
  kind: 'api-token',
  credentialId: 'token-1',
  userId: 'user-1',
  owner: {
    id: 'user-1',
    email: 'ada@example.com',
    firstName: 'Ada',
    lastName: 'Lovelace',
    role: 'user',
    isActive: true,
    emailVerified: true,
  },
  scopes,
  resourceScope: toResourceScope(null),
  expiresAt: null,
  issuedAt: new Date(0),
  mintingBounds: { expiresAt: null, ipAllowlist: null },
});

const ability = (readable: Subjects[]) =>
  defineAbilitiesFromPermissions(readable.map((subject) => ({ action: 'read', subject })));

/**
 * The feed opens for whoever may read any one kind of change, and carries
 * only those. Requiring every kind refused a role that lacked one, and that
 * role's console then never had a stream at all.
 */
describe('readableTypes', () => {
  it('keeps the kinds the role may read, and the caller’s own Inbox', () => {
    expect([...readableTypes(ability(['Session']), null)]).toEqual([
      'session.changed',
      'inboxMark.changed',
      'inboxReport.changed',
    ]);
    expect([...readableTypes(ability(['Host']), null)]).toEqual([
      'host.changed',
      'pairing.spent',
      'inboxMark.changed',
      'inboxReport.changed',
    ]);
    expect([...readableTypes(ability(['Project']), null)]).toEqual([
      'project.changed',
      'inboxMark.changed',
      'inboxReport.changed',
    ]);
    expect([...readableTypes(ability(['Bot']), null)]).toEqual([
      'botApproval.changed',
      'botNotice.changed',
      'botTurn.changed',
      'inboxMark.changed',
      'inboxReport.changed',
      'artifact.changed',
    ]);
  });

  it("narrows a credential to its scopes, on top of its person's role", () => {
    const credential = credentialWith('automations:read');
    expect([...readableTypes(ability(['Session', 'Host', 'Automation']), credential)]).toEqual([
      'automationRun.changed',
    ]);
  });

  /** No role grants a person their own Inbox, so none can take it away; a credential can. */
  it('carries the Inbox to any person, and to a credential only with inbox:read', () => {
    expect([...readableTypes(ability([]), null)]).toEqual([
      'inboxMark.changed',
      'inboxReport.changed',
    ]);
    const credential = credentialWith('inbox:write');
    expect([...readableTypes(ability([]), credential)]).toEqual(['inboxMark.changed']);
  });

  /** The key an agent holds hears of its reports, and of nothing the owner did to their own Inbox. */
  it('carries a report to a credential with inbox-reports:read, and no mark with it', () => {
    const credential = credentialWith('inbox-reports:write');
    expect([...readableTypes(ability([]), credential)]).toEqual(['inboxReport.changed']);
  });

  it('answers none for a credential that may read nothing it carries', () => {
    const credential = credentialWith('profile:read');
    expect(readableTypes(ability(['Session']), credential).size).toBe(0);
  });
});
