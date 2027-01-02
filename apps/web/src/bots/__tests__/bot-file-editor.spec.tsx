import { isolateHistory } from '@codemirror/commands';
import { Text } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { BotDocumentEntity, BotDocumentRevisionEntity } from '@oppenheimer/frontend-consumer';
import { activeAccountStore } from '@oppenheimer/frontend-core';
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import {
  BOT_DOCUMENT_MAX,
  BOT_DOCUMENT_NAMES,
  type BotDocumentName,
} from '@oppenheimer/shared/schemas/bot';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Suspense } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kernelResolving } from '../../__tests__/support/kernel';
import { BotFileEditor } from '../screens/bot-chat/bot-chat-pane/bot-file-editor/bot-file-editor';
import { fileDraftId, fileDrafts } from '../screens/bot-chat/bot-chat-pane/lib/file-drafts';

/**
 * A bot's file, edited beside its chat. What breaks this: text typed and lost
 * when the editor closes or a save fails, a save over a revision somebody else
 * wrote, a caret thrown back to the top by one's own save, or a file
 * reverted over changes nobody saved.
 */

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({
    t: (key: string, { count }: { count?: number } = {}) =>
      count === undefined ? key : `${key} ${count}`,
    i18n: { resolvedLanguage: 'en' },
  }),
}));

// jsdom lays nothing out: the editor asks where a line is to scroll to it.
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;

activeAccountStore.setState({ accountId: 'account-1' });

const NOW = new Date('2026-12-30T09:00:00Z');
const soul = (content: string, revision: number) =>
  new BotDocumentEntity('soul', content, revision, 'user', NOW);
const rules = new BotDocumentEntity('instructions', '# Job', 9, 'user', NOW);
const revisionOf = (content: string, revision: number) =>
  new BotDocumentRevisionEntity(`r${revision}`, 'soul', revision, content, 'user', '', null, NOW);

let documents: BotDocumentEntity[];
let readFails: boolean;
let readWaitsFor: Promise<void> | null;
let revertFails: boolean;
let saveDocument: (content: string, baseRevision: number) => Promise<BotDocumentEntity>;
const saved = vi.fn();
const reverted = vi.fn();
const PAGES = [
  {
    revisions: [revisionOf('You are Juno.', 3), revisionOf('You are new.', 2)],
    nextCursor: 'more',
  },
  { revisions: [revisionOf('You are the first.', 1)], nextCursor: null },
];
const bots = {
  findSkills: async () => [],
  findDocuments: async () => {
    if (readFails) throw Object.assign(new Error('down'), { status: 500 });
    await readWaitsFor;
    return documents;
  },
  saveDocument: (
    id: string,
    name: BotDocumentName,
    input: { content: string; baseRevision: number },
  ) => {
    saved(id, name, input.content, input.baseRevision);
    return saveDocument(input.content, input.baseRevision);
  },
  findRevisions: async (_id: string, _name: BotDocumentName, cursor?: string) =>
    PAGES[cursor ? 1 : 0],
  revert: async (id: string, name: BotDocumentName, revision: number) => {
    reverted(id, name, revision);
    if (revertFails) throw Object.assign(new Error('down'), { status: 500 });
    documents = [soul('You are new.', 4), rules];
    return documents[0];
  },
};
const app = kernelResolving((token) =>
  token === 'BotsRepository' ? bots : { capture: () => undefined },
);

let queryClient: QueryClient;
const open = async ({ file = 'soul' as BotDocumentName, botId = 'bot-1' } = {}) => {
  const view = render(
    <QueryClientProvider client={queryClient}>
      <OppenheimerProvider app={app}>
        <Suspense>
          <BotFileEditor
            botId={botId}
            botName="Juno"
            file={file}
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
  await screen.findByRole('textbox');
  return view;
};
const editor = () => {
  const view = EditorView.findFromDOM(screen.getByRole('textbox'));
  if (!view) throw new Error('no editor');
  return view;
};
const type = (text: string) =>
  act(() => {
    const view = editor();
    const at = view.state.doc.length;
    view.dispatch({ changes: { from: at, insert: text }, selection: { anchor: at + text.length } });
  });
/** Typed after a pause, so undo takes back this and nothing before it. */
const typeApart = (text: string) =>
  act(() => {
    const view = editor();
    view.dispatch({
      changes: { from: view.state.doc.length, insert: text },
      annotations: isolateHistory.of('full'),
    });
  });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const key = (name: string, held = {}) =>
  fireEvent.keyDown(screen.getByRole('textbox'), { key: name, ...held });
const pick = async (name: RegExp) => {
  press('bots.chat.file.more');
  fireEvent.click(await screen.findByRole('menuitem', { name }));
};
const SAVE = 'bots.chat.file.save';
const UNSAVED = 'bots.settings.instructions.unsaved';
const SAVED = 'bots.settings.instructions.saved';

beforeEach(() => {
  for (const id of ['bot-1', 'bot-2'])
    for (const file of BOT_DOCUMENT_NAMES) fileDrafts.write(fileDraftId(id, file), '');
  documents = [soul('You are Juno.', 3), rules];
  readFails = false;
  readWaitsFor = null;
  revertFails = false;
  saveDocument = async (content, base) => {
    documents = [soul(content, base + 1), rules];
    return documents[0] as BotDocumentEntity;
  };
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
  queryClient.clear();
  saved.mockClear();
  reverted.mockClear();
});

/** The next saves wait for the answer this returns. */
function holdTheSave(): () => void {
  const store = saveDocument;
  let answer = () => {};
  const held = new Promise<void>((resolve) => {
    answer = resolve;
  });
  saveDocument = async (content, base) => {
    await held;
    return store(content, base);
  };
  return answer;
}

describe('BotFileEditor', () => {
  it('saves what was typed over the revision it was typed on, and keeps the caret', async () => {
    await open();
    expect(screen.getByRole('button', { name: SAVE })).toHaveProperty('disabled', true);
    type(' Hi.');
    expect(screen.getByText(UNSAVED)).toBeTruthy();
    const before = editor();
    press(SAVE);
    expect(await screen.findByText(SAVED)).toBeTruthy();
    expect(saved).toHaveBeenCalledExactlyOnceWith('bot-1', 'soul', 'You are Juno. Hi.', 3);
    expect(editor()).toBe(before);
    expect(editor().state.selection.main.head).toBe('You are Juno. Hi.'.length);
  });

  it('keeps what was typed while the save was on its way, over the revision it made', async () => {
    const answer = holdTheSave();
    await open();
    type(' One.');
    press(SAVE);
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    type(' Two.');
    await act(async () => answer());
    await waitFor(() =>
      expect(screen.getByRole('button', { name: SAVE })).toHaveProperty('disabled', false),
    );
    expect(editor().state.sliceDoc()).toBe('You are Juno. One. Two.');
    press(SAVE);
    await waitFor(() =>
      expect(saved).toHaveBeenLastCalledWith('bot-1', 'soul', 'You are Juno. One. Two.', 4),
    );
  });

  // What breaks this: what the bot wrote right after the save, replaced by the next one unseen.
  it('keeps what was typed meanwhile over its own revision, though the answer has a newer one', async () => {
    saveDocument = async (_content, base) => soul('The bot wrote this.', base + 2);
    const answer = holdTheSave();
    await open();
    type(' One.');
    press(SAVE);
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    type(' Two.');
    await act(async () => answer());
    await waitFor(() =>
      expect(screen.getByRole('button', { name: SAVE })).toHaveProperty('disabled', false),
    );
    press(SAVE);
    await waitFor(() =>
      expect(saved).toHaveBeenLastCalledWith('bot-1', 'soul', 'You are Juno. One. Two.', 4),
    );
  });

  it('opens on what was typed and not saved, and gives it up when asked', async () => {
    const first = await open();
    type(' Draft.');
    first.unmount();
    await open();
    expect(editor().state.sliceDoc()).toBe('You are Juno. Draft.');
    expect(screen.getByText(UNSAVED)).toBeTruthy();
    await pick(/discard/);
    await waitFor(() => expect(editor().state.sliceDoc()).toBe('You are Juno.'));
    expect(screen.getByText(SAVED)).toBeTruthy();
    // Given up by mistake: undo brings it back.
    key('z', { ctrlKey: true });
    expect(editor().state.sliceDoc()).toBe('You are Juno. Draft.');
    expect(screen.getByText(UNSAVED)).toBeTruthy();
  });

  it('counts as saved a file closed while its save was on its way', async () => {
    const answer = holdTheSave();
    const first = await open();
    type(' Bye.');
    press(SAVE);
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    first.unmount();
    await act(async () => answer());
    await open();
    expect(await screen.findByText(SAVED)).toBeTruthy();
    expect(editor().state.sliceDoc()).toBe('You are Juno. Bye.');
  });

  it('keeps the text when the save fails, and says so', async () => {
    saveDocument = async () => {
      throw Object.assign(new Error('down'), { status: 500 });
    };
    await open();
    type(' Hi.');
    press(SAVE);
    expect((await screen.findByRole('alert')).textContent).toContain(
      'bots.settings.instructions.saveFailed',
    );
    expect(editor().state.sliceDoc()).toBe('You are Juno. Hi.');
    expect(screen.getByText(UNSAVED)).toBeTruthy();
  });

  it('offers the file as it is now when somebody saved it first', async () => {
    saveDocument = async () => {
      documents = [soul('You are Ada.', 5), rules];
      throw Object.assign(new Error('conflict'), {
        code: 'BOTS_006',
        status: 409,
        problem: { revision: 5 },
      });
    };
    await open();
    type(' Hi.');
    press(SAVE);
    expect((await screen.findByRole('alert')).textContent).toContain(
      'bots.settings.instructions.conflict',
    );
    press('bots.settings.instructions.reload');
    await waitFor(() => expect(editor().state.sliceDoc()).toBe('You are Ada.'));
  });

  // What breaks this: Reload taking words typed after it was pressed, with no undo left to bring them back.
  it('keeps what is typed while the file is read again, and still says it was refused', async () => {
    saveDocument = async () => {
      documents = [soul('You are Ada.', 5), rules];
      throw Object.assign(new Error('conflict'), {
        code: 'BOTS_006',
        status: 409,
        problem: { revision: 5 },
      });
    };
    await open();
    type(' Hi.');
    press(SAVE);
    await screen.findByRole('alert');
    let answer = () => {};
    readWaitsFor = new Promise((resolve) => {
      answer = resolve;
    });
    press('bots.settings.instructions.reload');
    type(' More.');
    await act(async () => answer());
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(editor().state.sliceDoc()).toBe('You are Juno. Hi. More.');
    expect(screen.getByRole('alert').textContent).toContain('bots.settings.instructions.conflict');
    press('bots.settings.instructions.reload');
    await waitFor(() => expect(editor().state.sliceDoc()).toBe('You are Ada.'));
  });

  it('keeps what was typed when the file somebody saved first cannot be read', async () => {
    saveDocument = async () => {
      readFails = true;
      throw Object.assign(new Error('conflict'), {
        code: 'BOTS_006',
        status: 409,
        problem: { revision: 5 },
      });
    };
    await open();
    type(' Hi.');
    press(SAVE);
    fireEvent.click(await screen.findByText('bots.settings.instructions.reload'));
    expect(await screen.findByText('bots.chat.file.loadFailed')).toBeTruthy();
    expect(editor().state.sliceDoc()).toBe('You are Juno. Hi.');
    expect(screen.getByText(UNSAVED)).toBeTruthy();
  });

  // What breaks this: a read that only waits for the connection taken for one that came.
  it('keeps what was typed when the connection is down as the file is read again', async () => {
    saveDocument = async () => {
      readFails = true;
      onlineManager.setOnline(false);
      throw Object.assign(new Error('conflict'), {
        code: 'BOTS_006',
        status: 409,
        problem: { revision: 5 },
      });
    };
    await open();
    type(' Hi.');
    press(SAVE);
    await screen.findByRole('alert');
    press('bots.settings.instructions.reload');
    await waitFor(() =>
      expect(
        queryClient
          .getQueryCache()
          .getAll()
          .some((query) => query.state.error),
      ).toBe(true),
    );
    expect(editor().state.sliceDoc()).toBe('You are Juno. Hi.');
    expect(screen.getByText(UNSAVED)).toBeTruthy();
  });

  it('says that a revert failed, and stays on the revision', async () => {
    revertFails = true;
    await open();
    await pick(/file\.revision/);
    await screen.findByText('bots.chat.file.revert');
    press('bots.chat.file.revert');
    expect((await screen.findByRole('alert')).textContent).toContain('revertFailed');
  });

  // What breaks this: the text just taken back returns as the answer lands.
  it('keeps an undo made while the save was on its way', async () => {
    const answer = holdTheSave();
    await open();
    type(' Oops.');
    press(SAVE);
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    act(() => {
      const view = editor();
      view.dispatch({ changes: { from: 13, to: view.state.doc.length } });
    });
    await act(async () => answer());
    expect(editor().state.sliceDoc()).toBe('You are Juno.');
    expect(await screen.findByText(UNSAVED)).toBeTruthy();
  });

  // What breaks this: a save forgotten by the editor that opens after the one that sent it.
  it('waits for a save begun before the file was closed and opened again', async () => {
    const answer = holdTheSave();
    const first = await open();
    type(' Sent.');
    press(SAVE);
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    first.unmount();
    await open();
    key('s', { ctrlKey: true });
    act(() => editor().dispatch({ changes: { from: 13, to: editor().state.doc.length } }));
    await act(async () => answer());
    expect(editor().state.sliceDoc()).toBe('You are Juno.');
    expect(await screen.findByText(UNSAVED)).toBeTruthy();
    expect(saved).toHaveBeenCalledTimes(1);
  });

  it('forgets an undo made during a save that then failed', async () => {
    let refuse = () => {};
    saveDocument = () =>
      new Promise((_, reject) => {
        refuse = () => reject(Object.assign(new Error('down'), { status: 500 }));
      });
    await open();
    type(' Oops.');
    press(SAVE);
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    act(() => editor().dispatch({ changes: { from: 13, to: editor().state.doc.length } }));
    await act(async () => refuse());
    expect(await screen.findByText(SAVED)).toBeTruthy();
    expect(fileDrafts.read(fileDraftId('bot-1', 'soul'))).toBe('');
  });

  it('settles the draft of the account that saved it, whichever the tab is on by then', async () => {
    const answer = holdTheSave();
    const first = await open();
    type(' Mine.');
    press(SAVE);
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    first.unmount();
    activeAccountStore.setState({ accountId: 'account-2' });
    await act(async () => answer());
    activeAccountStore.setState({ accountId: 'account-1' });
    expect(fileDrafts.read(fileDraftId('bot-1', 'soul'))).toBe('');
  });

  // What breaks this: the bot's own edit written over, by way of Discard and undo.
  it('keeps the revision a discarded draft was typed on when undo brings it back', async () => {
    fileDrafts.write(fileDraftId('bot-1', 'soul'), '2\nOld draft');
    await open();
    await pick(/discard/);
    await waitFor(() => expect(editor().state.sliceDoc()).toBe('You are Juno.'));
    key('z', { ctrlKey: true });
    press(SAVE);
    await waitFor(() => expect(saved).toHaveBeenCalledWith('bot-1', 'soul', 'Old draft', 2));
  });

  it('keeps that revision however much is typed and undone in between', async () => {
    fileDrafts.write(fileDraftId('bot-1', 'soul'), '2\nOld draft');
    await open();
    await pick(/discard/);
    await waitFor(() => expect(editor().state.sliceDoc()).toBe('You are Juno.'));
    act(() =>
      editor().dispatch({
        changes: { from: 0, insert: 'x' },
        annotations: isolateHistory.of('full'),
      }),
    );
    key('z', { ctrlKey: true });
    key('z', { ctrlKey: true });
    expect(editor().state.sliceDoc()).toBe('Old draft');
    press(SAVE);
    await waitFor(() => expect(saved).toHaveBeenCalledWith('bot-1', 'soul', 'Old draft', 2));
  });

  it('keeps that revision past a save of something else', async () => {
    fileDrafts.write(fileDraftId('bot-1', 'soul'), '2\nOld draft');
    await open();
    await pick(/discard/);
    await waitFor(() => expect(editor().state.sliceDoc()).toBe('You are Juno.'));
    typeApart(' New.');
    press(SAVE);
    expect(await screen.findByText(SAVED)).toBeTruthy();
    key('z', { ctrlKey: true });
    key('z', { ctrlKey: true });
    expect(editor().state.sliceDoc()).toBe('Old draft');
    press(SAVE);
    await waitFor(() => expect(saved).toHaveBeenLastCalledWith('bot-1', 'soul', 'Old draft', 2));
  });

  it('takes a discarded draft as newer than the revision this editor made of the same one', async () => {
    await open();
    typeApart(' Draft.');
    await pick(/discard/);
    await waitFor(() => expect(editor().state.sliceDoc()).toBe('You are Juno.'));
    typeApart(' New.');
    press(SAVE);
    expect(await screen.findByText(SAVED)).toBeTruthy();
    key('z', { ctrlKey: true });
    key('z', { ctrlKey: true });
    expect(editor().state.sliceDoc()).toBe('You are Juno. Draft.');
    press(SAVE);
    await waitFor(() =>
      expect(saved).toHaveBeenLastCalledWith('bot-1', 'soul', 'You are Juno. Draft.', 4),
    );
  });

  it('saves the same words over the file as it is once that was read again', async () => {
    fileDrafts.write(fileDraftId('bot-1', 'soul'), '2\nOld draft');
    saveDocument = async () => {
      throw Object.assign(new Error('stale'), {
        code: 'BOTS_006',
        status: 409,
        problem: { revision: 3 },
      });
    };
    await open();
    await pick(/discard/);
    key('z', { ctrlKey: true });
    press(SAVE);
    await screen.findByRole('alert');
    press('bots.settings.instructions.reload');
    await waitFor(() => expect(editor().state.sliceDoc()).toBe('You are Juno.'));
    act(() => editor().dispatch({ changes: { from: 0, to: 13, insert: 'Old draft' } }));
    press(SAVE);
    await waitFor(() => expect(saved).toHaveBeenLastCalledWith('bot-1', 'soul', 'Old draft', 3));
  });

  // What breaks this: one tab writing over what was typed in another.
  it('shows what another tab types in the same file', async () => {
    await open();
    const typedElsewhere = '3\nFrom the other tab';
    act(() => fileDrafts.write(fileDraftId('bot-1', 'soul'), typedElsewhere));
    const entry = Object.keys(localStorage).find((name) =>
      localStorage.getItem(name)?.includes('From the other tab'),
    );
    act(() => fileDrafts.write(fileDraftId('bot-1', 'soul'), ''));
    expect(editor().state.sliceDoc()).toBe('You are Juno.');
    act(() => {
      localStorage.setItem(entry as string, typedElsewhere);
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: entry,
          newValue: typedElsewhere,
          storageArea: localStorage,
        }),
      );
    });
    await waitFor(() => expect(editor().state.sliceDoc()).toBe('From the other tab'));
  });

  it('saves new words typed after a discard over the file as it is', async () => {
    fileDrafts.write(fileDraftId('bot-1', 'soul'), '2\nOld draft');
    await open();
    await pick(/discard/);
    await waitFor(() => expect(editor().state.sliceDoc()).toBe('You are Juno.'));
    type(' New.');
    press(SAVE);
    await waitFor(() =>
      expect(saved).toHaveBeenCalledWith('bot-1', 'soul', 'You are Juno. New.', 3),
    );
  });

  it('saves one file while another of the bot’s, or another bot’s, is being saved', async () => {
    holdTheSave();
    const first = await open();
    type(' Sent.');
    press(SAVE);
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    first.unmount();
    const other = await open({ file: 'instructions' });
    type('!');
    press(SAVE);
    await waitFor(() =>
      expect(saved).toHaveBeenLastCalledWith('bot-1', 'instructions', '# Job!', 9),
    );
    other.unmount();
    await open({ botId: 'bot-2' });
    type(' Two.');
    press(SAVE);
    await waitFor(() =>
      expect(saved).toHaveBeenLastCalledWith('bot-2', 'soul', 'You are Juno. Two.', 3),
    );
  });

  it('calls a kept text that the file already says saved', async () => {
    fileDrafts.write(fileDraftId('bot-1', 'soul'), '2\nYou are Juno.');
    await open();
    expect(screen.getByText(SAVED)).toBeTruthy();
  });

  // What breaks this: the bot's own edit written over, with nobody told.
  it('saves a kept draft over the revision it was typed on, not the one of today', async () => {
    fileDrafts.write(fileDraftId('bot-1', 'soul'), '2\nOne\n\nTwo');
    await open();
    expect(editor().state.sliceDoc()).toBe('One\n\nTwo');
    type('!');
    press(SAVE);
    await waitFor(() => expect(saved).toHaveBeenCalledWith('bot-1', 'soul', 'One\n\nTwo!', 2));
  });

  it('keeps each file of each bot apart', async () => {
    fileDrafts.write(fileDraftId('bot-2', 'instructions'), '9\nAnother bot');
    await open({ file: 'instructions' });
    expect(editor().state.sliceDoc()).toBe('# Job');
    type('s');
    press(SAVE);
    await waitFor(() => expect(saved).toHaveBeenCalledWith('bot-1', 'instructions', '# Jobs', 9));
  });

  it('saves a file emptied of its text', async () => {
    await open();
    act(() => editor().dispatch({ changes: { from: 0, to: editor().state.doc.length } }));
    expect(screen.getByText(UNSAVED)).toBeTruthy();
    press(SAVE);
    await waitFor(() => expect(saved).toHaveBeenCalledWith('bot-1', 'soul', '', 3));
  });

  it('keeps the line ends of a file written on Windows', async () => {
    documents = [soul('One\r\n\r\nTwo', 3), rules];
    await open();
    type('!');
    press(SAVE);
    await waitFor(() => expect(saved).toHaveBeenCalledWith('bot-1', 'soul', 'One\r\n\r\nTwo!', 3));
  });

  it('keeps a Windows file’s line ends when the draft on the device has one line', async () => {
    documents = [soul('One\r\n\r\nTwo', 3), rules];
    fileDrafts.write(fileDraftId('bot-1', 'soul'), '3\nOne');
    await open();
    act(() => editor().dispatch({ changes: { from: 3, insert: Text.of(['', 'New']) } }));
    press(SAVE);
    await waitFor(() => expect(saved).toHaveBeenCalledWith('bot-1', 'soul', 'One\r\nNew', 3));
  });

  it('takes a letter typed and undone in a file of mixed line ends as untouched', async () => {
    documents = [soul('One\r\nTwo\nThree', 3), rules];
    await open();
    const before = editor();
    type('!');
    key('z', { ctrlKey: true });
    expect(await screen.findByText(SAVED)).toBeTruthy();
    expect(fileDrafts.read(fileDraftId('bot-1', 'soul'))).toBe('');
    expect(editor()).toBe(before);
  });

  it('answers the keys: save once, bold without moving the sidebar, Enter and Backspace', async () => {
    const page = vi.fn();
    window.addEventListener('keydown', page);
    const answer = holdTheSave();
    await open();
    type(' Hi');
    key('b', { ctrlKey: true });
    window.removeEventListener('keydown', page);
    expect(page).not.toHaveBeenCalled();
    expect(editor().state.sliceDoc()).toBe('You are Juno. **Hi**');
    act(() => editor().dispatch({ selection: { anchor: editor().state.doc.length } }));
    key('Backspace');
    expect(editor().state.sliceDoc()).toBe('You are Juno. **H**');
    key('Enter');
    expect(editor().state.sliceDoc()).toBe('You are Juno. **H**\n\n');
    key('s', { ctrlKey: true });
    key('s', { ctrlKey: true });
    await act(async () => answer());
    expect(saved).toHaveBeenCalledTimes(1);
  });

  it('keeps Bold’s shortcut from the page in a code block too, where it does nothing', async () => {
    documents = [soul('```\ncode', 3), rules];
    const page = vi.fn();
    window.addEventListener('keydown', page);
    await open();
    act(() => editor().dispatch({ selection: { anchor: 6 } }));
    key('b', { ctrlKey: true });
    window.removeEventListener('keydown', page);
    expect(page).not.toHaveBeenCalled();
    expect(editor().state.sliceDoc()).toBe('```\ncode');
  });

  it('reads an earlier revision without editing it, and reverts to that one', async () => {
    await open();
    await pick(/file\.revision/);
    await screen.findByText('bots.chat.file.revert');
    expect(editor().state.sliceDoc()).toBe('You are new.');
    expect(editor().state.readOnly).toBe(true);
    press('bots.chat.file.revert');
    await waitFor(() => expect(editor().state.readOnly).toBe(false));
    await waitFor(() => expect(editor().state.sliceDoc()).toBe('You are new.'));
    expect(reverted).toHaveBeenCalledExactlyOnceWith('bot-1', 'soul', 2);
    // What was pressed is gone: the focus is on the menu it was opened from.
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'bots.chat.file.more' }),
    );
  });

  it('goes back to the file on Now, and reaches the oldest revision', async () => {
    await open();
    press('bots.chat.file.more');
    fireEvent.click(await screen.findByText('bots.settings.instructions.loadOlder'));
    await waitFor(() => expect(screen.getAllByText('bots.chat.file.revision')).toHaveLength(2));
    fireEvent.click(screen.getAllByText('bots.chat.file.revision').at(-1) as HTMLElement);
    await waitFor(() => expect(editor().state.sliceDoc()).toBe('You are the first.'));
    await pick(/file\.now/);
    await waitFor(() => expect(editor().state.readOnly).toBe(false));
    expect(editor().state.sliceDoc()).toBe('You are Juno.');
  });

  it('does not revert over changes nobody saved', async () => {
    await open();
    type(' Hi.');
    await pick(/file\.revision/);
    expect(await screen.findByText('bots.chat.file.revertDirty')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'bots.chat.file.revert' })).toHaveProperty(
      'disabled',
      true,
    );
    press('bots.chat.file.back');
    expect(editor().state.sliceDoc()).toBe('You are Juno. Hi.');
  });

  it('refuses a file one character too long, however it is saved, and says so', async () => {
    documents = [soul('', 3), rules];
    await open();
    type('a'.repeat(BOT_DOCUMENT_MAX));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: SAVE })).toHaveProperty('disabled', false);
    type('a');
    expect(screen.getByRole('alert').textContent).toBe('bots.chat.file.tooLong 1');
    expect(screen.getByRole('button', { name: SAVE })).toHaveProperty('disabled', true);
    key('s', { ctrlKey: true });
    await act(() => new Promise((resolve) => setTimeout(resolve)));
    expect(saved).not.toHaveBeenCalled();
  });

  it('styles the text from the toolbar', async () => {
    await open();
    press('bots.chat.file.style.h2');
    expect(editor().state.sliceDoc()).toBe('## You are Juno.');
    press('bots.chat.file.style.text');
    expect(editor().state.sliceDoc()).toBe('You are Juno.');
    expect(screen.getByText(SAVED)).toBeTruthy();
  });
});
