import { describe, expect, it } from 'vitest';
import {
  allowWhatsappChatSchema,
  linkWhatsappSchema,
  routeWhatsappChatsSchema,
  WHATSAPP_JID_MAX,
  WHATSAPP_LABEL_MAX,
} from '../whatsapp.schema.js';
import { heldAt, letters, limitsHeldBy, refusedAt } from './refused-at.spec-support.js';

describe('routeWhatsappChatsSchema', () => {
  const chatIds = ['34600111222@s.whatsapp.net'];
  const botId = '5b0f7a56-0b9e-4a52-9d0c-1f6f5a2f3c11';

  it('names a bot when a bot answers', () => {
    expect(refusedAt(routeWhatsappChatsSchema, { chatIds, route: 'bot', botId })).toEqual([]);
    expect(refusedAt(routeWhatsappChatsSchema, { chatIds, route: 'bot' })).toEqual(['botId']);
  });

  it.each(['none', 'default'])('names none when the route is %s', (route) => {
    expect(refusedAt(routeWhatsappChatsSchema, { chatIds, route })).toEqual([]);
    expect(refusedAt(routeWhatsappChatsSchema, { chatIds, route, botId })).toEqual(['botId']);
  });
});

it('holds a number’s label, and the chats named to it, to their lengths', () => {
  expect(
    limitsHeldBy(linkWhatsappSchema, (over) => ({
      hostId: '5b0f7a56-0b9e-4a52-9d0c-1f6f5a2f3c11',
      label: letters(WHATSAPP_LABEL_MAX + over),
    })),
  ).toEqual(heldAt('label'));
  expect(
    limitsHeldBy(routeWhatsappChatsSchema, (over) => ({
      chatIds: [letters(WHATSAPP_JID_MAX + over)],
      route: 'none',
    })),
  ).toEqual(heldAt('chatIds.0'));
  expect(limitsHeldBy(allowWhatsappChatSchema, (over) => ({ chat: letters(200 + over) }))).toEqual(
    heldAt('chat'),
  );
});
