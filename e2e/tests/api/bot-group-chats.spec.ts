import { expect, test } from '@playwright/test';
import { expectProblemDocument, signedUpContext } from '../../support/auth';

/**
 * A group chat through the deployed API and its worker: a room of two bots,
 * a line of the person's, and the room answering it one member at a time,
 * in the room's order, until it comes to rest. Each member's line is its
 * answer, or, when its model cannot answer (a placeholder key), the line
 * saying why: either way the room's whole path ran: queued, run, ended,
 * posted, and the next member queued. Whether a model answers or keeps out
 * is the `bot-room` eval; who is owed an answer is
 * `bot-group-chat.policy.spec.ts`.
 */

interface Line {
  id: string;
  author: 'owner' | 'bot';
  kind: 'message' | 'failure';
  botId: string | null;
  content: string;
  mentions: string[];
}

interface Lines {
  data: Line[];
  hasMore: boolean;
  workingBotIds: string[];
}

// Real models answer here, and a turn can take minutes.
test.describe.configure({ timeout: 900_000 });

test('a room answers a line one member at a time, then rests', async () => {
  const { api } = await signedUpContext('botroom');
  await api.put('/api/v1/model-providers/glm', { data: { apiKey: 'e2e-placeholder' } });
  const make = async (name: string) =>
    (
      (await (await api.post('/api/v1/bots', { data: { name, provider: 'glm' } })).json()) as {
        id: string;
      }
    ).id;
  const ada = await make('Ada');
  const bea = await make('Bea');

  await expectProblemDocument(
    await api.post('/api/v1/bot-group-chats', { data: { name: 'Solo', botIds: [ada] } }),
    { status: 400 },
  );
  const created = await api.post('/api/v1/bot-group-chats', {
    data: { name: 'Launch', botIds: [bea, ada] },
  });
  expect(created.status()).toBe(201);
  const room = (await created.json()) as { id: string; name: string; botIds: string[] };
  expect(room).toMatchObject({ name: 'Launch', botIds: [bea, ada] });

  // A mention of a bot outside the room is refused, and writes nothing.
  await expectProblemDocument(
    await api.post(`/api/v1/bot-group-chats/${room.id}/lines`, {
      data: { content: 'Hi @Cy', mentions: ['00000000-0000-4000-8000-000000000000'] },
    }),
    { status: 422, code: 'BOTS_055' },
  );

  // Both are named, so both answer (a member not named may keep out), one at
  // a time in the room's order: Bea, then Ada.
  const posted = await api.post(`/api/v1/bot-group-chats/${room.id}/lines`, {
    data: { content: '@Ada @Bea status?', mentions: [ada, bea] },
  });
  expect(posted.status()).toBe(201);
  const first = (await posted.json()) as Lines;
  expect(first.data.map((line) => line.author)).toEqual(['owner']);
  expect(first.workingBotIds).toEqual([bea]);
  // While Bea answers, the room is not deleted from under her.
  await expectProblemDocument(await api.delete(`/api/v1/bot-group-chats/${room.id}`), {
    status: 409,
    code: 'BOTS_056',
  });

  // A real model may name the other again, so the room can say more; what is
  // fixed is that it comes to rest, and how it began.
  let settled: Lines = first;
  await expect
    .poll(
      async () => {
        settled = (await (
          await api.get(`/api/v1/bot-group-chats/${room.id}/lines`)
        ).json()) as Lines;
        const spoke = new Set(settled.data.map((line) => line.botId));
        return spoke.has(ada) && spoke.has(bea) && settled.workingBotIds.length === 0;
      },
      { timeout: 720_000, intervals: [1000, 2000, 5000] },
    )
    .toBe(true);
  // Oldest first: the person, then Bea, then Ada.
  expect(settled.data.slice(0, 3).map((line) => [line.author, line.botId])).toEqual([
    ['owner', null],
    ['bot', bea],
    ['bot', ada],
  ]);
  for (const line of settled.data) expect(['message', 'failure']).toContain(line.kind);

  // The list puts it first; another account finds no such room.
  const listed = (await (await api.get('/api/v1/bot-group-chats')).json()) as {
    data: { id: string }[];
  };
  expect(listed.data.map((chat) => chat.id)).toEqual([room.id]);
  const stranger = await signedUpContext('botroomstranger');
  await expectProblemDocument(await stranger.api.get(`/api/v1/bot-group-chats/${room.id}`), {
    status: 404,
    code: 'BOTS_054',
  });
  await stranger.api.dispose();

  // Renamed, then deleted: its lines go with it.
  const renamed = await api.patch(`/api/v1/bot-group-chats/${room.id}`, {
    data: { name: 'Launch week' },
  });
  expect(((await renamed.json()) as { name: string }).name).toBe('Launch week');
  expect((await api.delete(`/api/v1/bot-group-chats/${room.id}`)).status()).toBe(204);
  await expectProblemDocument(await api.get(`/api/v1/bot-group-chats/${room.id}/lines`), {
    status: 404,
    code: 'BOTS_054',
  });
  await api.dispose();
});
