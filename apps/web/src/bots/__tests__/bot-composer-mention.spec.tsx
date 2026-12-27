import type { BotEntity } from '@oppenheimer/frontend-consumer';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BotComposer } from '../bot-composer/bot-composer';
import { botDraft, setBotDraft } from '../lib/bot-drafts';

/**
 * Tagging another bot from the composer. What breaks this: the menu staying
 * shut while an `@` is typed, or opening inside an email address; the bot
 * being written to offered as one to tag; Enter sending a half-typed `@xr`
 * instead of picking the bot it names; the pick dropping what was written
 * before the `@`; the bots read before an `@` asks for them; a bot that
 * shares its name with another picked as the name alone, or a `$` in a
 * name read as a replacement pattern; Enter on a control in the box other
 * than the field (the recorder's Stop) taken by the menu.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { name?: string }) =>
      options?.name === undefined ? key : `${key}:${options.name}`,
    i18n: { resolvedLanguage: 'en', language: 'en' },
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => vi.fn() }));

vi.mock('@oppenheimer/frontend-core/react', async (original) => ({
  ...(await original<typeof import('@oppenheimer/frontend-core/react')>()),
  useErrorMessage: () => (_error: unknown, fallback: string) => ({ message: fallback }),
}));

function bot(id: string, name: string, description = ''): BotEntity {
  return {
    id,
    name,
    description,
    initials: name.slice(0, 2).toUpperCase(),
    face: { color: 'mint', seed: id, parts: null },
  } as BotEntity;
}

const state = vi.hoisted(() => ({
  send: vi.fn(),
  read: vi.fn(),
  bots: [] as BotEntity[],
  /** How many match in all; the page holds `bots` of them. */
  total: null as number | null,
}));

vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useBotOptions: (_term: string, options: { enabled: boolean }) => {
    state.read(options.enabled);
    const total = state.total ?? state.bots.length;
    return { data: options.enabled ? { items: state.bots, total } : undefined };
  },
  useBotActiveTurn: () => null,
  useBotGoal: () => ({ data: null }),
  useBotLoop: () => ({ data: null }),
  useBotSuggestion: () => null,
  useBotWaitingMessages: () => [],
  useBotSentTexts: () => [],
  useModelProviders: () => ({ data: true }),
  useSendBotMessage: () => ({ mutate: state.send, reset: vi.fn(), error: null, isPending: false }),
  useUploadBotImage: () => ({ mutateAsync: vi.fn() }),
  useCancelBotTurn: () => ({ mutate: vi.fn(), reset: vi.fn(), error: null, isPending: false }),
  useClearBotLoop: () => ({ mutate: vi.fn(), reset: vi.fn(), error: null, isPending: false }),
  useClearBotGoal: () => ({ mutate: vi.fn(), reset: vi.fn(), error: null, isPending: false }),
  useResumeBotGoal: () => ({ mutate: vi.fn(), reset: vi.fn(), error: null, isPending: false }),
  useVoiceDictation: () => ({ available: false, transcribe: async () => null }),
  useBotSlashCommands: () => ({ data: undefined }),
}));

beforeEach(() => {
  setBotDraft('b1', '');
  state.total = null;
  state.bots = [
    bot('b1', 'Peersyst'),
    bot('b2', 'XRPL EVM Manager', 'Runs the XRPL EVM sidechain.'),
    bot('b3', 'Release Captain'),
    bot('b4', 'Evm Auditor'),
  ];
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function composer() {
  render(
    <BotComposer
      botId="b1"
      name="Peersyst"
      provider="anthropic"
      model={null}
      tools={null}
      engine={null}
    />,
  );
  return screen.getByRole('textbox');
}

const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const names = () =>
  screen.queryAllByRole('option').map((option) => option.getAttribute('aria-label'));

describe('BotComposer’s @ menu', () => {
  it('opens on an @, listing the other bots, and reads none before', () => {
    const field = composer();
    expect(state.read).toHaveBeenLastCalledWith(false);
    type(field, 'check the message from @');
    expect(state.read).toHaveBeenLastCalledWith(true);
    expect(screen.getByRole('listbox', { name: 'bots.chat.mention.menu' })).toBeTruthy();
    expect(names()).toEqual([
      'bots.chat.mention.pick:XRPL EVM Manager',
      'bots.chat.mention.pick:Release Captain',
      'bots.chat.mention.pick:Evm Auditor',
    ]);
  });

  it('narrows as the name is typed, a name that starts with it first, and stays shut in an email', () => {
    const field = composer();
    type(field, '@evm');
    expect(names()).toEqual([
      'bots.chat.mention.pick:Evm Auditor',
      'bots.chat.mention.pick:XRPL EVM Manager',
    ]);
    type(field, 'write to me@xr');
    expect(screen.queryByRole('listbox')).toBeNull();
    type(field, '@nobody');
    expect(screen.queryByRole('listbox')).toBeNull();
    type(field, '@XRPL EVM Manager ');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('picks the highlighted bot on Enter instead of sending, keeping what came before', () => {
    const field = composer();
    type(field, 'check the message from @xr');
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(state.send).not.toHaveBeenCalled();
    expect(botDraft('b1')).toBe('check the message from @XRPL EVM Manager ');
  });

  it('moves the highlight with the arrows and picks on a click', () => {
    const field = composer();
    type(field, '@');
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    expect(screen.getAllByRole('option')[1]?.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(field, { key: 'Tab' });
    expect(botDraft('b1')).toBe('@Release Captain ');
    type(field, 'ask @');
    fireEvent.click(screen.getByRole('option', { name: 'bots.chat.mention.pick:Evm Auditor' }));
    expect(botDraft('b1')).toBe('ask @Evm Auditor ');
  });

  it('closes on Escape, so Enter then sends what was typed', () => {
    const field = composer();
    type(field, 'hello @re');
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(state.send).toHaveBeenCalledOnce();
  });

  it('writes the picked bot’s id when another bot shares its name, and a $ in a name as itself', () => {
    state.bots = [...state.bots, bot('b5', 'Evm Auditor'), bot('b6', 'Cash $& $$')];
    const field = composer();
    type(field, 'ask @');
    const [, second] = screen.getAllByRole('option', {
      name: 'bots.chat.mention.pick:Evm Auditor',
    });
    if (second) fireEvent.click(second);
    expect(botDraft('b1')).toBe('ask @Evm Auditor (bot b5) ');
    type(field, 'pay @cash');
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(botDraft('b1')).toBe('pay @Cash $& $$ ');
  });

  // The menu reads the first page of matches: a namesake past it is not on
  // the page, which then proves nothing, and the pick wrote the name alone.
  it('writes the id when the page left matches out, as a namesake may be among them', () => {
    state.total = 40;
    const field = composer();
    type(field, 'ask @rel');
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(botDraft('b1')).toBe('ask @Release Captain (bot b3) ');
  });

  it('leaves keys on the box’s other controls to them while the menu is open', () => {
    const field = composer();
    type(field, 'ask @');
    fireEvent.keyDown(screen.getByRole('button', { name: 'bots.chat.images.attach' }), {
      key: 'Enter',
    });
    expect(botDraft('b1')).toBe('ask @');
    expect(screen.getByRole('listbox')).toBeTruthy();
  });
});
