import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CacheService } from '@oppenheimer/backend-cache';
import {
  accountOfIdToken,
  GoogleOAuthClient,
  googleBucketsOf,
  UpstreamLimiter,
  upstreamRateLimitOf,
} from '@oppenheimer/backend-core';
import { listOf, recordOf } from '@oppenheimer/shared/json';
import { MailGmailRateLimitedError } from '../application/mail-errors.factory';
import { sendAnswerLeavesOpen } from '../domain/mail-send.policy';
import {
  draftOf,
  inlineBytesOf,
  labelOf,
  messageOf,
  messageSummaryOf,
  partOf,
  sendAsOf,
  sentRefOf,
} from './gmail-message.util';
import {
  GMAIL_SCOPE,
  type GmailAttachmentContent,
  type GmailAttachmentInfo,
  type GmailBulkOutcome,
  type GmailCallGrant,
  type GmailDraftPage,
  type GmailDraftRead,
  type GmailDraftRef,
  type GmailGrant,
  GmailGrantRevokedError,
  type GmailLabel,
  type GmailLabelChange,
  GmailMatchIncompleteError,
  type GmailMessage,
  type GmailMessageSummary,
  type GmailNewMail,
  GmailNotFoundError,
  GmailProviderError,
  type GmailProviderPort,
  type GmailRawMessage,
  type GmailSearchPage,
  type GmailSearchRequest,
  type GmailSendAs,
  GmailSendUnconfirmedError,
  type GmailSentRef,
  type GmailThread,
} from './gmail-provider.port';

const TIMEOUT_MS = 15_000;
/** The largest answer read: Gmail takes mail of up to 50 MB, which base64 makes 67 MB of JSON. */
const MAX_ANSWER_BYTES = 96 * 1024 * 1024;
/**
 * Gmail counts quota units (`gmailUnitsOf`) per person: 15,000 a minute and
 * 250 a second, and 1.2 million a minute for the project. The costliest thing
 * a bot does is a search: one `messages.list` (5 units) and a `messages.get`
 * per result (5 each), so 25 results is 130 units. Eight calls in flight per
 * process keeps one search under the per-second rate; a queue past forty
 * answers `MAIL_008` rather than hanging the turn. The budget keeps each
 * account at 12,000 units a minute across every replica, a fifth under
 * Gmail's own number, so a bot working through a mailbox stops before Google
 * has to refuse it, and the console's own calls keep room.
 */
const LIMITS = {
  maxInFlight: 8,
  maxQueued: 40,
  maxWaitMs: 10_000,
  budget: { units: 12_000, windowMs: 60_000 },
};
/** The most result pages a watched query is read for: 5,000 messages of two days. */
const MATCH_PAGES_MAX = 10;

/** Messages added to the mailbox that are not mail arriving: what the account wrote, spam, trash, chats. */
const NOT_ARRIVALS = new Set(['DRAFT', 'SENT', 'SPAM', 'TRASH', 'CHAT']);
/**
 * The envelope and the part tree of a message, without any part's bytes: what
 * a search line and a draft line show, at a fraction of a full read.
 */
const SUMMARY_FIELDS =
  'id,threadId,labelIds,snippet,internalDate,payload(partId,mimeType,filename,headers,body/size,body/attachmentId,parts(partId,mimeType,filename,body/size,body/attachmentId,parts(partId,mimeType,filename,body/size,body/attachmentId,parts(partId,mimeType,filename,body/size,body/attachmentId))))';

/** One person's Gmail for one port call: reads, and the writes drafts and sends make. */
interface GmailSession {
  get(path: string, params: Record<string, string>): Promise<Record<string, unknown>>;
  write(
    method: 'POST' | 'PUT' | 'DELETE',
    path: string,
    body?: unknown,
  ): Promise<Record<string, unknown>>;
  /**
   * A send: a refusal counts against the person's sending limit, never the
   * project's, so it pauses only that account. One Gmail did not answer, or
   * answered with a fault of its own, may have gone (`GmailSendUnconfirmedError`).
   */
  send(path: string, body: unknown): Promise<Record<string, unknown>>;
}

/**
 * Gmail, through the same OAuth client as Google sign-in, with a grant of its
 * own. The redirect lands on the console
 * (`/settings/mail/google`), which posts the code back, as the calendar does;
 * so the redirect URI is the console's.
 *
 * Every call goes through one {@link UpstreamLimiter}, by way of the
 * {@link GoogleOAuthClient} the calendar uses too: a call counts against
 * its connection (one Google account, so a person with several has a bucket
 * per account, and one paused account does not stop the others) and the
 * project. A refusal pauses whichever Google named, and a paused bucket
 * answers `MAIL_008` without asking Google again, on every replica.
 * Anything else that kept Google from
 * answering is a `GmailProviderError`. Access tokens are minted per call and
 * never kept.
 */
@Injectable()
export class GmailGateway implements GmailProviderPort {
  private readonly google: GoogleOAuthClient;

  constructor(
    private readonly configService: ConfigService,
    @Optional() cache?: CacheService,
  ) {
    this.google = new GoogleOAuthClient(configService, {
      configPrefix: 'mail',
      redirectPath: '/settings/mail/google',
      limiter: new UpstreamLimiter('Gmail', MailGmailRateLimitedError, cache, LIMITS),
      timeoutMs: TIMEOUT_MS,
      maxBytes: MAX_ANSWER_BYTES,
      unreachableMessage: 'Gmail unreachable',
      errors: {
        grantRevoked: (message) => new GmailGrantRevokedError(message),
        provider: (message, cause) => new GmailProviderError(message, { cause }),
      },
    });
  }

  isConfigured(): boolean {
    return this.google.isConfigured();
  }

  authorizationUrl(state: string, loginHint?: string): string {
    return this.google.authorizationUrl(GMAIL_SCOPE, state, loginHint);
  }

  async exchange(code: string): Promise<GmailGrant> {
    const grant = await this.google.exchangeCode(code);
    return {
      refreshToken: grant.refreshToken,
      account: accountOfIdToken(grant.idToken),
      scopes: grant.scopes,
    };
  }

  async search(grant: GmailCallGrant, request: GmailSearchRequest): Promise<GmailSearchPage> {
    const session = await this.session(grant);
    const params: Record<string, string> = { maxResults: String(request.maxResults) };
    if (request.query) params.q = request.query;
    if (request.pageToken) params.pageToken = request.pageToken;
    if (request.includeSpamTrash) params.includeSpamTrash = 'true';
    const page = await session.get('messages', params);
    const ids = listOf(page.messages)
      .map((entry) => recordOf(entry).id)
      .filter((id): id is string => typeof id === 'string');
    const messages = await Promise.all(
      ids.map(async (id) =>
        messageSummaryOf(
          await session.get(`messages/${encodeURIComponent(id)}`, {
            format: 'full',
            fields: SUMMARY_FIELDS,
          }),
        ),
      ),
    );
    return {
      messages,
      nextPageToken: typeof page.nextPageToken === 'string' ? page.nextPageToken : null,
      resultSizeEstimate: Number(page.resultSizeEstimate) || messages.length,
    };
  }

  async readThread(grant: GmailCallGrant, threadId: string): Promise<GmailThread> {
    const session = await this.session(grant);
    const thread = await session.get(`threads/${encodeURIComponent(threadId)}`, {
      format: 'full',
    });
    return {
      id: typeof thread.id === 'string' ? thread.id : threadId,
      messages: listOf(thread.messages).map((message) => messageOf(message)),
    };
  }

  async listLabels(grant: GmailCallGrant): Promise<GmailLabel[]> {
    const session = await this.session(grant);
    const labels = listOf((await session.get('labels', {})).labels).map(labelOf);
    // `labels.list` names them; the counts are `labels.get`'s, one call each,
    // so only the person's own labels and the inbox are counted.
    return Promise.all(
      labels.map(async (label) =>
        label.type === 'user' || label.id === 'INBOX'
          ? labelOf(await session.get(`labels/${encodeURIComponent(label.id)}`, {}))
          : label,
      ),
    );
  }

  async listDrafts(
    grant: GmailCallGrant,
    page: { maxResults: number; pageToken: string | null },
  ): Promise<GmailDraftPage> {
    const session = await this.session(grant);
    const params: Record<string, string> = { maxResults: String(page.maxResults) };
    if (page.pageToken) params.pageToken = page.pageToken;
    const listed = await session.get('drafts', params);
    const ids = listOf(listed.drafts)
      .map((entry) => recordOf(entry).id)
      .filter((id): id is string => typeof id === 'string');
    const drafts = await Promise.all(
      ids.map(async (id) =>
        draftOf(
          await session.get(`drafts/${encodeURIComponent(id)}`, {
            format: 'full',
            fields: `id,message(${SUMMARY_FIELDS})`,
          }),
        ),
      ),
    );
    return {
      drafts,
      nextPageToken: typeof listed.nextPageToken === 'string' ? listed.nextPageToken : null,
    };
  }

  async readAttachment(
    grant: GmailCallGrant,
    messageId: string,
    attachment: Pick<GmailAttachmentInfo, 'attachmentId' | 'partId'>,
  ): Promise<GmailAttachmentContent> {
    const session = await this.session(grant);
    const message = await session.get(`messages/${encodeURIComponent(messageId)}`, {
      format: 'full',
    });
    const part = partOf(message.payload, attachment.partId);
    if (!part) throw new GmailNotFoundError('No such part');
    const named = {
      filename: typeof part.filename === 'string' ? part.filename : '',
      mimeType: typeof part.mimeType === 'string' ? part.mimeType : 'application/octet-stream',
    };
    const inline = inlineBytesOf(part);
    if (inline) return { ...named, bytes: inline };
    const attachmentId = attachment.attachmentId ?? recordOf(part.body).attachmentId;
    if (typeof attachmentId !== 'string') throw new GmailNotFoundError('No attachment bytes');
    const body = await session.get(
      `messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`,
      {},
    );
    if (typeof body.data !== 'string') throw new GmailProviderError('Gmail returned no data');
    return { ...named, bytes: Buffer.from(body.data, 'base64url') };
  }

  async listSendAs(grant: GmailCallGrant): Promise<GmailSendAs[]> {
    const session = await this.session(grant);
    const aliases = listOf((await session.get('settings/sendAs', {})).sendAs).map(sendAsOf);
    return aliases.sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
  }

  async readMessage(grant: GmailCallGrant, messageId: string): Promise<GmailMessage> {
    const session = await this.session(grant);
    // Whole on purpose: a forward quotes all of it. Only the model's reads are cut.
    return messageOf(
      await session.get(`messages/${encodeURIComponent(messageId)}`, { format: 'full' }),
      Number.POSITIVE_INFINITY,
    );
  }

  async readDraft(grant: GmailCallGrant, draftId: string): Promise<GmailDraftRead> {
    const session = await this.session(grant);
    const draft = await session.get(`drafts/${encodeURIComponent(draftId)}`, { format: 'full' });
    // Whole on purpose, as `readMessage`: the plan cuts it for the card.
    return {
      id: typeof draft.id === 'string' ? draft.id : draftId,
      message: messageOf(draft.message, Number.POSITIVE_INFINITY),
    };
  }

  async createDraft(grant: GmailCallGrant, message: GmailRawMessage): Promise<GmailDraftRef> {
    const session = await this.session(grant);
    const draft = await session.write('POST', 'drafts', { message: rawBody(message) });
    return { draftId: String(draft.id ?? ''), ...sentRefOf(draft.message) };
  }

  async updateDraft(
    grant: GmailCallGrant,
    draftId: string,
    message: GmailRawMessage,
  ): Promise<GmailDraftRef> {
    const session = await this.session(grant);
    const draft = await session.write('PUT', `drafts/${encodeURIComponent(draftId)}`, {
      id: draftId,
      message: rawBody(message),
    });
    return { draftId: String(draft.id ?? draftId), ...sentRefOf(draft.message) };
  }

  async deleteDraft(grant: GmailCallGrant, draftId: string): Promise<void> {
    const session = await this.session(grant);
    await session.write('DELETE', `drafts/${encodeURIComponent(draftId)}`);
  }

  async sendDraft(grant: GmailCallGrant, draftId: string): Promise<GmailSentRef> {
    const session = await this.session(grant);
    return sentRefOf(await session.send('drafts/send', { id: draftId }));
  }

  async sendMessage(grant: GmailCallGrant, message: GmailRawMessage): Promise<GmailSentRef> {
    const session = await this.session(grant);
    return sentRefOf(await session.send('messages/send', rawBody(message)));
  }

  async modifyThreads(
    grant: GmailCallGrant,
    threadIds: readonly string[],
    change: GmailLabelChange,
  ): Promise<GmailBulkOutcome> {
    const session = await this.session(grant);
    return eachThread(threadIds, (id) =>
      session.write('POST', `threads/${encodeURIComponent(id)}/modify`, {
        addLabelIds: change.add,
        removeLabelIds: change.remove,
      }),
    );
  }

  async modifyMessages(
    grant: GmailCallGrant,
    messageIds: readonly string[],
    change: GmailLabelChange,
  ): Promise<void> {
    const session = await this.session(grant);
    await session.write('POST', 'messages/batchModify', {
      ids: messageIds,
      addLabelIds: change.add,
      removeLabelIds: change.remove,
    });
  }

  async trashThreads(
    grant: GmailCallGrant,
    threadIds: readonly string[],
    trash: boolean,
  ): Promise<GmailBulkOutcome> {
    const session = await this.session(grant);
    const verb = trash ? 'trash' : 'untrash';
    return eachThread(threadIds, (id) =>
      session.write('POST', `threads/${encodeURIComponent(id)}/${verb}`),
    );
  }

  async createLabel(grant: GmailCallGrant, name: string): Promise<GmailLabel> {
    const session = await this.session(grant);
    return labelOf(
      await session.write('POST', 'labels', {
        name,
        labelListVisibility: 'labelShow',
        messageListVisibility: 'show',
      }),
    );
  }

  async currentHistoryId(grant: GmailCallGrant): Promise<string> {
    const session = await this.session(grant);
    const profile = await session.get('profile', {});
    if (typeof profile.historyId !== 'string') {
      throw new GmailProviderError('Gmail returned no history id');
    }
    return profile.historyId;
  }

  async newMessages(
    grant: GmailCallGrant,
    startHistoryId: string,
    max: number,
  ): Promise<GmailNewMail | null> {
    const session = await this.session(grant);
    const ids: string[] = [];
    const inbox: string[] = [];
    let historyId = startHistoryId;
    let pageToken: string | null = null;
    do {
      const params: Record<string, string> = {
        startHistoryId,
        historyTypes: 'messageAdded',
        maxResults: '100',
      };
      if (pageToken) params.pageToken = pageToken;
      let page: Record<string, unknown>;
      try {
        page = await session.get('history', params);
      } catch (error) {
        // Gmail keeps about a week of history; older than that is a 404.
        if (error instanceof GmailNotFoundError) return null;
        throw error;
      }
      for (const entry of listOf(page.history)) {
        // At the cap, the next read starts at this entry: a message seen twice is one event.
        if (ids.length >= max) return { messageIds: ids, inboxIds: inbox, historyId };
        const entryId = recordOf(entry).id;
        for (const added of listOf(recordOf(entry).messagesAdded)) {
          const message = recordOf(recordOf(added).message);
          const labels = listOf(message.labelIds).filter((label) => typeof label === 'string');
          if (labels.some((label) => NOT_ARRIVALS.has(label))) continue;
          if (typeof message.id !== 'string' || ids.includes(message.id)) continue;
          ids.push(message.id);
          if (labels.includes('INBOX')) inbox.push(message.id);
        }
        if (typeof entryId === 'string') historyId = entryId;
      }
      pageToken = typeof page.nextPageToken === 'string' ? page.nextPageToken : null;
      // Only the last page moves the mark to where the mailbox stands now.
      if (!pageToken && typeof page.historyId === 'string') historyId = page.historyId;
    } while (pageToken);
    return { messageIds: ids, inboxIds: inbox, historyId };
  }

  async readSummaries(
    grant: GmailCallGrant,
    messageIds: readonly string[],
  ): Promise<GmailMessageSummary[]> {
    const session = await this.session(grant);
    const read: GmailMessageSummary[] = [];
    // As many at once as the limiter lets run: a whole poll's worth at once is refused.
    for (let at = 0; at < messageIds.length; at += LIMITS.maxInFlight) {
      const batch = await Promise.all(
        messageIds.slice(at, at + LIMITS.maxInFlight).map(async (id) => {
          try {
            return messageSummaryOf(
              await session.get(`messages/${encodeURIComponent(id)}`, {
                format: 'full',
                fields: SUMMARY_FIELDS,
              }),
            );
          } catch (error) {
            // A message deleted between the history and this read is no longer new mail.
            if (error instanceof GmailNotFoundError) return null;
            throw error;
          }
        }),
      );
      read.push(...batch.filter((summary): summary is GmailMessageSummary => summary !== null));
    }
    return read;
  }

  async matchingIds(
    grant: GmailCallGrant,
    query: string,
    among: readonly string[],
  ): Promise<string[]> {
    const session = await this.session(grant);
    const wanted = new Set(among);
    const found: string[] = [];
    let pageToken: string | null = null;
    // Newest first: a backlog's older messages may be pages down, so read until each is seen.
    for (let page = 0; page < MATCH_PAGES_MAX && wanted.size > 0; page += 1) {
      const params: Record<string, string> = { q: query, maxResults: '500' };
      if (pageToken) params.pageToken = pageToken;
      const answer = await session.get('messages', params);
      for (const entry of listOf(answer.messages)) {
        const id = recordOf(entry).id;
        if (typeof id === 'string' && wanted.delete(id)) found.push(id);
      }
      pageToken = typeof answer.nextPageToken === 'string' ? answer.nextPageToken : null;
      // The results ended: what was not in them is not a match.
      if (!pageToken) return found;
    }
    // The pages ran out first: an unseen message is unsettled, never "no match". Each is
    // settled for two calls (ten units), so the work is bounded by `among`, one poll's read.
    for (const id of wanted) {
      if (await this.matchesNear(session, query, id)) found.push(id);
    }
    return found;
  }

  /**
   * Whether `query` matches one message, asked of the seconds around when
   * Gmail received it, where the newer mail that filled the pages is not: one
   * read of its time, one page of the narrowed search. A message Gmail no
   * longer has matches nothing; a narrowed answer that still does not end
   * leaves it unsettled.
   */
  private async matchesNear(session: GmailSession, query: string, id: string): Promise<boolean> {
    let message: Record<string, unknown>;
    try {
      message = await session.get(`messages/${encodeURIComponent(id)}`, {
        format: 'minimal',
        fields: 'id,internalDate',
      });
    } catch (error) {
      if (error instanceof GmailNotFoundError) return false;
      throw error;
    }
    const receivedAt = Number(message.internalDate);
    if (!Number.isFinite(receivedAt) || receivedAt <= 0) {
      throw new GmailMatchIncompleteError(`Gmail gave no time for message ${id}`);
    }
    // Epoch seconds either side, so the match holds whether Gmail counts the ends in or out;
    // the query in brackets, so an `OR` in it cannot reach past the window.
    const second = Math.floor(receivedAt / 1000);
    const answer = await session.get('messages', {
      q: `(${query}) after:${second - 1} before:${second + 1}`,
      maxResults: '500',
    });
    if (listOf(answer.messages).some((entry) => recordOf(entry).id === id)) return true;
    if (typeof answer.nextPageToken === 'string') {
      throw new GmailMatchIncompleteError(`message ${id} left past a narrowed page`);
    }
    return false;
  }

  async revoke(grant: GmailCallGrant): Promise<void> {
    await this.google.revoke(grant.refreshToken, googleBucketsOf(grant.connectionId));
  }

  /**
   * An access token for the grant, and a reader of Gmail's `users/me` API
   * with it: one token refresh per port call, never kept beyond it.
   */
  private async session(grant: GmailCallGrant): Promise<GmailSession> {
    const buckets = googleBucketsOf(grant.connectionId);
    const { accessToken } = await this.google.accessToken(grant.refreshToken, buckets);
    const call = async (
      method: 'GET' | 'POST' | 'PUT' | 'DELETE',
      path: string,
      params: Record<string, string>,
      body?: unknown,
      quota: 'person' | 'either' = 'either',
    ): Promise<Record<string, unknown>> => {
      const url = new URL(`${this.config('gmailApiBaseUrl')}/gmail/v1/users/me/${path}`);
      for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
      const answer = await this.google.fetch(
        url,
        {
          method,
          headers: {
            authorization: `Bearer ${accessToken}`,
            ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        },
        buckets,
        quota,
        gmailUnitsOf(method, path),
      );
      if (answer.status === 401) throw new GmailGrantRevokedError('Gmail refused the token');
      if (answer.status === 404) throw new GmailNotFoundError(`Gmail has no ${path}`);
      if (answer.errorBody !== null) {
        throw new GmailProviderError(`Gmail answered ${answer.status}`, { status: answer.status });
      }
      return answer.status === 204 ? {} : answerOf(method, answer.body);
    };
    return {
      get: (path, params) => call('GET', path, params),
      write: (method, path, body) => call(method, path, {}, body),
      send: async (path, body) => {
        try {
          return await call('POST', path, {}, body, 'person');
        } catch (error) {
          if (!(error instanceof GmailProviderError) || !sendAnswerLeavesOpen(error.status)) {
            throw error;
          }
          throw new GmailSendUnconfirmedError(error.message, {
            status: error.status,
            cause: error.cause,
          });
        }
      },
    };
  }

  private config(key: 'gmailApiBaseUrl'): string {
    return this.configService.getOrThrow<string>(`mail.${key}`);
  }
}

/**
 * What a call costs of Gmail's per-person quota, in Gmail's units
 * (developers.google.com/gmail/api/reference/quota), by resource, then by the
 * path's second segment (`send`, `batchModify`) or the method. A new endpoint
 * is a row here.
 */
const GMAIL_UNITS: Record<string, { default: number; [segmentOrMethod: string]: number }> = {
  messages: { default: 5, send: 100, batchModify: 50 },
  threads: { default: 10 },
  drafts: { default: 10, send: 100, GET: 5, PUT: 15 },
  labels: { default: 1, POST: 5 },
  history: { default: 2 },
  profile: { default: 1 },
  settings: { default: 1 },
};
/** A call this table does not know is priced as the dearest ordinary call, so it never spends less than it does. */
const GMAIL_UNKNOWN_UNITS = 10;

export function gmailUnitsOf(method: string, path: string): number {
  const [resource, segment] = path.split('/');
  if (!Object.hasOwn(GMAIL_UNITS, resource)) return GMAIL_UNKNOWN_UNITS;
  const prices = GMAIL_UNITS[resource];
  // Own keys only: a segment is often an id, and an id must not read a prototype member.
  const priced = (key: string | undefined) =>
    key !== undefined && Object.hasOwn(prices, key) ? prices[key] : undefined;
  return priced(segment) ?? priced(method) ?? prices.default;
}

/** A message as Gmail's API takes it: the whole of it, base64url, in its thread when it has one. */
function rawBody(message: GmailRawMessage): Record<string, string> {
  return {
    raw: message.raw.toString('base64url'),
    ...(message.threadId ? { threadId: message.threadId } : {}),
  };
}

/**
 * Gmail's answer. A read that is not JSON is Gmail failing, never an empty
 * mailbox; a write that was accepted stands whatever its body says, so a sent
 * message is not reported as unsent and sent again.
 */
function answerOf(method: string, text: string): Record<string, unknown> {
  try {
    return recordOf(JSON.parse(text));
  } catch (cause) {
    if (method !== 'GET') return {};
    throw new GmailProviderError('Gmail answered with a body that is not JSON', { cause });
  }
}

/**
 * One write per thread, in order, so a call over many stays inside Gmail's
 * per-second quota; a thread Gmail does not have is listed, the rest go on.
 */
async function eachThread(
  threadIds: readonly string[],
  write: (id: string) => Promise<unknown>,
): Promise<GmailBulkOutcome> {
  const outcome: GmailBulkOutcome = { changed: [], missing: [], notReached: [], limited: null };
  for (const [index, id] of threadIds.entries()) {
    try {
      await write(id);
      outcome.changed.push(id);
    } catch (error) {
      if (error instanceof GmailNotFoundError) outcome.missing.push(id);
      else return stoppedAt(outcome, threadIds.slice(index), error);
    }
  }
  return outcome;
}

/**
 * A batch stopped by `error` with `rest` still to do. Gmail's limit after the
 * batch got somewhere is an outcome: what it reached stands, the rest is not
 * reached. Anything else, or a limit on the first thread, is the error itself.
 */
function stoppedAt(
  outcome: GmailBulkOutcome,
  rest: readonly string[],
  error: unknown,
): GmailBulkOutcome {
  const limited = upstreamRateLimitOf(error);
  const reached = outcome.changed.length + outcome.missing.length > 0;
  if (!limited || !reached) throw error;
  return { ...outcome, notReached: [...rest], limited };
}
