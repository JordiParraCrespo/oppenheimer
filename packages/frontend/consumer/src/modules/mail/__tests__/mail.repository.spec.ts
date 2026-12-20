import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The mail repository reads the scheduled mail a page at a time: it maps the
 * page's rows and keeps the cursor of the next, and asks for the page after
 * a cursor when handed one. The walk itself is the API's
 * (`mail.integration.spec.ts`); the console's Load later sends is
 * `scheduled-mail.queries.spec.tsx`.
 */

const sdk = vi.hoisted(() => ({ findScheduledMail: vi.fn() }));

vi.mock('@oppenheimer/api-client', () => ({ heyApiSdk: sdk }));

function ok(data: unknown) {
  return { data, error: undefined, response: new Response(null, { status: 200 }) };
}

const { MailRepository } = await import('../mail.repository');

describe('MailRepository', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // What breaks this: the page's cursor dropped, so the list ends at its
  // first page, or the next page asked for without the cursor it was handed.
  it('maps a page of scheduled sends, keeping the next page’s cursor, and asks after a cursor', async () => {
    sdk.findScheduledMail.mockResolvedValue(
      ok({
        meta: { limit: 50, nextCursor: 'later' },
        data: [
          {
            id: 's1',
            accountEmail: 'ana@gmail.test',
            recipients: ['bo@client.test'],
            subject: 'Invoice 42',
            scheduledFor: '2027-01-01T09:00:00.000Z',
            botId: null,
          },
        ],
      }),
    );
    const repository = new MailRepository();

    const page = await repository.findScheduled();

    expect(page.nextCursor).toBe('later');
    expect(page.sends.map((send) => [send.subject, send.scheduledFor])).toEqual([
      ['Invoice 42', new Date('2027-01-01T09:00:00.000Z')],
    ]);
    expect(sdk.findScheduledMail).toHaveBeenLastCalledWith({ query: {} });

    await repository.findScheduled('later');
    expect(sdk.findScheduledMail).toHaveBeenLastCalledWith({ query: { cursor: 'later' } });
  });
});
