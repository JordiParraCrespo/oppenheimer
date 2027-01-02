import { BotMemoryFactEntity } from '@oppenheimer/frontend-consumer';
import { botEntity } from '@oppenheimer/frontend-consumer/testing';
import { activeAccountStore } from '@oppenheimer/frontend-core';
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { linesInPlace } from '@oppenheimer/shared/bots';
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
    t: (key: string, { count, content }: { count?: number; content?: string } = {}) =>
      [key, count, content].filter((part) => part !== undefined).join(' '),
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
let reads: Promise<void> | null;
let readFails: boolean;
const saved = vi.fn<(save: SaveBotMemoryDto) => void>();
const updated = vi.fn();
const tidied = vi.fn();
const undone = vi.fn();
let undoFails: boolean;
let dream: { latest: { undoneAt: Date | null } | null; pending: boolean } | null;
const bot = botEntity({ id: 'bot-1', name: 'Juno', learnAutomatically: true });
const bots = {
  findSkills: async () => [],
  findById: async () => bot,
  findMemory: async () => {
    await reads;
    if (readFails) throw down();
    return facts;
  },
  findDream: async () => {
    if (!dream) throw down();
    return dream;
  },
  requestDream: async (id: string) => tidied(id),
  update: async (id: string, input: unknown) => {
    updated(id, input);
    return bot;
  },
  saveMemory: async (_id: string, save: SaveBotMemoryDto) => {
    saved(save);
    await answers;
    if (refuse) throw refuse();
    const after = facts
      .filter(({ id }) => !save.removed.some((line) => line.id === id))
      .map((each) => {
        const line = save.changed.find(({ id }) => id === each.id);
        return line ? fact(line.id, line.content, line.tier, LATER) : each;
      });
    const added = save.added.map((line) => fact(line.id, line.content, line.tier, LATER));
    // As the API keeps them: each line where the save put it.
    facts = linesInPlace(
      [...added, ...after],
      [...save.changed, ...save.added].flatMap(({ id, after: under }) =>
        under === undefined ? [] : { id, after: under },
      ),
    );
    // Only what the save named, as the API does.
    const named = new Set([...save.changed, ...save.added].map(({ id }) => id));
    return facts.filter(({ id }) => named.has(id));
  },
  clearMemory: async () => {
    facts = [];
  },
  undoDream: async (id: string) => {
    undone(id);
    if (undoFails) throw down();
  },
};
const app = kernelResolving((token) =>
  token === 'BotsRepository' ? bots : { capture: () => undefined },
);

const down = () => Object.assign(new Error('down'), { status: 500 });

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
            onSkillAdded={() => undefined}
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

const item = async (name: string) => {
  press('bots.chat.file.more');
  return screen.findByRole('menuitem', { name });
};

beforeEach(() => {
  memoryDrafts.write('bot-1', '');
  facts = [
    fact('a', 'Likes tea'),
    fact('b', 'Ships on Fridays'),
    fact('c', 'Fixed the pager', 'log'),
  ];
  refuse = null;
  answers = null;
  reads = null;
  readFails = false;
  undoFails = false;
  dream = { latest: null, pending: false };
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

  it('keeps the fact a pasted list is put above', async () => {
    await open();
    caret('Ships on Fridays', 0);
    fireEvent.paste(line('Ships on Fridays'), {
      clipboardData: { getData: () => 'One\nTwo\n' },
    });
    expect(texts().slice(0, 4)).toEqual(['Likes tea', 'One', 'Two', 'Ships on Fridays']);
    press(SAVE);
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    expect(idsOf(saved.mock.calls[0]?.[0])).toEqual({
      changed: [],
      added: ['One', 'Two'],
      removed: [],
    });
    caret('Ships on Fridays', 0, 6);
    fireEvent.paste(line('Ships on Fridays'), { clipboardData: { getData: () => 'Three\n' } });
    expect(texts().slice(2, 5)).toEqual(['Two', 'Three', 'on Fridays']);
  });

  it('makes a fact of a line break a phone’s keyboard writes with no key for it', async () => {
    await open();
    caret('Likes tea', 9);
    type('Likes tea', 'Likes\n tea');
    expect(texts().slice(0, 2)).toEqual(['Likes', 'tea']);
    fireEvent.keyDown(line('Likes'), { key: 'z', ctrlKey: true });
    type('Likes tea', 'One\nTwo\nThree');
    expect(texts().slice(0, 3)).toEqual(['One', 'Two', 'Three']);
    fireEvent.keyDown(line('One'), { key: 'z', ctrlKey: true });
    type('Likes tea', 'One\nTwo\nLikes tea');
    fireEvent.keyDown(line('One'), { key: 'z', ctrlKey: true });
    type('Likes tea', 'Likes\n tea');
    // At its start the fact goes on being the one it was, as with the key.
    type('Ships on Fridays', '\nShips on Fridays');
    expect(texts()).toEqual(['Likes', 'tea', '', 'Ships on Fridays', 'Fixed the pager']);
    press(SAVE);
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    expect(idsOf(saved.mock.calls[0]?.[0])).toEqual({
      changed: ['a'],
      added: ['tea'],
      removed: [],
    });
  });

  it('leaves Backspace over a selection and Shift with an arrow to the field', async () => {
    await open();
    caret('Ships on Fridays', 0, 5);
    fireEvent.keyDown(line('Ships on Fridays'), { key: 'Backspace' });
    expect(texts()).toHaveLength(3);
    caret('Ships on Fridays', 0);
    fireEvent.keyDown(line('Ships on Fridays'), { key: 'ArrowUp', shiftKey: true });
    expect(document.activeElement).toBe(line('Ships on Fridays'));
  });

  it('has one stop for Tab, the line the caret was in', async () => {
    await open();
    const stops = () => lines().map((each) => each.tabIndex);
    expect(stops()).toEqual([0, -1, -1]);
    caret('Ships on Fridays', 0);
    expect(stops()).toEqual([-1, 0, -1]);
  });

  it('leaves a fact the one it was under lines a phone’s keyboard puts in front of it', async () => {
    await open();
    type('Likes tea', 'One\nTwo\nLikes tea');
    expect(texts().slice(0, 3)).toEqual(['One', 'Two', 'Likes tea']);
    press(SAVE);
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    expect(idsOf(saved.mock.calls[0]?.[0])).toEqual({
      changed: [],
      added: ['One', 'Two'],
      removed: [],
    });
  });

  it('keeps a fact of two rows one fact while it is typed in', async () => {
    facts = [fact('a', 'One\nTwo')];
    await open();
    type('One\nTwo', 'One\nTwo!');
    expect(texts()).toEqual(['One\nTwo!']);
  });

  it('takes a step back with the focus out of the lines, but not from another field', async () => {
    await open();
    type('Likes tea', 'Likes green tea');
    const elsewhere = document.body.appendChild(document.createElement('input'));
    fireEvent.keyDown(elsewhere, { key: 'z', ctrlKey: true });
    expect(texts()[0]).toBe('Likes green tea');
    elsewhere.remove();
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    expect(texts()[0]).toBe('Likes tea');
    const second = caret('Ships on Fridays', 0);
    type('Ships on Fridays', 'Ships on Mondays');
    act(() => second.blur());
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    expect(document.activeElement).toBe(second);
  });

  it('puts the caret on the line above when undo takes its line away', async () => {
    await open();
    caret('Ships on Fridays', 16);
    fireEvent.keyDown(line('Ships on Fridays'), { key: 'Enter' });
    fireEvent.keyDown(line(''), { key: 'z', ctrlKey: true });
    expect(texts()).toHaveLength(3);
    expect(document.activeElement).toBe(line('Ships on Fridays'));
  });

  it('has nothing to take back after a save, nor to redo after typing', async () => {
    await open();
    type('Likes tea', 'Likes green tea');
    fireEvent.keyDown(line('Likes green tea'), { key: 'z', ctrlKey: true });
    type('Likes tea', 'Likes black tea');
    fireEvent.keyDown(line('Likes black tea'), { key: 'y', ctrlKey: true });
    expect(texts()[0]).toBe('Likes black tea');
    press(SAVE);
    await waitFor(() => expect(button(SAVE).disabled).toBe(true));
    fireEvent.keyDown(line('Likes black tea'), { key: 'z', ctrlKey: true });
    expect(texts()[0]).toBe('Likes black tea');
  });

  it('settles a save whose editor closed meanwhile', async () => {
    let answer = () => {};
    answers = new Promise((resolve) => {
      answer = resolve;
    });
    await open();
    type('Likes tea', 'Likes green tea');
    press(SAVE);
    cleanup();
    await act(async () => answer());
    await waitFor(() => expect(memoryDrafts.read('bot-1')).toBe(''));
  });

  it('takes back a word at a time, and a discard too', async () => {
    await open();
    type('Likes tea', 'Likes tea a');
    type('Likes tea a', 'Likes tea al');
    type('Likes tea al', 'Likes tea al dente');
    fireEvent.keyDown(line('Likes tea al dente'), { key: 'z', ctrlKey: true });
    expect(texts()[0]).toBe('Likes tea al');
    fireEvent.keyDown(line('Likes tea al'), { key: 'z', ctrlKey: true });
    expect(texts()[0]).toBe('Likes tea');
    fireEvent.keyDown(line('Likes tea'), { key: 'Z', ctrlKey: true, shiftKey: true });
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
    fireEvent.keyDown(line('Likes green tea'), { key: 's', ctrlKey: true });
    fireEvent.keyDown(line('Likes green tea'), { key: 's', ctrlKey: true });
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
    refuse = down;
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
      expect(screen.getByText('bots.chat.file.memory.readsNow Likes black tea')).toBeTruthy();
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

    it('says which fact is gone, and adds the line again only when they stand by it', async () => {
      await open();
      type('Likes tea', 'Likes green tea');
      facts = facts.slice(1);
      refuse = conflict;
      press(SAVE);
      await screen.findByText('bots.chat.file.memory.gone');
      expect(saved.mock.calls[0]?.[0].added).toEqual([]);
      refuse = null;
      press('bots.chat.file.memory.keepMine');
      await waitFor(() => expect(saved).toHaveBeenCalledTimes(2));
      expect(idsOf(saved.mock.calls[1]?.[0])).toEqual({
        changed: [],
        added: ['Likes green tea'],
        removed: [],
      });
    });

    it('asks again when the fact changed once more since it was shown', async () => {
      await refused();
      facts = [
        fact('a', 'Likes no tea', 'profile', new Date('2027-01-01T09:00:00Z')),
        ...facts.slice(1),
      ];
      press('bots.chat.file.memory.keepMine');
      await screen.findByText('bots.chat.file.memory.readsNow Likes no tea');
      expect(saved).toHaveBeenCalledTimes(1);
      press('bots.chat.file.memory.keepMine');
      await waitFor(() => expect(saved).toHaveBeenCalledTimes(2));
    });

    const remove = (content: string) => {
      type(content, '');
      caret('', 0);
      fireEvent.keyDown(line(''), { key: 'Backspace' });
    };

    it('says it when the fact is gone since it was shown', async () => {
      await refused();
      facts = facts.slice(1);
      press('bots.chat.file.memory.keepMine');
      await screen.findByText('bots.chat.file.memory.gone');
      expect(saved).toHaveBeenCalledTimes(1);
    });

    it('keeps what is typed while the facts are read again, and waits for them', async () => {
      await refused();
      let read = () => {};
      reads = new Promise((resolve) => {
        read = resolve;
      });
      press('bots.chat.file.memory.keepMine');
      expect(button('bots.settings.instructions.saving').disabled).toBe(true);
      expect(button('bots.chat.file.memory.takeNew').disabled).toBe(true);
      // Another save now would go out over what is being answered.
      expect(button(SAVE).disabled).toBe(true);
      fireEvent.keyDown(line('Likes green tea'), { key: 's', ctrlKey: true });
      type('Fixed the pager', 'Fixed the pager twice');
      await act(async () => read());
      await waitFor(() => expect(saved).toHaveBeenCalledTimes(2));
      expect(saved.mock.calls[1]?.[0].changed.map(({ content }) => content)).toContain(
        'Fixed the pager twice',
      );
    });

    it('settles nothing while the facts cannot be read', async () => {
      await refused();
      readFails = true;
      for (const answer of ['takeNew', 'keepMine']) {
        press(`bots.chat.file.memory.${answer}`);
        await waitFor(() => expect(button('bots.chat.file.memory.keepMine').disabled).toBe(false));
      }
      expect(texts().slice(0, 2)).toEqual(['Likes green tea', 'Ships on Mondays']);
      expect(screen.getByText('bots.chat.file.memory.conflict 1')).toBeTruthy();
      expect(saved).toHaveBeenCalledTimes(1);
    });

    it('is not answered with words that are too long to save', async () => {
      await refused();
      type('Likes green tea', 'x'.repeat(BOT_MEMORY_FACT_MAX + 1));
      expect(button('bots.chat.file.memory.keepMine').disabled).toBe(true);
      press('bots.chat.file.memory.takeNew');
      await waitFor(() => expect(texts()[0]).toBe('Likes black tea'));
    });

    it('says so before the facts could be read again, and marks the line once they are', async () => {
      await open();
      type('Likes tea', 'Likes green tea');
      type('Ships on Fridays', 'Ships on Mondays');
      facts = [fact('a', 'Likes black tea', 'profile', LATER), ...facts.slice(1)];
      refuse = conflict;
      readFails = true;
      press(SAVE);
      await screen.findByText('bots.chat.file.memory.conflict 0');
      readFails = false;
      await act(() => queryClient.invalidateQueries());
      await screen.findByText('bots.chat.file.memory.conflict 1');
      type('Likes green tea', 'Likes black tea');
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('does not ask again for a fact the person did not touch', async () => {
      await refused();
      facts = [fact('d', 'Has a cat'), ...facts].map((each) =>
        each.id === 'c' ? fact('c', 'Newer', 'log', LATER) : each,
      );
      press('bots.chat.file.memory.keepMine');
      await waitFor(() => expect(saved).toHaveBeenCalledTimes(2));
    });

    it('says nothing of a changed fact when no save was refused', async () => {
      await refused();
      press('bots.chat.file.more');
      fireEvent.click(await screen.findByRole('menuitem', { name: 'bots.chat.file.discard' }));
      type('Likes black tea', 'Likes green tea');
      facts = [fact('a', 'Likes no tea', 'profile', new Date('2027-01-01')), ...facts.slice(1)];
      facts = [fact('d', 'Has a cat'), ...facts];
      await act(() => queryClient.invalidateQueries());
      await waitFor(() => expect(texts()[0]).toBe('Has a cat'));
      expect(screen.queryByRole('alert')).toBeNull();
    });

    // What breaks this: a line that was taken out, whose fact a turn that ended
    // rewrote behind the refusal, forgotten with words nobody read.
    it('shows a deleted line again when its fact changes behind the refusal', async () => {
      await open();
      remove('Ships on Fridays');
      type('Likes tea', 'Likes green tea');
      facts = [fact('a', 'Likes black tea', 'profile', LATER), ...facts.slice(1)];
      refuse = conflict;
      press(SAVE);
      await screen.findByText('bots.chat.file.memory.conflict 1');
      expect(texts()).toEqual(['Likes green tea', 'Fixed the pager']);
      facts = facts.map((each) =>
        each.id === 'b' ? fact('b', 'Ships on Sundays', 'profile', LATER) : each,
      );
      press('bots.chat.file.memory.keepMine');
      await screen.findByText('bots.chat.file.memory.readsNow Ships on Sundays');
      expect(saved).toHaveBeenCalledTimes(1);
    });

    it('draws that line as soon as the list is read again', async () => {
      await open();
      remove('Ships on Fridays');
      type('Likes tea', 'Likes green tea');
      facts = [fact('a', 'Likes black tea', 'profile', LATER), ...facts.slice(1)];
      refuse = conflict;
      press(SAVE);
      await screen.findByText('bots.chat.file.memory.conflict 1');
      facts = facts.map((each) =>
        each.id === 'b' ? fact('b', 'Ships on Sundays', 'profile', LATER) : each,
      );
      await act(() => queryClient.invalidateQueries());
      await screen.findByText('bots.chat.file.memory.readsNow Ships on Sundays');
      expect(screen.getByText('bots.chat.file.memory.conflict 2')).toBeTruthy();
    });

    it('shows a line that was deleted again, with what it says now', async () => {
      await open();
      remove('Likes tea');
      expect(texts()).toHaveLength(2);
      facts = [fact('a', 'Likes black tea', 'profile', LATER), ...facts.slice(1)];
      refuse = conflict;
      press(SAVE);
      await screen.findByText('bots.chat.file.memory.readsNow Likes black tea');
      expect(texts()).toEqual(['', 'Ships on Fridays', 'Fixed the pager']);
      type('', 'Likes');
      expect(texts()[0]).toBe('Likes');
      type('Likes', '');
      refuse = null;
      press('bots.chat.file.memory.keepMine');
      await waitFor(() => expect(texts()).toEqual(['Ships on Fridays', 'Fixed the pager']));
      expect(saved.mock.calls[1]?.[0].removed).toEqual([{ id: 'a', seenAt: LATER.toISOString() }]);
    });

    it('is over once the line in question is taken back, whatever else is unsaved', async () => {
      await refused();
      type('Likes green tea', 'Likes black tea');
      expect(screen.queryByRole('alert')).toBeNull();
      type('Ships on Mondays', 'Ships on Sundays');
      expect(screen.queryByRole('alert')).toBeNull();
      // Nor does it come back for a line no save was refused over.
      facts = [
        fact('d', 'Has a cat'),
        facts[0] as BotMemoryFactEntity,
        fact('b', 'New', 'profile', LATER),
      ];
      await act(() => queryClient.invalidateQueries());
      await waitFor(() => expect(texts()[0]).toBe('Has a cat'));
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('stays though the list was read again while the save was on its way', async () => {
      let answer = () => {};
      answers = new Promise((resolve) => {
        answer = resolve;
      });
      await open();
      type('Likes tea', 'Likes green tea');
      press(SAVE);
      await waitFor(() => expect(saved).toHaveBeenCalled());
      facts = [fact('d', 'Has a cat'), ...facts];
      await act(() => queryClient.invalidateQueries());
      await waitFor(() => expect(texts()[0]).toBe('Has a cat'));
      facts = facts.map((each) =>
        each.id === 'a' ? fact('a', 'Likes black tea', 'profile', LATER) : each,
      );
      refuse = conflict;
      let read = () => {};
      reads = new Promise((resolve) => {
        read = resolve;
      });
      await act(async () => answer());
      // Before the facts are read again, it is said with no line named.
      expect(await screen.findByRole('alert')).toBeTruthy();
      await act(async () => read());
      await screen.findByText('bots.chat.file.memory.conflict 1');
    });

    // What breaks this: a read that finds nothing new taken for none, as when
    // the console had the bot's change before the save was refused over it.
    it('is over once the line is taken back, though the list had the change before the save', async () => {
      await open();
      type('Likes tea', 'Likes green tea');
      type('Ships on Fridays', 'Ships on Mondays');
      facts = [fact('a', 'Likes black tea', 'profile', LATER), ...facts.slice(1)];
      await act(() => queryClient.invalidateQueries());
      refuse = conflict;
      press(SAVE);
      await screen.findByText('bots.chat.file.memory.conflict 1');
      type('Likes green tea', 'Likes black tea');
      await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
      expect(screen.getByText(UNSAVED)).toBeTruthy();
    });

    it('takes no answer while another save is on its way', async () => {
      await refused();
      answers = new Promise(() => {});
      press(SAVE);
      await waitFor(() => expect(button('bots.chat.file.memory.keepMine').disabled).toBe(true));
      expect(button('bots.chat.file.memory.takeNew').disabled).toBe(true);
    });

    it('does not ask about a line taken out whose fact is gone too', async () => {
      await open();
      remove('Ships on Fridays');
      type('Likes tea', 'Likes green tea');
      facts = [fact('a', 'Likes black tea', 'profile', LATER), ...facts.slice(1)];
      refuse = conflict;
      press(SAVE);
      await screen.findByText('bots.chat.file.memory.conflict 1');
      facts = facts.filter(({ id }) => id !== 'b');
      refuse = null;
      press('bots.chat.file.memory.keepMine');
      await waitFor(() => expect(saved).toHaveBeenCalledTimes(2));
      expect(idsOf(saved.mock.calls[1]?.[0])).toEqual({ changed: ['a'], added: [], removed: [] });
    });

    it('is over once everything is forgotten, with a line still to add', async () => {
      await refused();
      press(ADD);
      type('', 'Mine');
      fireEvent.click(await item('bots.chat.file.memory.clear'));
      await screen.findByRole('alertdialog');
      press('bots.settings.memory.clearAll');
      await waitFor(() => expect(texts()).toEqual(['Mine']));
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('is settled at once when the line they deleted is gone already', async () => {
      await open();
      caret('Likes tea', 0, 9);
      type('Likes tea', '');
      facts = facts.slice(1);
      refuse = conflict;
      press(SAVE);
      await screen.findByRole('alert');
      press('bots.chat.file.memory.keepMine');
      await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
      expect(saved).toHaveBeenCalledTimes(1);
      expect(texts()).toEqual(['Ships on Fridays', 'Fixed the pager']);
      expect(button(SAVE).disabled).toBe(true);
    });

    it('takes the bot’s words, and keeps the other lines to save', async () => {
      await refused();
      press('bots.chat.file.memory.takeNew');
      await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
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
    expect(lines()[0]?.getAttribute('aria-invalid')).toBe('true');
    expect(button(SAVE).disabled).toBe(true);
    fireEvent.keyDown(lines()[0] as HTMLElement, { key: 's', ctrlKey: true });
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
    fireEvent.keyDown(line('Likes tea'), { key: 'ArrowUp' });
    const theirs = line('Lives in Lugo');
    expect(document.activeElement).toBe(theirs);
    caret('Lives in Lugo', 0);
    fireEvent.keyDown(theirs, { key: 'Enter' });
    fireEvent.keyDown(theirs, { key: 'Backspace' });
    fireEvent.paste(theirs, { clipboardData: { getData: () => 'One\nTwo' } });
    expect(texts()).toHaveLength(4);
    expect(button('bots.chat.file.memory.part.log').disabled).toBe(true);
    expect(screen.queryByText(UNSAVED)).toBeNull();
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

  it('keeps the lines that were added when the rest is forgotten', async () => {
    await open();
    type('Likes tea', 'Likes green tea');
    press(/^bots\.chat\.file\.memory\.add$/);
    type('', 'Mine');
    fireEvent.click(await item('bots.chat.file.memory.clear'));
    await screen.findByRole('alertdialog');
    press('bots.settings.memory.clearAll');
    await waitFor(() => expect(texts()).toEqual(['Mine']));
  });

  it('does not tidy over unsaved lines, and undoes a tidy only once', async () => {
    dream = { latest: { undoneAt: null }, pending: false };
    undoFails = true;
    await open();
    type('Likes tea', 'Likes green tea');
    const locked = await item('bots.chat.file.memory.tidyOnceSaved');
    expect(locked.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'bots.chat.file.discard' }));
    fireEvent.click(await item('bots.chat.file.memory.undoTidy'));
    await waitFor(() => expect(undone).toHaveBeenCalledWith('bot-1'));
    expect((await screen.findByRole('alert')).textContent).toContain(
      'bots.settings.memory.dream.undoFailed',
    );
  });

  it('says that a tidy is under way, and when its state could not be read', async () => {
    dream = { latest: { undoneAt: DAY }, pending: true };
    await open();
    expect(await screen.findByText('bots.settings.memory.dream.tidying')).toBeTruthy();
    await item('bots.settings.memory.dream.tidying');
    expect(screen.queryByRole('menuitem', { name: 'bots.chat.file.memory.undoTidy' })).toBeNull();
    cleanup();
    queryClient.clear();
    dream = null;
    await open();
    expect(await screen.findByText('bots.settings.memory.dream.loadFailed')).toBeTruthy();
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
