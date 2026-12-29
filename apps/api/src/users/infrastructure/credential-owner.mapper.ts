import type { CredentialOwner } from '../../auth/domain/scope-context.types';
import type { UserEntity } from '../domain/user.entity';

/**
 * The shape the auth kernel puts on `request.user` for a scoped credential.
 * It is the live account, not a copy taken when the credential was issued,
 * so the roles the policies guard reads are always current.
 */
export class CredentialOwnerMapper {
  static toCredentialOwner(entity: UserEntity): CredentialOwner {
    return {
      id: entity.id,
      email: entity.email,
      firstName: entity.firstName,
      lastName: entity.lastName,
      role: entity.role,
      isActive: entity.isActive,
      emailVerified: entity.emailVerified,
    };
  }
}
