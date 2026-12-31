import { describe, expect, it } from 'vitest';
import { routeWhatsappChatsSchema } from '../whatsapp.schema.js';
import { refusedAt } from './refused-at.spec-support.js';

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
