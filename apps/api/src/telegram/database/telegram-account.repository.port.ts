import type { AccessScope } from '@oppenheimer/backend-authz';
import type { HostId, OrganizationId } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type { CappedInsertOutcome } from '../../config/capped-insert';
import type { TelegramAccountEntity } from '../domain/telegram-account.entity';

/**
 * A Telegram bot is a person's: every scoped read is of the caller's own, in their
 * workspace, and a person connects at most `TELEGRAM_ACCOUNTS_MAX`. The host's
 * reports arrive as nobody, so those reads are by host.
 */
export interface TelegramAccountRepositoryPort {
  /** The caller's own Telegram bots, oldest first. */
  findAllOwn(scope: AccessScope): Promise<TelegramAccountEntity[]>;
  /** One of the caller's own; someone else's is none. */
  findOwnById(scope: AccessScope, id: string): Promise<Option<TelegramAccountEntity>>;
  /** The Telegram bot on a host, whoever's: for the host's own reports and messages. */
  findByHostForSystem(hostId: HostId): Promise<Option<TelegramAccountEntity>>;
  /** A Telegram bot by its id, whoever's: for a reply its owner's bot owes them. */
  findByIdForSystem(
    organizationId: OrganizationId,
    id: string,
  ): Promise<Option<TelegramAccountEntity>>;
  /**
   * Adds one while the person holds fewer than `limit` in the workspace, on a
   * host that holds none. A person's are added one at a time, so two at once
   * never both take the last place. `taken` when the host holds one already.
   */
  insert(account: TelegramAccountEntity, limit: number): Promise<CappedInsertOutcome>;
  /**
   * Writes what the host said of the bot (`report`, `refuseToken`), and the
   * owner's forgetting when a report of another Telegram bot forgot them.
   * Never the label, the answering bot, the owner or the open link, which each have their own write, so a copy
   * loaded before one of them changed does not put it back.
   */
  save(account: TelegramAccountEntity): Promise<void>;
  /** Writes a connect asked for again (`reconnect`), and nothing the host reports of its bot. */
  saveReconnect(account: TelegramAccountEntity): Promise<void>;
  /** Writes which Oppenheimer bot answers here, and nothing else. */
  saveAnswering(account: TelegramAccountEntity): Promise<void>;
  /** Writes the open `start` link (`openOwnerLink`), and nothing else. */
  saveOwnerLink(account: TelegramAccountEntity): Promise<void>;
  delete(account: TelegramAccountEntity): Promise<void>;
  /**
   * Writes the owner the `start` link recorded (`claimOwner`), only while
   * the link it used is still the open one: two `/start` messages racing
   * record one owner. Answers whether this one did.
   */
  saveOwner(account: TelegramAccountEntity, usedCodeHash: string): Promise<boolean>;
}
