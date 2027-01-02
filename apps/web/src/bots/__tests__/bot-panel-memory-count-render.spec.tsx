import { BotMemoryFactEntity } from '@oppenheimer/frontend-consumer';
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { Suspense } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kernelResolving } from '../../__tests__/support/kernel';
import { BotPanelMemoryCount } from '../screens/bot-chat/bot-chat-pane/bot-activity-panel/bot-panel-memory-count';
import {
  keptMemoryDraft,
  memoryDrafts,
  NO_DRAFT,
} from '../screens/bot-chat/bot-chat-pane/lib/memory-draft';

/**
 * The memory's cover on its two clocks: a keystroke in MEMORY.md, which
 * rewrites the draft kept on the device while the cover stays mounted beside
 * it, and a refetch of the facts (the bot learns something meanwhile). The
 * cover says "unsaved" or how many facts there are, so it renders when that
 * answer moves, not once per keystroke, and not for a refetch that changed no
 * fact. What breaks this: reading the draft's whole text in the cover
 * (`useStoredText`) to work out one boolean, or facts that lose their identity
 * on a refetch.
 *
 * The renders are counted at `BotMemoryCard`, the cover itself.
 */

vi.mock('react-i18next', async (original) => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key, i18n: { resolvedLanguage: 'en' } }),
}));

const renders = vi.hoisted(() => ({ cover: [] as boolean[] }));

vi.mock('../components/bot-memory-card', () => ({
  BotMemoryCard: ({ unsaved }: { unsaved?: boolean }) => {
    renders.cover.push(unsaved ?? false);
    return <span>cover</span>;
  },
}));

const NOW = new Date('2027-01-02T09:00:00Z');
const fact = (content: string) =>
  new BotMemoryFactEntity('f1', content, 'user', 'profile', 'bot', 'bot-1', NOW, NOW);

/** What the API answers for the bot's memory; a spec changes it before a refetch. */
let answer: BotMemoryFactEntity[] = [];
const app = kernelResolving(() => ({ findMemory: async () => answer }));
let queryClient: QueryClient;

function draftOf(botId: string, text: string) {
  const line = { content: text, tier: 'profile' as const };
  act(() => memoryDrafts.write(botId, keptMemoryDraft({ ...NO_DRAFT, added: { mine: line } })));
}

async function mount() {
  render(
    <QueryClientProvider client={queryClient}>
      <OppenheimerProvider app={app}>
        <Suspense fallback={null}>
          <BotPanelMemoryCount botId="bot-1" onOpen={() => {}} />
        </Suspense>
      </OppenheimerProvider>
    </QueryClientProvider>,
  );
  await screen.findByText('cover');
}

/** Refetches the facts, then lets the answer reach the cover: the query client tells its readers on a timer. */
async function refetch() {
  await act(async () => {
    await queryClient.refetchQueries();
    await new Promise((settled) => setTimeout(settled, 50));
  });
}

beforeEach(() => {
  renders.cover = [];
  answer = [fact('Prefers squash merges')];
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  memoryDrafts.write('bot-1', '');
  memoryDrafts.write('bot-2', '');
});

afterEach(() => {
  cleanup();
  queryClient.clear();
  memoryDrafts.write('bot-1', '');
  memoryDrafts.write('bot-2', '');
});

describe('BotPanelMemoryCount render budget', () => {
  it('renders the cover once when a draft begins, and not again for each keystroke', async () => {
    await mount();
    expect(renders.cover).toEqual([false]);

    const word = 'Half a line';
    for (let end = 1; end <= word.length; end += 1) draftOf('bot-1', word.slice(0, end));

    expect(renders.cover).toEqual([false, true]);
  });

  it('renders it back once the draft is dropped', async () => {
    draftOf('bot-1', 'Half');
    await mount();
    act(() => memoryDrafts.write('bot-1', ''));

    expect(renders.cover).toEqual([true, false]);
  });

  it('does not render for another bot’s draft', async () => {
    await mount();
    draftOf('bot-2', 'Someone else’s line');

    expect(renders.cover).toEqual([false]);
  });

  it('does not render for a refetch that changed no fact, and renders once for one that did', async () => {
    await mount();
    answer = [fact('Prefers squash merges')];
    await refetch();
    expect(renders.cover).toEqual([false]);

    answer = [fact('Prefers rebase merges')];
    await refetch();
    expect(renders.cover).toEqual([false, false]);
  });
});
