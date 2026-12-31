import { randomUUID } from 'node:crypto';
import { AggregateRoot, type CreateEntityProps } from '@oppenheimer/backend-ddd/domain';
import type { CloudAgentProviderId, OrganizationId, UserId } from '@oppenheimer/shared';

/** The longest name of a key that is kept; a vendor may give a longer one, which is cut. */
export const CLOUD_AGENT_KEY_NAME_MAX = 100;

export interface CloudAgentCredentialProps {
  organizationId: OrganizationId;
  /** Whose key it is. Only they read it, and only their agents run on it. */
  userId: UserId;
  provider: CloudAgentProviderId;
  /** The key, sealed under `CLOUD_AGENTS_KEY`; never in the clear at rest. */
  sealedKey: Buffer;
  /** The key's last four characters, so the person can tell which one is stored. */
  keyHint: string;
  /** The name the person gave the key at the vendor. */
  keyName: string;
  /** The vendor account's address, when the key is a person's. */
  accountEmail: string | null;
  /**
   * The vendor's id for the account: what its rate limit counts against, so
   * the gateway's bucket. Null for a key that names no person (a team's).
   */
  accountId: string | null;
}

/**
 * A person's own key for one cloud agent vendor:
 * what their cloud agents are launched and followed with. One per person,
 * workspace and vendor; a second replaces the first.
 */
export class CloudAgentCredentialEntity extends AggregateRoot<CloudAgentCredentialProps> {
  static create(create: CreateEntityProps<CloudAgentCredentialProps>): CloudAgentCredentialEntity {
    return new CloudAgentCredentialEntity(create);
  }

  static connect(props: CloudAgentCredentialProps): CloudAgentCredentialEntity {
    return new CloudAgentCredentialEntity({ id: randomUUID(), props });
  }

  get organizationId(): OrganizationId {
    return this.props.organizationId;
  }
  get userId(): UserId {
    return this.props.userId;
  }
  get provider(): CloudAgentProviderId {
    return this.props.provider;
  }
  get sealedKey(): Buffer {
    return this.props.sealedKey;
  }
  get keyHint(): string {
    return this.props.keyHint;
  }
  get keyName(): string {
    return this.props.keyName;
  }
  get accountEmail(): string | null {
    return this.props.accountEmail;
  }
  get accountId(): string | null {
    return this.props.accountId;
  }

  public validate(): void {}
}
