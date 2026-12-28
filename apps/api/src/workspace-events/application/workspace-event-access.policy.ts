import { type AppAbility, expandScopes, type Scope } from '@oppenheimer/shared';
import {
  WORKSPACE_EVENT_TYPES,
  type WorkspaceEventType,
} from '@oppenheimer/shared/workspace-events';
import type { ScopeContext } from '../../auth/domain/scope-context.types';

/**
 * What reading each kind of change takes: the subject a role reads it by, the
 * scope a credential does. A person's own Inbox is theirs whatever their
 * roles (`inbox` and `inbox-reports` levels are backed by no rule), so it
 * names no subject.
 */
const READ_BY: Record<
  WorkspaceEventType,
  {
    subject:
      | 'Session'
      | 'Host'
      | 'Automation'
      | 'Task'
      | 'Project'
      | 'Bot'
      | 'Whatsapp'
      | 'Mail'
      | null;
    scope: Scope;
  }
> = {
  'session.changed': { subject: 'Session', scope: 'sessions:read' },
  'host.changed': { subject: 'Host', scope: 'hosts:read' },
  'pairing.spent': { subject: 'Host', scope: 'hosts:read' },
  'automationRun.changed': { subject: 'Automation', scope: 'automations:read' },
  'task.changed': { subject: 'Task', scope: 'tasks:read' },
  'milestone.changed': { subject: 'Task', scope: 'tasks:read' },
  'project.changed': { subject: 'Project', scope: 'projects:read' },
  'botApproval.changed': { subject: 'Bot', scope: 'bots:read' },
  'botNotice.changed': { subject: 'Bot', scope: 'bots:read' },
  'botTurn.changed': { subject: 'Bot', scope: 'bots:read' },
  'inboxMark.changed': { subject: null, scope: 'inbox:read' },
  'inboxReport.changed': { subject: null, scope: 'inbox-reports:read' },
  'artifact.changed': { subject: 'Bot', scope: 'artifacts:read' },
  'whatsappAccount.changed': { subject: 'Whatsapp', scope: 'whatsapp:read' },
  'gmailConnection.changed': { subject: 'Mail', scope: 'mail:read' },
};

/** The kinds of change this caller may read: its role's ability, and a credential's scopes on top. */
export function readableTypes(
  ability: AppAbility,
  credential: ScopeContext | null,
): Set<WorkspaceEventType> {
  const scopes = credential ? expandScopes(credential.scopes) : null;
  return new Set(
    WORKSPACE_EVENT_TYPES.filter((type) => {
      const { subject, scope } = READ_BY[type];
      return (subject === null || ability.can('read', subject)) && (!scopes || scopes.has(scope));
    }),
  );
}
