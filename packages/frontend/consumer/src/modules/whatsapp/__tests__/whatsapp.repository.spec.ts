import { beforeEach, describe, expect, it, vi } from 'vitest';
import { chatsLeftBy } from '../whatsapp-chats-page';

/**
 * A number's chats are read a page at a time, narrowed by the API: the
 * console used to read every chat (cut at 1,000) and filter, count and page
 * them itself. The repository sends the narrowing as asked (leaving out what
 * is the API's default), and reads the page, where it sits and every count
 * from the answer. The walk and the counts themselves are the API's
 * (`whatsapp-chat-routes.integration.spec.ts`).
 */

const sdk = vi.hoisted(() => ({ findWhatsappChatRoutes: vi.fn() }));

vi.mock('@oppenheimer/api-client', () => ({ heyApiSdk: sdk }));

function ok(data: unknown) {
  return { data, error: undefined, response: new Response(null, { status: 200 }) };
}

const { WhatsappRepository } = await import('../whatsapp.repository');

const OWNER = '34600999000@s.whatsapp.net';

describe('WhatsappRepository.findChats', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // Breaks if the narrowing never reaches the API (every page the same), the
  // page answered past the end is not the one drawn, a bot's count is read
  // off another bot, or the reader's own row reads as not answered.
  it('asks for the narrowing and reads the page, where it sits and every count', async () => {
    sdk.findWhatsappChatRoutes.mockResolvedValueOnce(
      ok({
        data: [
          {
            chatId: OWNER,
            chatKind: 'direct',
            chatName: null,
            messageCount: 0,
            lastAt: null,
            grant: null,
            health: 'ok',
            isOwner: true,
          },
        ],
        meta: {
          total: 26,
          page: 2,
          limit: 25,
          totalPages: 2,
          facets: {
            tabCounts: { group: 3, person: 26 },
            byCounts: {
              all: 26,
              answered: 5,
              none: 21,
              default: 4,
              bots: [{ botId: 'b-1', count: 1 }],
            },
            count: 40,
            answeredCount: 9,
          },
        },
      }),
    );

    const page = await new WhatsappRepository().findChats('acc', {
      tab: 'person',
      by: 'all',
      q: '  marta  ',
      page: 9,
      limit: 25,
    });

    expect(sdk.findWhatsappChatRoutes.mock.calls[0]?.[0]).toEqual({
      path: { id: 'acc' },
      query: { tab: 'person', q: 'marta', page: 9, limit: 25 },
    });
    expect([page.total, page.page, page.pages, page.limit]).toEqual([26, 2, 2, 25]);
    expect(page.facets.tabCounts).toEqual({ group: 3, person: 26 });
    expect([page.facets.count, page.facets.answeredCount]).toEqual([40, 9]);
    expect([
      chatsLeftBy(page.facets, 'answered'),
      chatsLeftBy(page.facets, 'b-1'),
      chatsLeftBy(page.facets, 'b-2'),
    ]).toEqual([5, 1, 0]);
    const [owner] = page.rows;
    expect([owner?.isOwner, owner?.answer, owner?.phone]).toEqual([
      true,
      { kind: 'default' },
      '+34600999000',
    ]);
  });

  it('sends who answers when it is not everyone, and no tab for both kinds', async () => {
    sdk.findWhatsappChatRoutes.mockResolvedValueOnce(
      ok({
        data: [],
        meta: {
          total: 0,
          page: 1,
          limit: 100,
          totalPages: 0,
          facets: {
            tabCounts: { group: 0, person: 0 },
            byCounts: { all: 0, answered: 0, none: 0, default: 0, bots: [] },
            count: 0,
            answeredCount: 0,
          },
        },
      }),
    );
    const page = await new WhatsappRepository().findChats('acc', {
      by: 'b-1',
      q: '',
      page: 1,
      limit: 100,
    });
    expect(sdk.findWhatsappChatRoutes.mock.calls[0]?.[0]?.query).toEqual({
      by: 'b-1',
      page: 1,
      limit: 100,
    });
    // No chats is still one page, so the pager never says "page 1 of 0".
    expect(page.pages).toBe(1);
  });
});
