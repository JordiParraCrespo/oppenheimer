import { botEntity } from '@oppenheimer/frontend-consumer/testing';
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { BotHello } from '../bot-chat-body/bot-hello';

const online = vi.hoisted(() => ({ value: true }));

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useBotWorking: () => false,
  useBotWaitingOnYou: () => false,
  useHostPresence: ({ select }: { select: (hosts: unknown[]) => unknown }) => ({
    data: select([{ id: 'h1', online: online.value }]),
  }),
}));

afterEach(cleanup);

/**
 * The greeting's character acts out what the bot is up to. What breaks this:
 * the greeting drawing it with no mood, awake while the bot's host is off.
 */
it('greets asleep while the home host is offline', () => {
  online.value = false;
  // Curie (lilac): a character with a clip for every mood.
  render(<BotHello bot={botEntity({ homeHostId: 'h1', avatarColor: 'lilac' })} />);
  expect(document.querySelector('[data-slot="mascot"]')?.getAttribute('data-mood')).toBe('asleep');
});
