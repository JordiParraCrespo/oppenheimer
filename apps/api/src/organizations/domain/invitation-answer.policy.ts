import type { Invitation, InvitationCaller } from './invitation.types';

/**
 * Whether the invitation is accepted and was sent to this caller, whatever the
 * case of the address. That they are who accepted it is the membership's to say.
 */
export function wasAcceptedBy(
  invitation: Pick<Invitation, 'status' | 'email'>,
  caller: InvitationCaller,
): boolean {
  return (
    invitation.status === 'accepted' &&
    invitation.email.toLowerCase() === caller.email.toLowerCase()
  );
}
