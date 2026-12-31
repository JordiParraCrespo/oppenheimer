import { BotMemoryFactEntity } from '@oppenheimer/frontend-consumer';
import { botEntity } from '@oppenheimer/frontend-consumer/testing';
import { activeAccountStore } from '@oppenheimer/frontend-core';
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import {
  BOT_MEMORY_FACT_MAX,
  type BotMemoryTier,
  type SaveBotMemoryDto,
} from '@oppenheimer/shared/schemas/bot';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Suspense } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kernelResolving } from '../../__tests__/support/kernel';
import { BotFileEditor } from '../screens/bot-chat/bot-chat-pane/bot-file-editor/bot-file-editor';
import { memoryDrafts } from '../screens/bot-chat/bot-chat-pane/lib/memory-draft';

/**
 * The memory typed as one document over facts that are stored apart. What
 * breaks this: a line lost when a save fails or the bot learns meanwhile, a
 * save that touches facts nobody changed, a fact of another bot written here,
 * or a caret that is not in the line that was just made.
 */

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({
    t: (key: string, { count }: { count?: number } = {}) =>
      count === undefined ? key : `${key} ${count}`,
    i18n: { resolvedLanguage: 'en' },
  }),
}));

// jsdom lays nothing out: every line is one row.
Range.prototype.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;

activeAccountStore.setState({ accountId: 'account-1' });

const DAY = new Date('2026-12-30T09:00:00Z');
const LATER = new Date('2026-12-31T09:00:00Z');
const fact = (id: string, content: string, tier: BotMemoryTier = 'profile', at = DAY) =>
  new BotMemoryFactEntity(id, content, 'bot', tier, 'bot', 'bot-1', DAY, at);

let facts: BotMemoryFactEntity[];
let refuse: (() => Error) | null;
let answers: Promise<void> | null;
const saved = vi.fn<(save: SaveBotMemoryDto) => void>();
const updated = vi.fn();
const tidied = vi.fn();
const bot = botEntity({ id: 'bot-1', name: 'Juno', learnAutomatically: true });
const bots = {
  findById: async () => bot,
  findMemory: async () => facts,
  findDream: async () => ({ latest: null, pending: false }),
  requestDream: async (id: string) => tidied(id),
  update: async (id: string, input: unknown) => {
    updated(id, input);
    return bot;
  },
  saveMemory: async (_id: string, save: SaveBotMemoryDto) => {
    saved(save);
    await answers;
    if (refuse) throw refuse();
    // As the API answers it: newest first by when a fact was made, which an edit does not move.
    const after = facts
      .filter(({ id }) => !save.removed.some((line) => line.id === id))
      .map((each) => {
        const line = save.changed.find(({ id }) => id === each.id);
        return line ? fact(line.id, line.content, line.tier, LATER) : each;
      });
    facts = [...save.added.map((line) => fact(line.id, line.content, line.tier, LATER)), ...after];
    return facts;
  },
};
const app = kernelResolving((token) =>
  token === 'BotsRepository' ? bots : { capture: () => undefined },
);

let queryClient: QueryClient;
const open = async () => {
  render(
    <QueryClientProvider client={queryClient}>
      <OppenheimerProvider app={app}>
        <Suspense>
          <BotFileEditor
            botId="bot-1"
            botName="Juno"
            file="memory"
            full={false}
            onFullChange={() => undefined}
            onFileChange={() => undefined}
            onClose={() => undefined}
          />
        </Suspense>
      </OppenheimerProvider>
    </QueryClientProvider>,
  );
  await screen.findByText('bots.chat.file.about.memory');
};
const lines = () => screen.queryAllByRole<HTMLTextAreaElement>('textbox');
const texts = () => lines().map((line) => line.value);
const line = (content: string) => {
  const found = lines().find((each) => each.value === content);
  if (!found) throw new Error(`no line says "${content}": ${texts().join(' | ')}`);
  return found;
};
const caret = (content: string, from: number, to = from) => {
  const at = line(content);
  act(() => at.focus());
  at.setSelectionRange(from, to);
  return at;
};
const type = (content: string, next: string) =>
  fireEvent.change(line(content), { target: { value: next } });
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>('button', { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
const SAVE = 'bots.chat.file.save';
const UNSAVED = 'bots.settings.instructions.unsaved';
const ADD = 'bots.chat.file.memory.add';
const conflict = () => Object.assign(new Error('conflict'), { code: 'BOTS_057', status: 409 });
const idsOf = (save?: SaveBotMemoryDto) => ({
  changed: save?.changed.map(({ id }) => id),
  added: save?.added.map(({ content }) => content),
  removed: save?.removed.map(({ id }) => id),
});

beforeEach(() => {
  memoryDrafts.write('bot-1', '');
  facts = [
    fact('a', 'Likes tea'),
    fact('b', 'Ships on Fridays'),
    fact('c', 'Fixed the pager', 'log'),
  ];
  refuse = null;
  answers = null;
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
});

afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.clearAllMocks();
});

describe('BotMemoryEditor', () => {
  it('is one document: the facts in their two parts, with who wrote each', async () => {
    await open();
    expect(texts()).toEqual(['Likes tea', 'Ships on Fridays', 'Fixed the pager']);
    expect(screen.getByText('bots.chat.file.memory.saved 3')).toBeTruthy();
    expect(screen.getAllByText(/^bots\.settings\.memory\.learnedBy/)).toHaveLength(3);
    expect(button(SAVE).disabled).toBe(true);
  });

  it('saves the lines that were touched and no other, and moves none', async () => {
    await open();
    type('Ships on Fridays', 'Ships on Mondays');
    expect(screen.getByText('bots.settings.memory.editedByYou')).toBeTruthy();
    caret('Likes tea', 9);
    fireEvent.keyDown(line('Likes tea'), { key: 'Enter' });
    expect(document.activeElement).toBe(line(''));
    type('', 'And coffee');
    type('Fixed the pager', '');
    expect(screen.getByText('bots.chat.file.memory.forgotten')).toBeTruthy();
    press(SAVE);
    await waitFor(() => expect(screen.getByText('bots.chat.file.memory.saved 3')).toBeTruthy());
    expect(idsOf(saved.mock.calls[0]?.[0])).toEqual({
      changed: ['b'],
      added: ['And coffee'],
      removed: ['c'],
    });
    expect(texts()).toEqual(['Likes tea', 'And coffee', 'Ships on Mondays']);
    expect(memoryDrafts.read('bot-1')).toBe('');
  });

  it('splits a line at the caret, and joins it to the one before again', async () => {
    await open();
    caret('Likes tea', 6);
    fireEvent.keyDown(line('Likes tea'), { key: 'Enter' });
    expect(texts().slice(0, 3)).toEqual(['Likes ', 'tea', 'Ships on Fridays']);
    expect(document.activeElement).toBe(line('tea'));
    caret('tea', 0);
    fireEvent.keyDown(line('tea'), { key: 'Backspace' });
    expect(texts()[0]).toBe('Likes tea');
    expect(line('Likes tea').selectionStart).toBe(6);
    expect(screen.queryByText(UNSAVED)).toBeNull();
  });

  it('makes room above a line for Enter at its start, and none twice', async () => {
    await open();
    caret('Ships on Fridays', 0);
    fireEvent.keyDown(line('Ships on Fridays'), { key: 'Enter' });
    expect(texts().slice(0, 3)).toEqual(['Likes tea', '', 'Ships on Fridays']);
    fireEvent.keyDown(line(''), { key: 'Enter' });
    expect(texts()).toHaveLength(4);
    // Left empty, it goes.
    act(() => line('Likes tea').focus());
    expect(texts()).toEqual(['Likes tea', 'Ships on Fridays', 'Fixed the pager']);
  });

  it('goes from line to line with the arrows, over both parts', async () => {
    await open();
    caret('Ships on Fridays', 16);
    fireEvent.keyDown(line('Ships on Fridays'), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(line('Fixed the pager'));
    fireEvent.keyDown(line('Fixed the pager'), { key: 'ArrowUp' });
    expect(document.activeElement).toBe(line('Ships on Fridays'));
    caret('Ships on Fridays', 0);
    fireEvent.keyDown(line('Ships on Fridays'), { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(line('Likes tea'));
    expect(line('Likes tea').selectionStart).toBe(9);
  });

  it('leaves the keys alone while a word is being composed', async () => {
    await open();
    caret('Likes tea', 9);
    fireEvent.keyDown(line('Likes tea'), { key: 'Enter', isComposing: true });
    expect(texts()).toHaveLength(3);
  });

  it('makes a fact of each pasted line', async () => {
    await open();
    caret('Likes tea', 6, 9);
    fireEvent.paste(line('Likes tea'), {
      clipboardData: { getData: () => '- coffee\n- Reads at night\n' },
    });
    expect(texts().slice(0, 3)).toEqual(['Likes coffee', 'Reads at night', 'Ships on Fridays']);
  });

  it('takes back a word at a time, and a discard too', async () => {
    await open();
    type('Likes tea', 'Likes tea a');
    type('Likes tea a', 'Likes tea al');
    type('Likes tea al', 'Likes tea al dente');
    fireEvent.keyDown(line('Likes tea al dente'), { key: 'z', metaKey: true });
    expect(texts()[0]).toBe('Likes tea al');
    fireEvent.keyDown(line('Likes tea al'), { key: 'z', metaKey: true });
    expect(texts()[0]).toBe('Likes tea');
    fireEvent.keyDown(line('Likes tea'), { key: 'z', metaKey: true, shiftKey: true });
    expect(texts()[0]).toBe('Likes tea al');
    press('bots.chat.file.more');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'bots.chat.file.discard' }));
    expect(texts()[0]).toBe('Likes tea');
    fireEvent.keyDown(line('Likes tea'), { key: 'z', ctrlKey: true });
    expect(texts()[0]).toBe('Likes tea al');
  });

  it('keeps what was typed when the editor closes, and what the bot learns meanwhile', async () => {
    await open();
    type('Likes tea', 'Likes green tea');
    cleanup();
    facts = [fact('d', 'Has a cat'), ...facts];
    await act(() => queryClient.invalidateQueries());
    await open();
    await waitFor(() =>
      expect(texts()).toEqual([
        'Has a cat',
        'Likes green tea',
        'Ships on Fridays',
        'Fixed the pager',
      ]),
    );
    expect(screen.getByText(UNSAVED)).toBeTruthy();
  });

  it('sends one save for two presses, and keeps what is typed while it is on its way', async () => {
    let answer = () => {};
    answers = new Promise((resolve) => {
      answer = resolve;
    });
    await open();
    type('Likes tea', 'Likes green tea');
    fireEvent.keyDown(line('Likes green tea'), { key: 's', metaKey: true });
    fireEvent.keyDown(line('Likes green tea'), { key: 's', metaKey: true });
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    type('Likes green tea', 'Likes green tea a lot');
    await act(async () => answer());
    await waitFor(() => expect(button(SAVE).disabled).toBe(false));
    expect(texts()[0]).toBe('Likes green tea a lot');
    press(SAVE);
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(2));
    expect(saved.mock.calls[1]?.[0].changed[0]?.seenAt).toBe(LATER.toISOString());
  });

  it('says that a save failed, and keeps the lines', async () => {
    refuse = () => Object.assign(new Error('down'), { status: 500 });
    await open();
    type('Likes tea', 'Likes green tea');
    press(SAVE);
    expect((await screen.findByRole('alert')).textContent).toContain(
      'bots.chat.file.memory.saveFailed',
    );
    expect(texts()[0]).toBe('Likes green tea');
    expect(button(SAVE).disabled).toBe(false);
  });

  describe('when the bot changed the same fact meanwhile', () => {
    const refused = async () => {
      await open();
      type('Likes tea', 'Likes green tea');
      type('Ships on Fridays', 'Ships on Mondays');
      facts = [fact('a', 'Likes black tea', 'profile', LATER), ...facts.slice(1)];
      refuse = conflict;
      press(SAVE);
      await screen.findByText('bots.chat.file.memory.conflict 1');
      refuse = null;
    };

    it('saves the person’s words over the bot’s when they stand by them', async () => {
      await refused();
      expect(texts()[0]).toBe('Likes green tea');
      press('bots.chat.file.memory.keepMine');
      await waitFor(() => expect(saved).toHaveBeenCalledTimes(2));
      expect(saved.mock.calls[1]?.[0].changed).toContainEqual({
        id: 'a',
        content: 'Likes green tea',
        tier: 'profile',
        seenAt: LATER.toISOString(),
      });
      await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    });

    it('takes the bot’s words, and keeps the other lines to save', async () => {
      await refused();
      press('bots.chat.file.memory.takeNew');
      expect(screen.queryByRole('alert')).toBeNull();
      expect(texts().slice(0, 2)).toEqual(['Likes black tea', 'Ships on Mondays']);
      press(SAVE);
      await waitFor(() => expect(saved).toHaveBeenCalledTimes(2));
      expect(idsOf(saved.mock.calls[1]?.[0]).changed).toEqual(['b']);
    });
  });

  it('refuses a line that is too long, and says by how much', async () => {
    await open();
    type('Likes tea', 'x'.repeat(BOT_MEMORY_FACT_MAX + 2));
    expect(screen.getByText('bots.chat.file.memory.tooLong 2')).toBeTruthy();
    expect(button(SAVE).disabled).toBe(true);
    fireEvent.keyDown(lines()[0] as HTMLElement, { key: 's', metaKey: true });
    expect(saved).not.toHaveBeenCalled();
  });

  it('reads another bot’s fact without a way to write it', async () => {
    facts = [
      new BotMemoryFactEntity('s', 'Lives in Lugo', 'user', 'profile', 'person', 'bot-2', DAY, DAY),
      ...facts,
    ];
    await open();
    expect(line('Lives in Lugo').readOnly).toBe(true);
    caret('Likes tea', 0);
    fireEvent.keyDown(line('Likes tea'), { key: 'Backspace' });
    expect(texts().slice(0, 2)).toEqual(['Lives in Lugo', 'Likes tea']);
  });

  it('moves the line the caret is in to the other part', async () => {
    await open();
    expect(button('bots.chat.file.memory.part.log').disabled).toBe(true);
    caret('Likes tea', 3);
    press('bots.chat.file.memory.part.log');
    expect(texts()).toEqual(['Ships on Fridays', 'Likes tea', 'Fixed the pager']);
    expect(document.activeElement).toBe(line('Likes tea'));
    expect(line('Likes tea').selectionStart).toBe(3);
  });

  it('has a first line to write in for a bot that remembers nothing', async () => {
    facts = [];
    await open();
    expect(screen.getByText('bots.chat.file.memory.saved 0')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: ADD })[2] as HTMLElement);
    expect(document.activeElement).toBe(line(''));
    type('', 'Started today');
    press(SAVE);
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    expect(saved.mock.calls[0]?.[0].added[0]?.tier).toBe('log');
  });

  it('turns learning off, tidies, and asks before it forgets everything', async () => {
    await open();
    press('bots.chat.file.more');
    fireEvent.click(
      await screen.findByRole('menuitemcheckbox', { name: 'bots.settings.memory.learn' }),
    );
    await waitFor(() =>
      expect(updated).toHaveBeenCalledWith('bot-1', { learnAutomatically: false }),
    );
    if (!screen.queryByRole('menuitem', { name: 'bots.chat.file.memory.tidy' })) {
      press('bots.chat.file.more');
    }
    fireEvent.click(await screen.findByRole('menuitem', { name: 'bots.chat.file.memory.tidy' }));
    await waitFor(() => expect(tidied).toHaveBeenCalledWith('bot-1'));
    press('bots.chat.file.more');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'bots.chat.file.memory.clear' }));
    expect(await screen.findByRole('alertdialog')).toBeTruthy();
  });
});
