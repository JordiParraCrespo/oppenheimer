import type { AccessScope } from '@oppenheimer/backend-authz';
import type { HostId, OrganizationId } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type { CappedInsertOutcome } from '../../config/capped-insert';
import type { WhatsappAccountEntity } from '../domain/whatsapp-account.entity';

/**
 * A number is a person's: every scoped read is of the caller's own, in their
 * workspace, and a person links at most `WHATSAPP_ACCOUNTS_MAX`. The host's
 * reports arrive as nobody, so those reads are by host.
 */
export interface WhatsappAccountRepositoryPort {
  /** The caller's own numbers, oldest first. */
  findAllOwn(scope: AccessScope): Promise<WhatsappAccountEntity[]>;
  /** One of the caller's own; someone else's is none. */
  findOwnById(scope: AccessScope, id: string): Promise<Option<WhatsappAccountEntity>>;
  /** The number on a host, whoever's: for the host's own reports and messages. */
  findByHostForSystem(hostId: HostId): Promise<Option<WhatsappAccountEntity>>;
  /** A number by its id, whoever's: for a reply its owner's bot owes them. */
  findByIdForSystem(
    organizationId: OrganizationId,
    id: string,
  ): Promise<Option<WhatsappAccountEntity>>;
  /**
   * Adds one while the person holds fewer than `limit` in the workspace, on a
   * host that holds none. A person's are added one at a time, so two at once
   * never both take the last place. `taken` when the host holds one already.
   */
  insert(account: WhatsappAccountEntity, limit: number): Promise<CappedInsertOutcome>;
  /**
   * Writes what the host reported (`report`), and the owner's forgetting when
   * a report of another paired number forgot them. Never the label, the default
   * bot, the owner or the waiting code, which each have their own write, so a copy
   * loaded before one of them changed does not put it back.
   */
  save(account: WhatsappAccountEntity): Promise<void>;
  /** Writes a pairing asked for again (`repair`), and nothing the host reports of its number. */
  saveRepair(account: WhatsappAccountEntity): Promise<void>;
  /** Writes which Oppenheimer bot answers here by default, and nothing else. */
  saveAnswering(account: WhatsappAccountEntity): Promise<void>;
  /**
   * Writes the waiting code (`nameOwner`, or its forgetting), and nothing
   * else; with `whileCodeHash`, only while that code is still the one waiting,
   * so forgetting a code whose send failed never drops a newer one.
   */
  saveOwnerCode(account: WhatsappAccountEntity, whileCodeHash?: string): Promise<void>;
  /**
   * Writes that the owner's number moved to another phone (`ownerMoved`), only
   * while the row holds that owner and neither confirmed them nor kept a move
   * since. Answers whether this write landed.
   */
  saveOwnerMoved(account: WhatsappAccountEntity): Promise<boolean>;
  /**
   * Writes when the held owner was told (`tellOwnerMoved`), only while the row
   * still holds them for the same move. Answers whether this write landed.
   */
  saveOwnerTold(account: WhatsappAccountEntity): Promise<boolean>;
  /** Writes that the owner said it is them (`trustOwner`), and nothing else. */
  saveOwnerTrusted(account: WhatsappAccountEntity): Promise<void>;
  /**
   * Writes what entering a code came to (`confirmOwner`: the owner, or one
   * more wrong try), only while the code it was checked against is still the
   * waiting one and not locked: two entries racing, or an entry racing a new
   * code, change one thing. A wrong try is counted in the row, so tries made
   * at once all count. Answers whether this write landed.
   */
  saveOwner(account: WhatsappAccountEntity, usedCodeHash: string): Promise<boolean>;
  delete(account: WhatsappAccountEntity): Promise<void>;
}
