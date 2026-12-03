import type { BotEntity } from '@oppenheimer/frontend-consumer';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BotGroupChatComposer } from '../sections/bot-group-chat-composer';

/**
 * Writing in a group chat. What breaks this: the `@` menu offering a bot
 * that is not in the room; a mention sent as a name instead of the member's
 * id, or one typed by hand left out; Enter while an IME composes sending
 * half a word; a refused send losing what was written, or writing it over
 * something new.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { name?: string }) =>
      options?.name === undefined ? key : `${key}:${options.name}`,
    i18n: { resolvedLanguage: 'en', language: 'en' },
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

vi.mock('@oppenheimer/frontend-core/react', () => ({
  useErrorMessage: () => (_error: unknown, fallback: string) => ({ message: fallback }),
}));

const state = vi.hoisted(() => ({
  mutate: vi.fn(),
  onError: undefined as undefined | ((error: Error, sent: { content: string }) => void),
}));

vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  usePostBotGroupChatLine: (options: { onError: typeof state.onError }) => {
    state.onError = options.onError;
    return { mutate: state.mutate, reset: vi.fn(), error: null, isPending: false };
  },
}));

function bot(id: string, name: string): BotEntity {
  return {
    id,
    name,
    description: '',
    initials: name.slice(0, 2).toUpperCase(),
    face: { color: 'mint', seed: id, parts: null },
  } as BotEntity;
}

const ADA = '00000000-0000-4000-8000-000000000001';
const CURIE = '00000000-0000-4000-8000-000000000002';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function composer() {
  render(
    <BotGroupChatComposer
      groupChatId="room-1"
      name="Launch"
      members={[bot(ADA, 'Ada'), bot(CURIE, 'Curie')]}
    />,
  );
  return screen.getByRole('textbox');
}

const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });

describe('BotGroupChatComposer', () => {
  it("offers only the room's members after an @, and sends a pick and a typed name as ids", () => {
    const field = composer();
    type(field, 'what do you think @c');
    const options = screen
      .getAllByRole('option')
      .map((option) => option.getAttribute('aria-label'));
    expect(options).toEqual(['bots.chat.mention.pick:Curie']);
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(state.mutate).not.toHaveBeenCalled();
    type(field, 'what do you think @Curie and @ada?');
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(state.mutate).toHaveBeenCalledWith({
      id: 'room-1',
      content: 'what do you think @Curie and @ada?',
      mentions: [ADA, CURIE],
    });
    expect((field as HTMLTextAreaElement).value).toBe('');
  });

  it('does not send on Enter while an IME is composing', () => {
    const field = composer();
    type(field, 'こんにちは');
    fireEvent.keyDown(field, { key: 'Enter', isComposing: true });
    expect(state.mutate).not.toHaveBeenCalled();
  });

  it('puts a refused line back in an empty field, and leaves a new draft alone', () => {
    const field = composer() as HTMLTextAreaElement;
    type(field, 'hello room');
    fireEvent.keyDown(field, { key: 'Enter' });
    act(() => state.onError?.(new Error('refused'), { content: 'hello room' }));
    expect(field.value).toBe('hello room');
    type(field, 'something else');
    act(() => state.onError?.(new Error('refused'), { content: 'hello room' }));
    expect(field.value).toBe('something else');
  });
});
