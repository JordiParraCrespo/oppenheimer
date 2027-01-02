/**
 * The composer's optimistic save (`useUpdateBotOptimistically`): a pick shows
 * on the bot's detail before the API answers, and a refusal puts back what
 * that pick set and nothing else. The cache helpers the other bot mutations
 * share write in place, which `query-keys.spec.ts` and the screens cover.
 * A fact about the person is read by every bot of theirs, so a change to one
 * refreshes the other bots' memory too, and a bot's own fact only its own.
 * A read of the files that left before a save never puts the old text back.
 */

import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import type { SaveBotMemoryDto } from '@oppenheimer/shared/schemas/bot';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TOKENS } from '../../di/tokens';
import {
  BotDocumentEntity,
  BotEntity,
  BotMemoryFactEntity,
  type UpdateBotInput,
} from '../../modules/bots/bot.entity';
import type { BotsRepository } from '../../modules/bots/bots.repository';
import { botEntity } from '../../testing';
import { useBotSkillSave, useSuspenseBotSkills, useUpdateBotSkill } from '../bot-skills.queries';
import { botsKeys } from '../bots.keys';
import {
  useAddBotFact,
  useBotDocumentSave,
  useBotMemorySave,
  useDeleteBotFact,
  useRevertBotDocument,
  useSaveBotDocument,
  useSuspenseBot,
  useSuspenseBotDocuments,
  useUpdateBotFact,
  useUpdateBotOptimistically,
} from '../bots.queries';
import { fakeKernel } from './fake-kernel';

const at = new Date('2026-10-01T00:00:00Z');

function bot(fields: UpdateBotInput = {}): BotEntity {
  return botEntity({
    id: 'bot-1',
    name: fields.name ?? 'New Bot',
    avatarColor: fields.avatarColor ?? 'mint',
    provider: fields.provider ?? 'anthropic',
    model: fields.model === undefined ? null : fields.model,
    effort: fields.effort === undefined ? null : fields.effort,
    permission: fields.permission ?? 'auto',
    createdAt: at,
    updatedAt: at,
    lastActivityAt: at,
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

type BotsFake = Partial<Pick<BotsRepository, 'findById' | 'update'>>;

function setup(service: BotsFake) {
  const app = fakeKernel({ [TOKENS.BotsRepository]: service });
  // Fresh for the whole spec: no read on mount races the picks.
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  queryClient.setQueryData(botsKeys.detail('bot-1'), bot());
  function wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <OppenheimerProvider app={app}>{children}</OppenheimerProvider>
      </QueryClientProvider>
    );
  }
  const { result } = renderHook(
    () => ({ bot: useSuspenseBot('bot-1').data, update: useUpdateBotOptimistically() }),
    { wrapper },
  );
  return { result, queryClient };
}

describe('useUpdateBotOptimistically', () => {
  it('shows a pick on the bot before the API answers, then the bot the API answered with', async () => {
    const answer = deferred<BotEntity>();
    const { result } = setup({ findById: vi.fn(), update: vi.fn(() => answer.promise) });

    act(() => result.current.update.mutate({ id: 'bot-1', input: { model: 'claude-opus-5-5' } }));
    await waitFor(() => expect(result.current.bot.model).toBe('claude-opus-5-5'));
    expect(result.current.bot.initials).toBe('NB');
    expect(result.current.update.isPending).toBe(true);

    // The server records what it decided, which may differ from the guess.
    await act(async () => answer.resolve(bot({ model: 'claude-opus-5-5', effort: 'high' })));
    await waitFor(() => expect(result.current.bot.effort).toBe('high'));
  });

  it('puts a refused pick back, keeping a later pick still on its way', async () => {
    const answers = { model: deferred<BotEntity>(), permission: deferred<BotEntity>() };
    const update = vi.fn((_id: string, input: UpdateBotInput) =>
      'model' in input ? answers.model.promise : answers.permission.promise,
    );
    const { result } = setup({ findById: vi.fn(), update });

    act(() => result.current.update.mutate({ id: 'bot-1', input: { model: 'claude-opus-5-5' } }));
    act(() => result.current.update.mutate({ id: 'bot-1', input: { permission: 'full' } }));
    await act(async () => answers.model.reject(new Error('refused')));

    await waitFor(() => expect(result.current.bot.model).toBeNull());
    expect(result.current.bot.permission).toBe('full');
  });

  // What breaks this: Ask then Full pressed quickly, and the first answer drawn over the second.
  it('sends two picks of one field in turn, and draws only the last answer', async () => {
    const answers = [deferred<BotEntity>(), deferred<BotEntity>()];
    const update = vi.fn(
      () => answers[update.mock.calls.length - 1]?.promise ?? Promise.reject(new Error('a third')),
    );
    const { result } = setup({ findById: vi.fn(), update });
    const drawn: string[] = [];

    act(() => result.current.update.mutate({ id: 'bot-1', input: { permission: 'ask' } }));
    act(() => result.current.update.mutate({ id: 'bot-1', input: { permission: 'full' } }));
    await waitFor(() => expect(result.current.bot.permission).toBe('full'));
    expect(update).toHaveBeenCalledTimes(1);
    await act(async () => answers[0]?.resolve(bot({ permission: 'ask' })));
    drawn.push(result.current.bot.permission);
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    await act(async () => answers[1]?.resolve(bot({ permission: 'full', effort: 'high' })));
    await waitFor(() => expect(result.current.bot.effort).toBe('high'));
    expect([...drawn, result.current.bot.permission]).toEqual(['full', 'full']);
  });

  it('ends on what the bot is on when two picks of one field were both refused', async () => {
    const update = vi.fn(async () => Promise.reject(new Error('refused')));
    const { result } = setup({ findById: vi.fn(async () => bot()), update });
    act(() => result.current.update.mutate({ id: 'bot-1', input: { permission: 'ask' } }));
    act(() => result.current.update.mutate({ id: 'bot-1', input: { permission: 'full' } }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(result.current.bot.permission).toBe('auto'));
  });

  it('puts a pick back at once with the connection down, rather than leave it drawn', async () => {
    onlineManager.setOnline(false);
    try {
      const update = vi.fn(async () => Promise.reject(new Error('down')));
      const { result } = setup({ findById: vi.fn(), update });
      act(() => result.current.update.mutate({ id: 'bot-1', input: { permission: 'ask' } }));
      await waitFor(() => expect(result.current.update.isError).toBe(true));
      expect(result.current.bot.permission).toBe('auto');
    } finally {
      onlineManager.setOnline(true);
    }
  });

  // What breaks this: a level changed while the tools still stand where the old one put them.
  it('reads the tools’ permissions again once the level changed, and not for the rest', async () => {
    const update = vi.fn(async (_id: string, input: UpdateBotInput) => bot(input));
    const { result, queryClient } = setup({ findById: vi.fn(), update });
    const key = botsKeys.permissions('bot-1');
    queryClient.setQueryData(key, {});
    const stale = () => queryClient.getQueryState(key)?.isInvalidated;

    await act(() => result.current.update.mutateAsync({ id: 'bot-1', input: { name: 'Vera' } }));
    expect(stale()).toBe(false);
    await act(() =>
      result.current.update.mutateAsync({ id: 'bot-1', input: { permission: 'full' } }),
    );
    expect(stale()).toBe(true);
  });
});

describe('a fact about the person', () => {
  const fact = (scope: 'bot' | 'person', botId = 'bot-1') =>
    new BotMemoryFactEntity(
      'f-1',
      'Prefers squash merges.',
      'user',
      'profile',
      scope,
      botId,
      at,
      at,
    );

  function setupFacts(saved: BotMemoryFactEntity, cached: BotMemoryFactEntity) {
    const updateFact = vi.fn(async () => saved);
    const removeFact = vi.fn(async () => {});
    const app = fakeKernel({ [TOKENS.BotsRepository]: { updateFact, removeFact } });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
    });
    queryClient.setQueryData(botsKeys.memoryList('bot-1'), [cached]);
    // The sibling read the shared fact earlier.
    queryClient.setQueryData(botsKeys.memoryList('bot-2'), [cached]);
    function wrapper({ children }: { children: ReactNode }) {
      return (
        <QueryClientProvider client={queryClient}>
          <OppenheimerProvider app={app}>{children}</OppenheimerProvider>
        </QueryClientProvider>
      );
    }
    const { result } = renderHook(
      () => ({ update: useUpdateBotFact(), remove: useDeleteBotFact() }),
      { wrapper },
    );
    const stale = (id: string) =>
      queryClient.getQueryState(botsKeys.memoryList(id))?.isInvalidated ?? false;
    return { result, stale };
  }

  it('refreshes the other bots’ memory when it moves in or out of the person’s scope', async () => {
    const { result, stale } = setupFacts(fact('bot'), fact('person'));
    await act(() =>
      result.current.update.mutateAsync({ id: 'bot-1', factId: 'f-1', scope: 'bot' }),
    );
    expect(stale('bot-2')).toBe(true);
  });

  it('refreshes them when a shared fact is forgotten, and not for the bot’s own fact', async () => {
    const shared = setupFacts(fact('person'), fact('person'));
    await act(() => shared.result.current.remove.mutateAsync({ id: 'bot-1', factId: 'f-1' }));
    expect(shared.stale('bot-2')).toBe(true);

    const own = setupFacts(fact('bot'), fact('bot'));
    await act(() =>
      own.result.current.update.mutateAsync({ id: 'bot-1', factId: 'f-1', content: 'Rebase.' }),
    );
    expect(own.stale('bot-2')).toBe(false);
  });
});

// What breaks this: a new fact drawn last, and a line then typed under it stored on top with it.
it('has a fact that was just added on top, as the API reads it', async () => {
  const fact = (id: string) =>
    new BotMemoryFactEntity(id, id, 'user', 'profile', 'bot', 'bot-1', at, at);
  const app = fakeKernel({ [TOKENS.BotsRepository]: { addFact: async () => fact('new') } });
  const queryClient = new QueryClient();
  queryClient.setQueryData(botsKeys.memoryList('bot-1'), [fact('a'), fact('b')]);
  const { result } = renderHook(() => useAddBotFact(), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={queryClient}>
        <OppenheimerProvider app={app}>{children}</OppenheimerProvider>
      </QueryClientProvider>
    ),
  });
  await act(() => result.current.mutateAsync({ id: 'bot-1', content: 'new' }));
  const facts = queryClient.getQueryData<BotMemoryFactEntity[]>(botsKeys.memoryList('bot-1'));
  expect(facts?.map(({ id }) => id)).toEqual(['new', 'a', 'b']);
});

describe('the memory saved as one document', () => {
  const fact = (id: string, scope: 'bot' | 'person' = 'bot') =>
    new BotMemoryFactEntity(id, id, 'user', 'profile', scope, 'bot-1', at, at);

  const saved = (removed: string) =>
    savedAs([fact('left')], [fact('own'), fact('shared', 'person')], removed);

  async function savedAs(
    answer: BotMemoryFactEntity[],
    cached: BotMemoryFactEntity[],
    removed: string,
    lines: Partial<SaveBotMemoryDto> = {},
  ) {
    const app = fakeKernel({
      [TOKENS.BotsRepository]: { saveMemory: async () => answer },
    });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
    });
    queryClient.setQueryData(botsKeys.memoryList('bot-1'), cached);
    queryClient.setQueryData(botsKeys.memoryList('bot-2'), cached);
    const { result } = renderHook(() => useBotMemorySave('bot-1'), {
      wrapper: ({ children }) => (
        <QueryClientProvider client={queryClient}>
          <OppenheimerProvider app={app}>{children}</OppenheimerProvider>
        </QueryClientProvider>
      ),
    });
    const save = {
      changed: [],
      added: [],
      removed: [{ id: removed, seenAt: at.toISOString() }],
      ...lines,
    };
    await act(() => result.current.save.mutateAsync({ id: 'bot-1', save }));
    return {
      kept: queryClient.getQueryData<BotMemoryFactEntity[]>(botsKeys.memoryList('bot-1')),
      siblingStale: queryClient.getQueryState(botsKeys.memoryList('bot-2'))?.isInvalidated,
    };
  }

  it('is what the API answered, and read again on the other bots only for a shared fact', async () => {
    const own = await saved('own');
    expect(own.kept?.map(({ id }) => id)).toEqual(['left', 'shared']);
    expect(own.siblingStale).toBe(false);
    expect((await saved('shared')).siblingStale).toBe(true);
  });

  // What breaks this: a changed fact listed twice or moved to the top, or one the bot learned meanwhile dropped.
  it('puts a changed fact in its place and what was added first', async () => {
    const reworded = new BotMemoryFactEntity('b', 'New', 'user', 'log', 'bot', 'bot-1', at, at);
    const now = await savedAs([fact('n'), reworded], [fact('a'), fact('b'), fact('c')], 'c');
    expect(now.kept?.map(({ content }) => content)).toEqual(['n', 'a', 'New']);
  });

  // What breaks this: a saved line that jumps to the top, and is back in its place only at the next read.
  it('has each line where the save put it', async () => {
    const line = { tier: 'profile', content: 'x' } as const;
    const now = await savedAs([fact('n'), fact('a')], [fact('a'), fact('b'), fact('c')], 'c', {
      changed: [{ ...line, id: 'a', seenAt: at.toISOString(), after: 'b' }],
      added: [{ ...line, id: 'n', after: 'a' }],
    });
    expect(now.kept?.map(({ id }) => id)).toEqual(['b', 'a', 'n']);
  });
});

describe('a bot’s files, saved and reverted', () => {
  afterEach(() => onlineManager.setOnline(true));

  const file = (name: 'soul' | 'instructions', content: string, revision: number) =>
    new BotDocumentEntity(name, content, revision, 'user', at);
  const list = botsKeys.documentList('bot-1');
  const read = [file('soul', 'Old', 3), file('instructions', '# Job', 9)];
  const input = { id: 'bot-1', name: 'soul', input: { content: 'New', baseRevision: 3 } } as const;

  function setupFiles(repository: Partial<BotsRepository>) {
    const app = fakeKernel({ [TOKENS.BotsRepository]: repository });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
    });
    queryClient.setQueryData(list, read);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>
        <OppenheimerProvider app={app}>{children}</OppenheimerProvider>
      </QueryClientProvider>
    );
    return { queryClient, wrapper };
  }

  it('keeps the saved text when a read that left before it answers after it', async () => {
    const early = deferred<BotDocumentEntity[]>();
    const later = deferred<BotDocumentEntity[]>();
    const findDocuments = vi.fn().mockReturnValueOnce(early.promise).mockReturnValue(later.promise);
    const { queryClient, wrapper } = setupFiles({
      findDocuments,
      saveDocument: async () => file('soul', 'New', 4),
    });
    const { result } = renderHook(
      () => ({ files: useSuspenseBotDocuments('bot-1').data, save: useSaveBotDocument() }),
      { wrapper },
    );
    const texts = () => result.current.files.map((each) => each.content);
    act(() => void queryClient.invalidateQueries({ queryKey: list }));
    await waitFor(() => expect(findDocuments).toHaveBeenCalledTimes(1));

    await act(() => result.current.save.mutateAsync(input));
    await waitFor(() => expect(texts()).toEqual(['New', '# Job']));
    await act(async () => early.resolve(read));
    expect(texts()).toEqual(['New', '# Job']);

    // What the dropped read would have told of the other file still comes.
    await act(async () =>
      later.resolve([file('soul', 'New', 4), file('instructions', '# Jobs', 10)]),
    );
    await waitFor(() => expect(texts()).toEqual(['New', '# Jobs']));
  });

  it('keeps it too when the file was closed by then, and reads it again once opened', async () => {
    const early = deferred<BotDocumentEntity[]>();
    const findDocuments = vi.fn(() => early.promise);
    const { queryClient, wrapper } = setupFiles({
      findDocuments,
      saveDocument: async () => file('soul', 'New', 4),
    });
    const files = renderHook(() => useSuspenseBotDocuments('bot-1'), { wrapper });
    const { result } = renderHook(() => useSaveBotDocument(), { wrapper });
    act(() => void queryClient.invalidateQueries({ queryKey: list }));
    await waitFor(() => expect(findDocuments).toHaveBeenCalledTimes(1));
    files.unmount();

    await act(() => result.current.mutateAsync(input));
    await act(async () => early.resolve(read));
    expect(queryClient.getQueryData<BotDocumentEntity[]>(list)?.[0]?.content).toBe('New');
    expect(queryClient.getQueryState(list)?.isInvalidated).toBe(true);
  });

  it('reads the files again as the connection returns, after a read that failed without it', async () => {
    const findDocuments = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue([file('soul', 'New', 4)]);
    const { queryClient, wrapper } = setupFiles({ findDocuments });
    const { result } = renderHook(() => useSuspenseBotDocuments('bot-1'), { wrapper });
    onlineManager.setOnline(false);
    await act(() => queryClient.invalidateQueries({ queryKey: list }));
    await waitFor(() => expect(result.current.error).not.toBeNull());

    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(result.current.data[0]?.content).toBe('New'));
    expect(result.current.error).toBeNull();
  });

  it('reads the skills again as the connection returns, after a read that failed without it', async () => {
    const findSkills = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue([]);
    const { queryClient, wrapper } = setupFiles({ findSkills });
    queryClient.setQueryData(botsKeys.skillList('bot-1'), []);
    const { result } = renderHook(() => useSuspenseBotSkills('bot-1'), { wrapper });
    onlineManager.setOnline(false);
    await act(() => queryClient.invalidateQueries({ queryKey: botsKeys.skillList('bot-1') }));
    await waitFor(() => expect(result.current.error).not.toBeNull());

    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(result.current.error).toBeNull());
  });

  // What breaks this: a write that waits, said to be on its way, and sent later over newer words.
  it('fails at once with the connection down, saving or reverting', async () => {
    onlineManager.setOnline(false);
    const offline = () => Promise.reject(new Error('offline'));
    const { wrapper } = setupFiles({ saveDocument: offline, revert: offline });
    const { result } = renderHook(
      () => ({ file: useBotDocumentSave('bot-1', 'soul'), revert: useRevertBotDocument() }),
      { wrapper },
    );
    act(() => {
      result.current.file.save.mutate(input);
      result.current.revert.mutate({ id: 'bot-1', name: 'soul', revision: 1 });
    });
    await waitFor(() => expect(result.current.file.save.isError).toBe(true));
    await waitFor(() => expect(result.current.revert.isError).toBe(true));
    expect(result.current.file.saving).toBe(false);
  });

  it('says that a skill is being saved of that skill alone', async () => {
    const { wrapper } = setupFiles({ updateSkill: () => new Promise(() => {}) });
    const { result } = renderHook(
      () => ({
        one: useBotSkillSave('bot-1', 's1'),
        other: useBotSkillSave('bot-1', 's2'),
        added: useBotSkillSave('bot-1', null),
      }),
      { wrapper },
    );
    act(() =>
      result.current.one.save.mutate({ skillId: 's1', change: { body: 'x', baseRevision: 1 } }),
    );
    await waitFor(() => expect(result.current.one.saving).toBe(true));
    expect(result.current.other.saving).toBe(false);
    expect(result.current.added.saving).toBe(false);
  });

  it('fails a change to a skill at once with the connection down', async () => {
    onlineManager.setOnline(false);
    const offline = () => Promise.reject(new Error('offline'));
    const { wrapper } = setupFiles({ updateSkill: offline });
    const { result } = renderHook(
      () => ({ words: useBotSkillSave('bot-1', 's1'), menu: useUpdateBotSkill() }),
      { wrapper },
    );
    act(() => {
      result.current.words.save.mutate({ skillId: 's1', change: { body: 'x', baseRevision: 1 } });
      result.current.menu.mutate({ id: 'bot-1', skillId: 's1', pinned: true });
    });
    await waitFor(() => expect(result.current.words.save.isError).toBe(true));
    await waitFor(() => expect(result.current.menu.isError).toBe(true));
    expect(result.current.words.saving).toBe(false);
  });
});
