import type { OrganizationId, WhatsappChatKind, WhatsappChatsBy } from '@oppenheimer/shared';
import type {
  WhatsappChatFacets,
  WhatsappChatRouteRow,
} from '../domain/whatsapp-chat-route.policy';

/**
 * Which number's chats, and what the list leaves out and adds: the forms of
 * the numbers that are not chats to route (`unroutableWhatsappNumbers`), the
 * owner's own chat to list first among People (null: none, or not listed),
 * and whether the number has a default bot (a chat on the default is
 * answered only then).
 */
export interface WhatsappChatListing {
  organizationId: OrganizationId;
  accountId: string;
  unroutable: readonly string[];
  ownerChatId: string | null;
  hasDefault: boolean;
}

/** A narrowing of a number's chats: one kind (null: both), who answers, the words, the page. */
export interface WhatsappChatFilter {
  kind: WhatsappChatKind | null;
  by: WhatsappChatsBy;
  /** Each found in the chat's name, a person's number or its id, case aside. */
  words: readonly string[];
  /** A bot whose own chats, with the owner's, are left out (null: none). */
  except: string | null;
  page: number;
  limit: number;
}

/** A chat as the store lists it: everything but how an allowed one stands, read for the page. */
export type WhatsappChatRouteRecord = Omit<WhatsappChatRouteRow, 'health'>;

export interface WhatsappChatRoutePageRecord {
  rows: WhatsappChatRouteRecord[];
  total: number;
  /** The page answered: the last one when the one asked for is past the end. */
  page: number;
  facets: WhatsappChatFacets;
}

/**
 * A number's chats as Settings lists them, merged in the database from the
 * chats it saw messages in, those its device reports, and those it allows:
 * the owner's own first (with an owner), then the chats seen, the most
 * recently active first, then the reported ones with no message (groups,
 * then people, by name), then any allowed that is neither (oldest grant
 * first); the chat's id breaks every tie. Read for a number the caller has
 * already found as theirs.
 */
export interface WhatsappChatRouteRepositoryPort {
  /** One page of them, narrowed, with the counts each narrowing leaves. */
  findPage(
    listing: WhatsappChatListing,
    filter: WhatsappChatFilter,
  ): Promise<WhatsappChatRoutePageRecord>;
  /** Those of `chatIds` the list holds, the owner's own never among them. */
  findByIds(
    listing: WhatsappChatListing,
    chatIds: readonly string[],
  ): Promise<WhatsappChatRouteRecord[]>;
}
