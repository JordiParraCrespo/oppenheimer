import { botEntity } from '@oppenheimer/frontend-consumer/testing';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { BotChatFace } from '../screens/bot-chat/bot-chat-pane/bot-chat-face';

const online = vi.hoisted(() => ({ value: true as boolean }));
const doing = vi.hoisted(() => ({ working: false, waiting: false }));

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useBotWorking: () => doing.working,
  useBotWaitingOnYou: () => doing.waiting,
  useHostPresence: ({ select }: { select: (hosts: unknown[]) => unknown }) => ({
    data: select([{ id: 'h1', online: online.value }]),
  }),
}));

afterEach(() => {
  cleanup();
  online.value = true;
  Object.assign(doing, { working: false, waiting: false });
});

/**
 * The face over the chat is the one way to the bot's panel. What breaks this:
 * a press that asks for what already shows, a panel said to be closed while it
 * is open, or a state only the colour of a dot tells.
 */
it.each([
  [true, 'bots.chat.panel.hide'],
  [false, 'bots.chat.panel.show'],
])('switches a panel whose shown is %s', (panelShown, title) => {
  online.value = false;
  const onPanelShownChange = vi.fn();
  render(
    <BotChatFace
      bot={botEntity({ name: 'Juno', homeHostId: 'h1' })}
      panelShown={panelShown}
      onPanelShownChange={onPanelShownChange}
    />,
  );
  const face = screen.getByRole('button', { name: /Juno/ });
  expect(face.getAttribute('aria-expanded')).toBe(String(panelShown));
  expect(face.title).toBe(title);
  expect(face.textContent).toContain('bots.chat.panel.state.offline');
  fireEvent.click(face);
  expect(onPanelShownChange).toHaveBeenCalledExactlyOnceWith(!panelShown);
});

it('says nothing of a computer for a bot that has none', () => {
  render(
    <BotChatFace
      bot={botEntity({ name: 'Juno', homeHostId: null })}
      panelShown
      onPanelShownChange={() => undefined}
    />,
  );
  expect(screen.getByRole('button', { name: 'Juno' })).toBeTruthy();
});

it.each([
  { state: 'at rest', set: () => undefined, mood: 'idle' },
  { state: 'at work', set: () => Object.assign(doing, { working: true }), mood: 'working' },
  { state: 'waiting on you', set: () => Object.assign(doing, { waiting: true }), mood: 'needs' },
  { state: 'offline', set: () => Object.assign(online, { value: false }), mood: 'asleep' },
])('acts out a bot $state', ({ set, mood }) => {
  set();
  render(
    <BotChatFace
      // Curie (lilac): a character with a clip for every mood.
      bot={botEntity({ homeHostId: 'h1', avatarColor: 'lilac' })}
      panelShown
      onPanelShownChange={() => undefined}
    />,
  );
  expect(document.querySelector('[data-slot="mascot"]')?.getAttribute('data-mood')).toBe(mood);
});
