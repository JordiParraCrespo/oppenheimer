import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { OrganizationAnnouncementsPort } from '../application/organization-announcements.port';
import type { WorkspaceLookupPort } from '../application/workspace-lookup.port';
import type { InvitationRepositoryPort } from '../database/invitation.repository.port';
import type { MemberRepositoryPort } from '../database/member.repository.port';
import type { OrganizationRepositoryPort } from '../database/organization.repository.port';
import type { OrganizationAccessRepositoryPort } from '../database/organization-access.repository.port';
import type { PersonalWorkspaceRepositoryPort } from '../database/personal-workspace.repository.port';
import type { InvitationAuthPort } from '../infrastructure/invitation-auth.port';
import type { OrganizationAuthPort } from '../infrastructure/organization-auth.port';
import type { WorkspaceAuthPort } from '../infrastructure/workspace-auth.port';

/**
 * The organizations module's ports as typed fakes: fresh per call, every method listed,
 * and a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export type WorkspaceLookupFake = PortFake<WorkspaceLookupPort>;

export function workspaceLookupFake(
  answers: Partial<WorkspaceLookupPort> = {},
): WorkspaceLookupFake {
  const fake = fakeOf<WorkspaceLookupPort>('WorkspaceLookupPort');
  return fake.track({
    slugOf: vi.fn(answers.slugOf ?? fake.unexpected('slugOf')),
    isMember: vi.fn(answers.isMember ?? fake.unexpected('isMember')),
    ownedBy: vi.fn(answers.ownedBy ?? fake.unexpected('ownedBy')),
    ownedOnlyBy: vi.fn(answers.ownedOnlyBy ?? fake.unexpected('ownedOnlyBy')),
    ownerOf: vi.fn(answers.ownerOf ?? fake.unexpected('ownerOf')),
  });
}

export type OrganizationAccessRepositoryFake = PortFake<OrganizationAccessRepositoryPort>;

export function organizationAccessRepositoryFake(
  answers: Partial<OrganizationAccessRepositoryPort> = {},
): OrganizationAccessRepositoryFake {
  const fake = fakeOf<OrganizationAccessRepositoryPort>('OrganizationAccessRepositoryPort');
  return fake.track({
    revokeFor: vi.fn(answers.revokeFor ?? fake.unexpected('revokeFor')),
  });
}

export type OrganizationRepositoryFake = PortFake<OrganizationRepositoryPort>;

export function organizationRepositoryFake(
  answers: Partial<OrganizationRepositoryPort> = {},
): OrganizationRepositoryFake {
  const fake = fakeOf<OrganizationRepositoryPort>('OrganizationRepositoryPort');
  return fake.track({
    findOrganization: vi.fn(answers.findOrganization ?? fake.unexpected('findOrganization')),
    findWorkspace: vi.fn(answers.findWorkspace ?? fake.unexpected('findWorkspace')),
    findWorkspaceMember: vi.fn(
      answers.findWorkspaceMember ?? fake.unexpected('findWorkspaceMember'),
    ),
    findOrganizationsOf: vi.fn(
      answers.findOrganizationsOf ?? fake.unexpected('findOrganizationsOf'),
    ),
    findWorkspacesOf: vi.fn(answers.findWorkspacesOf ?? fake.unexpected('findWorkspacesOf')),
    findWorkspacesIn: vi.fn(answers.findWorkspacesIn ?? fake.unexpected('findWorkspacesIn')),
  });
}

export type OrganizationAnnouncementsFake = PortFake<OrganizationAnnouncementsPort>;

export function organizationAnnouncementsFake(
  answers: Partial<OrganizationAnnouncementsPort> = {},
): OrganizationAnnouncementsFake {
  const fake = fakeOf<OrganizationAnnouncementsPort>('OrganizationAnnouncementsPort');
  return fake.track({
    announce: vi.fn(answers.announce ?? fake.unexpected('announce')),
  });
}

export type InvitationAuthFake = PortFake<InvitationAuthPort>;

export function invitationAuthFake(answers: Partial<InvitationAuthPort> = {}): InvitationAuthFake {
  const fake = fakeOf<InvitationAuthPort>('InvitationAuthPort');
  return fake.track({
    invite: vi.fn(answers.invite ?? fake.unexpected('invite')),
    accept: vi.fn(answers.accept ?? fake.unexpected('accept')),
    reject: vi.fn(answers.reject ?? fake.unexpected('reject')),
    cancel: vi.fn(answers.cancel ?? fake.unexpected('cancel')),
    get: vi.fn(answers.get ?? fake.unexpected('get')),
    listForOrganization: vi.fn(
      answers.listForOrganization ?? fake.unexpected('listForOrganization'),
    ),
    listForCaller: vi.fn(answers.listForCaller ?? fake.unexpected('listForCaller')),
  });
}

export type OrganizationAuthFake = PortFake<OrganizationAuthPort>;

export function organizationAuthFake(
  answers: Partial<OrganizationAuthPort> = {},
): OrganizationAuthFake {
  const fake = fakeOf<OrganizationAuthPort>('OrganizationAuthPort');
  return fake.track({
    create: vi.fn(answers.create ?? fake.unexpected('create')),
    update: vi.fn(answers.update ?? fake.unexpected('update')),
    delete: vi.fn(answers.delete ?? fake.unexpected('delete')),
    setActive: vi.fn(answers.setActive ?? fake.unexpected('setActive')),
    list: vi.fn(answers.list ?? fake.unexpected('list')),
    getFull: vi.fn(answers.getFull ?? fake.unexpected('getFull')),
    isSlugAvailable: vi.fn(answers.isSlugAvailable ?? fake.unexpected('isSlugAvailable')),
    addMember: vi.fn(answers.addMember ?? fake.unexpected('addMember')),
    removeMember: vi.fn(answers.removeMember ?? fake.unexpected('removeMember')),
    updateMemberRole: vi.fn(answers.updateMemberRole ?? fake.unexpected('updateMemberRole')),
    leave: vi.fn(answers.leave ?? fake.unexpected('leave')),
  });
}

export type WorkspaceAuthFake = PortFake<WorkspaceAuthPort>;

export function workspaceAuthFake(answers: Partial<WorkspaceAuthPort> = {}): WorkspaceAuthFake {
  const fake = fakeOf<WorkspaceAuthPort>('WorkspaceAuthPort');
  return fake.track({
    create: vi.fn(answers.create ?? fake.unexpected('create')),
    rename: vi.fn(answers.rename ?? fake.unexpected('rename')),
    remove: vi.fn(answers.remove ?? fake.unexpected('remove')),
    setActive: vi.fn(answers.setActive ?? fake.unexpected('setActive')),
    listForOrganization: vi.fn(
      answers.listForOrganization ?? fake.unexpected('listForOrganization'),
    ),
    listForCaller: vi.fn(answers.listForCaller ?? fake.unexpected('listForCaller')),
    listMembers: vi.fn(answers.listMembers ?? fake.unexpected('listMembers')),
    addMember: vi.fn(answers.addMember ?? fake.unexpected('addMember')),
    removeMember: vi.fn(answers.removeMember ?? fake.unexpected('removeMember')),
  });
}

export type InvitationRepositoryFake = PortFake<InvitationRepositoryPort>;

export function invitationRepositoryFake(
  answers: Partial<InvitationRepositoryPort> = {},
): InvitationRepositoryFake {
  const fake = fakeOf<InvitationRepositoryPort>('InvitationRepositoryPort');
  return fake.track({
    findOneById: vi.fn(answers.findOneById ?? fake.unexpected('findOneById')),
    reopen: vi.fn(answers.reopen ?? fake.unexpected('reopen')),
    markAccepted: vi.fn(answers.markAccepted ?? fake.unexpected('markAccepted')),
    findPendingForEmail: vi.fn(
      answers.findPendingForEmail ?? fake.unexpected('findPendingForEmail'),
    ),
    findPendingForOrganization: vi.fn(
      answers.findPendingForOrganization ?? fake.unexpected('findPendingForOrganization'),
    ),
  });
}

export type MemberRepositoryFake = PortFake<MemberRepositoryPort>;

export function memberRepositoryFake(
  answers: Partial<MemberRepositoryPort> = {},
): MemberRepositoryFake {
  const fake = fakeOf<MemberRepositoryPort>('MemberRepositoryPort');
  return fake.track({
    findMembership: vi.fn(answers.findMembership ?? fake.unexpected('findMembership')),
    findMembershipById: vi.fn(answers.findMembershipById ?? fake.unexpected('findMembershipById')),
    findMembers: vi.fn(answers.findMembers ?? fake.unexpected('findMembers')),
    findAccounts: vi.fn(answers.findAccounts ?? fake.unexpected('findAccounts')),
  });
}

export type PersonalWorkspaceRepositoryFake = PortFake<PersonalWorkspaceRepositoryPort>;

export function personalWorkspaceRepositoryFake(
  answers: Partial<PersonalWorkspaceRepositoryPort> = {},
): PersonalWorkspaceRepositoryFake {
  const fake = fakeOf<PersonalWorkspaceRepositoryPort>('PersonalWorkspaceRepositoryPort');
  return fake.track({
    provision: vi.fn(answers.provision ?? fake.unexpected('provision')),
    erase: vi.fn(answers.erase ?? fake.unexpected('erase')),
  });
}
