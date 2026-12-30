import { EditorView } from '@codemirror/view';
import { BotDocumentEntity, BotDocumentRevisionEntity } from '@oppenheimer/frontend-consumer';
import { activeAccountStore } from '@oppenheimer/frontend-core';
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import type { BotDocumentName } from '@oppenheimer/shared/schemas/bot';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Suspense } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kernelResolving } from '../../__tests__/support/kernel';
import { BotFileEditor } from '../screens/bot-chat/bot-chat-pane/bot-file-editor/bot-file-editor';
import { fileDraftId, writeFileDraft } from '../screens/bot-chat/bot-chat-pane/lib/file-drafts';

/**
 * A bot's file, edited beside its chat. What breaks this: text typed and lost
 * when the editor closes or a save fails, a save over a revision somebody else
 * wrote, a caret thrown back to the top by one's own save, or a revision
 * restored over changes nobody saved.
 */

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key, i18n: { resolvedLanguage: 'en' } }),
}));

activeAccountStore.setState({ accountId: 'account-1' });

const NOW = new Date('2026-12-30T09:00:00Z');
const soul = (content: string, revision: number) =>
  new BotDocumentEntity('soul', content, revision, 'user', NOW);
const revisionOf = (content: string, revision: number) =>
  new BotDocumentRevisionEntity(`r${revision}`, 'soul', revision, content, 'user', '', null, NOW);

let documents: BotDocumentEntity[];
let saveDocument: (content: string, baseRevision: number) => Promise<BotDocumentEntity>;
const saved = vi.fn();
const bots = {
  findDocuments: async () => documents,
  saveDocument: (
    _id: string,
    _name: BotDocumentName,
    input: { content: string; baseRevision: number },
  ) => {
    saved(input);
    return saveDocument(input.content, input.baseRevision);
  },
  findRevisions: async () => ({
    revisions: [revisionOf('You are Juno.', 2), revisionOf('You are new.', 1)],
    nextCursor: null,
  }),
  revert: async () => {
    documents = [soul('You are new.', 3)];
    return documents[0];
  },
};
const app = kernelResolving((token) =>
  token === 'BotsRepository' ? bots : { capture: () => undefined },
);

let queryClient: QueryClient;
const open = async () => {
  const view = render(
    <QueryClientProvider client={queryClient}>
      <OppenheimerProvider app={app}>
        <Suspense>
          <BotFileEditor
            botId="bot-1"
            botName="Juno"
            file="soul"
            full={false}
            onFullChange={() => undefined}
            onFileChange={() => undefined}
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
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const pick = async (name: RegExp) => {
  press('bots.chat.file.more');
  fireEvent.click(await screen.findByRole('menuitem', { name }));
};
const SAVE = 'bots.chat.file.save';
const UNSAVED = 'bots.settings.instructions.unsaved';
const SAVED = 'bots.settings.instructions.saved';

beforeEach(() => {
  writeFileDraft(fileDraftId('bot-1', 'soul'), null);
  documents = [soul('You are Juno.', 2)];
  saveDocument = async (content, base) => {
    documents = [soul(content, base + 1)];
    return documents[0] as BotDocumentEntity;
  };
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(() => {
  cleanup();
  queryClient.clear();
  saved.mockClear();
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
    expect(saved).toHaveBeenCalledExactlyOnceWith({
      content: 'You are Juno. Hi.',
      baseRevision: 2,
    });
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
      expect(saved).toHaveBeenLastCalledWith({
        content: 'You are Juno. One. Two.',
        baseRevision: 3,
      }),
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
      documents = [soul('You are Ada.', 5)];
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

  it('reads an earlier revision without editing it, and restores it', async () => {
    await open();
    await pick(/revision/);
    await screen.findByText('bots.chat.file.restore');
    expect(editor().state.sliceDoc()).toBe('You are new.');
    expect(editor().state.readOnly).toBe(true);
    press('bots.chat.file.restore');
    await waitFor(() => expect(editor().state.readOnly).toBe(false));
    await waitFor(() => expect(editor().state.sliceDoc()).toBe('You are new.'));
  });

  it('does not restore over changes nobody saved', async () => {
    await open();
    type(' Hi.');
    await pick(/revision/);
    expect(await screen.findByText('bots.chat.file.restoreDirty')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'bots.chat.file.restore' })).toHaveProperty(
      'disabled',
      true,
    );
    press('bots.chat.file.back');
    expect(editor().state.sliceDoc()).toBe('You are Juno. Hi.');
  });

  it('refuses a file too long to be saved, and says by how much', async () => {
    await open();
    type('a'.repeat(100_000));
    expect((await screen.findByRole('alert')).textContent).toContain('bots.chat.file.tooLong');
    expect(screen.getByRole('button', { name: SAVE })).toHaveProperty('disabled', true);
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
