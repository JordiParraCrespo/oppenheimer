import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { OrganizationId, ResourceScope, UserId } from '@oppenheimer/shared';
import { None, type Option, Some } from 'oxide.ts';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { CredentialReachPolicy } from '../application/credential-reach.policy';
import { AcceptInvitationCommand } from '../commands/accept-invitation/accept-invitation.command';
import { AcceptInvitationCommandHandler } from '../commands/accept-invitation/accept-invitation.command-handler';
import { AddWorkspaceMemberCommand } from '../commands/add-workspace-member/add-workspace-member.command';
import { AddWorkspaceMemberCommandHandler } from '../commands/add-workspace-member/add-workspace-member.command-handler';
import { CancelInvitationCommand } from '../commands/cancel-invitation/cancel-invitation.command';
import { CancelInvitationCommandHandler } from '../commands/cancel-invitation/cancel-invitation.command-handler';
import { CreateWorkspaceCommand } from '../commands/create-workspace/create-workspace.command';
import { CreateWorkspaceCommandHandler } from '../commands/create-workspace/create-workspace.command-handler';
import { DeleteWorkspaceCommand } from '../commands/delete-workspace/delete-workspace.command';
import { DeleteWorkspaceCommandHandler } from '../commands/delete-workspace/delete-workspace.command-handler';
import { RejectInvitationCommand } from '../commands/reject-invitation/reject-invitation.command';
import { RejectInvitationCommandHandler } from '../commands/reject-invitation/reject-invitation.command-handler';
import { RemoveWorkspaceMemberCommand } from '../commands/remove-workspace-member/remove-workspace-member.command';
import { RemoveWorkspaceMemberCommandHandler } from '../commands/remove-workspace-member/remove-workspace-member.command-handler';
import { RenameWorkspaceCommand } from '../commands/rename-workspace/rename-workspace.command';
import { RenameWorkspaceCommandHandler } from '../commands/rename-workspace/rename-workspace.command-handler';
import { SetActiveWorkspaceCommand } from '../commands/set-active-workspace/set-active-workspace.command';
import { SetActiveWorkspaceCommandHandler } from '../commands/set-active-workspace/set-active-workspace.command-handler';
import type { Invitation } from '../domain/invitation.types';
import type { Workspace } from '../domain/organization.types';
import { GetInvitationQuery } from '../queries/get-invitation/get-invitation.query';
import { GetInvitationQueryHandler } from '../queries/get-invitation/get-invitation.query-handler';
import { ListMyInvitationsQuery } from '../queries/list-my-invitations/list-my-invitations.query';
import { ListMyInvitationsQueryHandler } from '../queries/list-my-invitations/list-my-invitations.query-handler';
import { ListMyInvitationsPageQuery } from '../queries/list-my-invitations-page/list-my-invitations-page.query';
import { ListMyInvitationsPageQueryHandler } from '../queries/list-my-invitations-page/list-my-invitations-page.query-handler';
import { ListWorkspaceMembersQuery } from '../queries/list-workspace-members/list-workspace-members.query';
import { ListWorkspaceMembersQueryHandler } from '../queries/list-workspace-members/list-workspace-members.query-handler';
import { ListWorkspacesQuery } from '../queries/list-workspaces/list-workspaces.query';
import { ListWorkspacesQueryHandler } from '../queries/list-workspaces/list-workspaces.query-handler';
import { membershipAccessPolicyFake } from './organizations-collaborators.spec-support';
import {
  invitationAuthFake,
  invitationRepositoryFake,
  memberRepositoryFake,
  organizationAuthFake,
  organizationRepositoryFake,
  workspaceAuthFake,
} from './organizations-ports.spec-support';

/**
 * A credential pinned to some organizations, on the routes that name a
 * workspace or an invitation and no organization. Each use case is built with
 * the real `CredentialReachPolicy` over ports that throw when they are called,
 * so one that reached Better Auth before it was refused fails here. Each
 * route through HTTP is in `e2e/tests/api/api-tokens.spec.ts`.
 */

const headers = { authorization: 'Bearer token' };
const HERE = testId<OrganizationId>('pinned-to');
const ELSEWHERE = testId<OrganizationId>('another');
const pinned: ResourceScope = { organizationIds: [HERE] };
const userId = testId<UserId>('user-1');

const workspaceIn = (organizationId: OrganizationId): Workspace => ({
  id: 'workspace-1',
  name: 'General',
  organizationId,
  createdAt: new Date('2027-01-01T00:00:00.000Z'),
  updatedAt: null,
});

const invitationTo = (organizationId: OrganizationId): Invitation => ({
  id: 'invitation-1',
  organizationId,
  email: 'ada@example.com',
  role: 'member',
  status: 'pending',
  teamId: null,
  inviterId: testId<UserId>('user-2'),
  expiresAt: new Date('2027-02-01T00:00:00.000Z'),
  createdAt: new Date('2027-01-01T00:00:00.000Z'),
});

/** The row by its own id; for another id there is none, and a use case that loses the id fails. */
function asked<Row>(id: string, expected: string, row: Option<Row>): Option<Row> {
  if (!id) throw new Error('asked for no id');
  return id === expected ? row : None;
}

const reachOver = (workspace: Option<Workspace>, invitation: Option<Invitation>) =>
  new CredentialReachPolicy(
    organizationRepositoryFake({
      findWorkspace: async (id) => asked(id, byWorkspace.workspaceId, workspace),
    }),
    invitationRepositoryFake({
      findOneById: async (id) => asked(id, byInvitation.invitationId, invitation),
    }),
  );

const byWorkspace = { headers, workspaceId: 'workspace-1', resourceScope: pinned };
const byInvitation = { headers, invitationId: 'invitation-1', resourceScope: pinned };

/** Every use case that is handed a workspace's id alone, as it runs for the pinned credential. */
const ON_A_WORKSPACE: Record<string, (reach: CredentialReachPolicy) => Promise<unknown>> = {
  rename: (reach) =>
    new RenameWorkspaceCommandHandler(workspaceAuthFake(), reach).execute(
      new RenameWorkspaceCommand({ ...byWorkspace, name: 'New' }),
    ),
  delete: (reach) =>
    new DeleteWorkspaceCommandHandler(workspaceAuthFake(), reach).execute(
      new DeleteWorkspaceCommand(byWorkspace),
    ),
  'set active': (reach) =>
    new SetActiveWorkspaceCommandHandler(workspaceAuthFake(), reach).execute(
      new SetActiveWorkspaceCommand(byWorkspace),
    ),
  'add a member': (reach) =>
    new AddWorkspaceMemberCommandHandler(workspaceAuthFake(), reach).execute(
      new AddWorkspaceMemberCommand({ ...byWorkspace, userId }),
    ),
  'remove a member': (reach) =>
    new RemoveWorkspaceMemberCommandHandler(workspaceAuthFake(), reach).execute(
      new RemoveWorkspaceMemberCommand({ ...byWorkspace, userId }),
    ),
  'list the members': (reach) =>
    new ListWorkspaceMembersQueryHandler(workspaceAuthFake(), reach).execute(
      new ListWorkspaceMembersQuery(byWorkspace),
    ),
};

/** And every one that is handed an invitation's. */
const ON_AN_INVITATION: Record<string, (reach: CredentialReachPolicy) => Promise<unknown>> = {
  read: (reach) =>
    new GetInvitationQueryHandler(invitationAuthFake(), reach).execute(
      new GetInvitationQuery(byInvitation),
    ),
  accept: (reach) =>
    new AcceptInvitationCommandHandler(
      invitationAuthFake(),
      organizationAuthFake(),
      invitationRepositoryFake(),
      memberRepositoryFake(),
      membershipAccessPolicyFake(),
      reach,
    ).execute(
      new AcceptInvitationCommand({
        ...byInvitation,
        caller: { id: userId, email: 'ada@example.com' },
      }),
    ),
  reject: (reach) =>
    new RejectInvitationCommandHandler(invitationAuthFake(), reach).execute(
      new RejectInvitationCommand(byInvitation),
    ),
  cancel: (reach) =>
    new CancelInvitationCommandHandler(invitationAuthFake(), reach).execute(
      new CancelInvitationCommand(byInvitation),
    ),
};

describe('a credential pinned to one organization', () => {
  it.each(Object.entries(ON_A_WORKSPACE))(
    'cannot %s in another’s workspace, which it is told is not there',
    async (_name, run) => {
      await expect(run(reachOver(Some(workspaceIn(ELSEWHERE)), None))).rejects.toMatchObject({
        code: 'ORG_012',
      });
    },
  );

  it.each(Object.entries(ON_AN_INVITATION))(
    'cannot %s another’s invitation, which it is told is not there',
    async (_name, run) => {
      await expect(run(reachOver(None, Some(invitationTo(ELSEWHERE))))).rejects.toMatchObject({
        code: 'ORG_008',
      });
    },
  );

  it('answers the same for one that does not exist', async () => {
    const reach = reachOver(None, None);
    await expect(reach.requireWorkspace(pinned, 'gone')).rejects.toMatchObject({ code: 'ORG_012' });
    await expect(reach.requireInvitation(pinned, 'gone')).rejects.toMatchObject({
      code: 'ORG_008',
    });
  });

  it('reaches what is in its own', async () => {
    const reach = reachOver(Some(workspaceIn(HERE)), Some(invitationTo(HERE)));
    await expect(reach.requireWorkspace(pinned, 'workspace-1')).resolves.toBeUndefined();
    await expect(reach.requireInvitation(pinned, 'invitation-1')).resolves.toBeUndefined();
  });

  it('sees only the invitations to its own', async () => {
    const listed = [HERE, ELSEWHERE].map((organizationId) => ({
      ...invitationTo(organizationId),
      id: `to-${organizationId}`,
      expiresAt: '2027-02-01T00:00:00.000Z',
      createdAt: '2027-01-01T00:00:00.000Z',
    }));
    const handler = new ListMyInvitationsQueryHandler(
      invitationAuthFake({ listForCaller: async () => listed }),
    );
    const seenBy = async (resourceScope: ResourceScope | undefined) =>
      (await handler.execute(new ListMyInvitationsQuery({ headers, resourceScope }))).map(
        ({ organizationId }) => organizationId,
      );

    await expect(seenBy(pinned)).resolves.toEqual([HERE]);
    await expect(seenBy(undefined)).resolves.toEqual([HERE, ELSEWHERE]);
  });
});

it('a session or a credential with no pin costs no read: the ports would throw', async () => {
  const reach = new CredentialReachPolicy(organizationRepositoryFake(), invitationRepositoryFake());
  for (const scope of [undefined, { organizationIds: null }]) {
    await expect(reach.requireWorkspace(scope, 'workspace-1')).resolves.toBeUndefined();
    await expect(reach.requireInvitation(scope, 'invitation-1')).resolves.toBeUndefined();
  }
});

it('reads a page of invitations within the pin', async () => {
  const invitations = invitationRepositoryFake({
    findPendingForEmail: async () => ({ items: [], total: 0, next: null }),
  });
  const handler = new ListMyInvitationsPageQueryHandler(invitations);
  for (const [resourceScope, allowed] of [
    [pinned, [HERE]],
    [undefined, null],
  ] as const) {
    await handler.execute(
      new ListMyInvitationsPageQuery({
        email: 'ada@example.com',
        emailVerified: true,
        resourceScope,
        page: { limit: 10 },
      }),
    );
    expect(invitations.findPendingForEmail).toHaveBeenLastCalledWith(
      { email: 'ada@example.com', allowed },
      expect.objectContaining({ limit: 10 }),
    );
  }
});

// Regression: with no organization named, Better Auth took its session's, which a
// credential pinned to several says nothing of.
it('asks for an organization rather than take the session’s', async () => {
  const workspaces = workspaceAuthFake();
  await expect(
    new CreateWorkspaceCommandHandler(workspaces).execute(
      new CreateWorkspaceCommand({ headers, name: 'New', organizationId: null }),
    ),
  ).rejects.toMatchObject({ code: 'TENANT_001' });
  await expect(
    new ListWorkspacesQueryHandler(workspaces).execute(
      new ListWorkspacesQuery({ headers, organizationId: null }),
    ),
  ).rejects.toMatchObject({ code: 'TENANT_001' });
});

/** Routes that reach no organization that is there already, and why the pin has nothing to hold. */
const NOTHING_TO_HOLD = ['check-slug', 'create-organization'];

// Regression: a route that names a workspace by its id alone compared the pin with nothing.
it('each route names its organization, or hands on what its credential is pinned to', () => {
  const module = join(__dirname, '..');
  const controllers = ['commands', 'queries'].flatMap((kind) =>
    readdirSync(join(module, kind)).flatMap((slice) =>
      readdirSync(join(module, kind, slice))
        .filter((file) => file.endsWith('.http.controller.ts'))
        .map((file) => ({ slice, source: readFileSync(join(module, kind, slice, file), 'utf8') })),
    ),
  );
  const unheld = controllers
    .filter(({ source }) => !/@OrganizationScoped\(|scope\?\.resourceScope/.test(source))
    .map(({ slice }) => slice);

  expect(controllers.length).toBeGreaterThan(30);
  expect(unheld.sort()).toEqual(NOTHING_TO_HOLD);
});
