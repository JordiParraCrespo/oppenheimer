import { EditorView } from '@codemirror/view';
import { BotSkillEntity } from '@oppenheimer/frontend-consumer';
import { activeAccountStore } from '@oppenheimer/frontend-core';
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StrictMode, Suspense } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kernelResolving } from '../../__tests__/support/kernel';
import type { OpenFile } from '../lib/document-files';
import { BotFileBeside } from '../screens/bot-chat/bot-chat-pane/bot-file-beside';
import { useChatSide } from '../screens/bot-chat/bot-chat-pane/hooks/use-chat-side';
import { fileDraftId, fileDrafts } from '../screens/bot-chat/bot-chat-pane/lib/file-drafts';

/**
 * A skill as a file beside the bot's chat. What breaks this: a skill saved over
 * one the bot wrote meanwhile, two skills from one new file, words typed while
 * it was being saved that are lost with it, or a skill archived or deleted with
 * nothing said.
 */

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({
    t: (key: string, values: { count?: number; revision?: number } = {}) =>
      [key, values.count, values.revision].filter((part) => part !== undefined).join(' '),
    i18n: { resolvedLanguage: 'en' },
  }),
}));

// jsdom lays nothing out: the editor asks where a line is to scroll to it.
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;

activeAccountStore.setState({ accountId: 'account-1' });

const NOW = new Date('2026-12-31T09:00:00Z');
interface Fields {
  id: string;
  name: string;
  description: string;
  body: string;
  userInvocable: boolean;
  modelInvocable: boolean;
  pinned: boolean;
  archived: boolean;
  revision: number;
}
const NOTES: Fields = {
  id: 'notes',
  name: 'release-notes',
  description: 'Writes the notes.',
  body: '1. List it.',
  userInvocable: true,
  modelInvocable: true,
  pinned: false,
  archived: false,
  revision: 3,
};
const entity = (row: Fields) =>
  new BotSkillEntity(
    row.id,
    row.name,
    row.description,
    row.body,
    row.userInvocable,
    row.modelInvocable,
    'user',
    NOW,
    NOW,
    row.pinned,
    row.archived ? NOW : null,
    row.revision,
  );

let rows: Fields[];
let refuses: (Error & { status?: number }) | null;
let waitsFor: Promise<void> | null;
const added = vi.fn();
const updated = vi.fn();
const answer = async () => {
  await waitsFor;
  if (refuses) throw refuses;
};
const bots = {
  findSkills: async () => rows.map(entity),
  addSkill: async (id: string, skill: Partial<Fields>) => {
    added(id, skill);
    await answer();
    const row = { ...NOTES, ...skill, id: 'made', revision: 1 };
    rows = [...rows, row];
    return entity(row);
  },
  updateSkill: async (id: string, skillId: string, change: Partial<Fields>) => {
    updated(id, skillId, change);
    await answer();
    const { baseRevision, ...fields } = change as Partial<Fields> & { baseRevision?: number };
    rows = rows.map((row) =>
      row.id === skillId
        ? { ...row, ...fields, revision: row.revision + (baseRevision === undefined ? 0 : 1) }
        : row,
    );
    return entity(rows.find((row) => row.id === skillId) as Fields);
  },
  removeSkill: async (_id: string, skillId: string) => {
    rows = rows.filter((row) => row.id !== skillId);
  },
};
const app = kernelResolving((token) =>
  token === 'BotsRepository' ? bots : { capture: () => undefined },
);

let queryClient: QueryClient;
/** The editor as the chat opens it: what stands beside the chat is the chat's to say. */
function Beside({ file }: { file: OpenFile }) {
  const side = useChatSide();
  const open = side.view?.kind === 'file' ? side.view : null;
  if (!open) {
    return (
      <button type="button" onClick={() => side.openFile(file)}>
        open
      </button>
    );
  }
  return (
    <BotFileBeside
      key={open.editor}
      botId="bot-1"
      botName="Juno"
      file={open.file}
      full={open.full}
      onFullChange={side.setFull}
      onFileChange={side.switchFile}
      onSkillAdded={side.skillAdded}
      onClose={side.close}
    />
  );
}
const open = async (file: OpenFile = 'skill:notes') => {
  render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <OppenheimerProvider app={app}>
          <Suspense>
            <Beside file={file} />
          </Suspense>
        </OppenheimerProvider>
      </QueryClientProvider>
    </StrictMode>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'open' }));
  await screen.findByRole('textbox');
};
const editor = () => {
  const view = EditorView.findFromDOM(screen.getByRole('textbox'));
  if (!view) throw new Error('no editor');
  return view;
};
const text = () => editor().state.sliceDoc();
const type = (insert: string) =>
  act(() => editor().dispatch({ changes: { from: editor().state.doc.length, insert } }));
const rewrite = (insert: string) =>
  act(() => editor().dispatch({ changes: { from: 0, to: editor().state.doc.length, insert } }));
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const pick = async (role: string, name: RegExp) => {
  press('bots.chat.file.more');
  fireEvent.click(await screen.findByRole(role, { name }));
};
const kept = (file: OpenFile) => fileDrafts.read(fileDraftId('bot-1', file));
const holdTheSave = () => {
  let release = () => {};
  waitsFor = new Promise((resolve) => {
    release = resolve;
  });
  return () => act(async () => release());
};

const SAVE = 'bots.chat.file.save';
const UNSAVED = 'bots.settings.instructions.unsaved';
const saved = (revision: number) => `bots.settings.instructions.saved ${revision}`;
const NEW = '# Triage\n\nSorts the inbox.\n\n1. Read it.';

beforeEach(() => {
  for (const file of ['skill:notes', 'skill:new', 'skill:made'] as const)
    fileDrafts.write(fileDraftId('bot-1', file), '');
  rows = [NOTES];
  refuses = null;
  waitsFor = null;
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  added.mockClear();
  updated.mockClear();
});

describe('a skill as a file', () => {
  it('saves only what changed, over the revision it was typed on', async () => {
    await open();
    expect(text()).toBe('# release-notes\n\nWrites the notes.\n\n1. List it.');
    expect(screen.getByText(saved(3))).toBeTruthy();
    type(' Twice.');
    expect(screen.getByText(UNSAVED)).toBeTruthy();
    const view = editor();
    press(SAVE);
    expect(await screen.findByText(saved(4))).toBeTruthy();
    expect(updated).toHaveBeenCalledExactlyOnceWith('bot-1', 'notes', {
      body: '1. List it. Twice.',
      baseRevision: 3,
    });
    expect(kept('skill:notes')).toBe('');
    expect(editor()).toBe(view);
  });

  it('says that somebody else saved it first, and keeps what was typed until it is reloaded', async () => {
    await open();
    type(' Mine.');
    refuses = Object.assign(new Error('changed'), {
      status: 409,
      code: 'BOTS_058',
      problem: { revision: 4 },
    });
    press(SAVE);
    expect(await screen.findByText('bots.settings.instructions.conflict 4')).toBeTruthy();
    expect(text()).toContain('Mine.');
    rows = [{ ...NOTES, body: '1. The bot wrote this.', revision: 4 }];
    press('bots.settings.instructions.reload');
    await waitFor(() => expect(text()).toContain('The bot wrote this.'));
    expect(screen.getByText(saved(4))).toBeTruthy();
  });

  it('says what is missing once a save is asked for, and stops once it is there', async () => {
    await open();
    rewrite('# release-notes\n\n1. List it.');
    const missing = 'bots.chat.file.skill.missing.body';
    expect(screen.queryByText(missing)).toBeNull();
    press(SAVE);
    expect(await screen.findByText(missing)).toBeTruthy();
    expect(updated).not.toHaveBeenCalled();
    type('\n\nDo it.');
    expect(screen.queryByText(missing)).toBeNull();
  });

  it('complains no more once the changes are given up', async () => {
    await open();
    rewrite('# release-notes');
    press(SAVE);
    await screen.findByText('bots.chat.file.skill.missing.description');
    await pick('menuitem', /discard/);
    expect(await screen.findByText(saved(3))).toBeTruthy();
    rewrite('# release-notes');
    expect(screen.queryByText(/missing/)).toBeNull();
  });

  it('saves who runs it, what tidying leaves alone and archiving from its menu', async () => {
    await open();
    await pick('menuitemradio', /onlyYou/);
    await waitFor(() =>
      expect(updated).toHaveBeenLastCalledWith('bot-1', 'notes', {
        userInvocable: true,
        modelInvocable: false,
      }),
    );
    await waitFor(() => expect(queryClient.isMutating() + queryClient.isFetching()).toBe(0));
    cleanup();
    await open();
    await pick('menuitemcheckbox', /pin/);
    await waitFor(() =>
      expect(updated).toHaveBeenLastCalledWith('bot-1', 'notes', { pinned: true }),
    );
    await waitFor(() => expect(queryClient.isMutating() + queryClient.isFetching()).toBe(0));
    cleanup();
    await open();
    await pick('menuitem', /archive/);
    expect(await screen.findByText('bots.chat.file.skill.archived')).toBeTruthy();
    expect(updated).toHaveBeenLastCalledWith('bot-1', 'notes', { pinned: false, archived: true });
    press('bots.settings.skills.archived.restore');
    await waitFor(() => expect(screen.queryByText('bots.chat.file.skill.archived')).toBeNull());
    expect(updated).toHaveBeenLastCalledWith('bot-1', 'notes', { archived: false });
  });

  it('says that a change from the menu failed', async () => {
    await open();
    refuses = Object.assign(new Error('down'), { status: 500 });
    await pick('menuitem', /archive/);
    expect(await screen.findByText('bots.settings.skills.updateFailed')).toBeTruthy();
  });

  it('is deleted with its draft, and closes; a delete called off leaves both', async () => {
    await open();
    type(' Mine.');
    await pick('menuitem', /skill\.delete/);
    fireEvent.click(await screen.findByRole('button', { name: 'common.cancel' }));
    expect(kept('skill:notes')).toContain('Mine.');
    await pick('menuitem', /skill\.delete/);
    fireEvent.click(await screen.findByRole('button', { name: 'bots.settings.skills.delete' }));
    expect(await screen.findByRole('button', { name: 'open' })).toBeTruthy();
    expect(kept('skill:notes')).toBe('');
  });

  it('says that it was deleted elsewhere, with what was typed still to copy', async () => {
    await open();
    type(' Mine.');
    rows = [];
    await act(() => queryClient.invalidateQueries());
    expect(await screen.findByText('bots.chat.file.skill.goneWithDraft')).toBeTruthy();
    expect(text()).toContain('Mine.');
    expect(screen.queryByRole('button', { name: SAVE })).toBeNull();
  });
});

describe('a new skill', () => {
  it('is saved once, and its file goes on as that skill with the same editor', async () => {
    await open('skill:new');
    expect(screen.getByText('bots.chat.file.skill.notSaved')).toBeTruthy();
    rewrite(NEW);
    const view = editor();
    const release = holdTheSave();
    press(SAVE);
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 's', ctrlKey: true });
    await waitFor(() => expect(added).toHaveBeenCalled());
    type(' Then sort it.');
    await release();
    await waitFor(() => expect(kept('skill:made')).toBe(`1\n${NEW} Then sort it.`));
    expect(added).toHaveBeenCalledExactlyOnceWith('bot-1', {
      name: 'triage',
      description: 'Sorts the inbox.',
      body: '1. Read it.',
    });
    expect(kept('skill:new')).toBe('');
    expect(editor()).toBe(view);
    expect(screen.getByRole('button', { name: 'triage' })).toBeTruthy();

    waitsFor = null;
    press(SAVE);
    expect(await screen.findByText(saved(2))).toBeTruthy();
    expect(updated).toHaveBeenCalledExactlyOnceWith('bot-1', 'made', {
      body: '1. Read it. Then sort it.',
      baseRevision: 1,
    });
  });

  it('is not saved while it still says what it opened on', async () => {
    await open('skill:new');
    type('Read it.');
    press(SAVE);
    expect(await screen.findByText('bots.chat.file.skill.missing.name')).toBeTruthy();
    expect(added).not.toHaveBeenCalled();
  });

  it('is saved though its editor closed meanwhile, and opens nothing by itself', async () => {
    await open('skill:new');
    rewrite(NEW);
    const release = holdTheSave();
    press(SAVE);
    await waitFor(() => expect(added).toHaveBeenCalled());
    press('bots.chat.file.close');
    await release();
    await waitFor(() => expect(kept('skill:new')).toBe(''));
    expect(screen.getByRole('button', { name: 'open' })).toBeTruthy();
  });

  it('keeps what was typed when the save fails', async () => {
    await open('skill:new');
    rewrite(NEW);
    refuses = Object.assign(new Error('down'), { status: 500 });
    press(SAVE);
    expect(await screen.findByText('bots.settings.skills.dialog.saveFailed')).toBeTruthy();
    expect(kept('skill:new')).toBe(`0\n${NEW}`);
  });
});
