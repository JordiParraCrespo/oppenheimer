import { BotMemoryFactEntity } from '@oppenheimer/frontend-consumer';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BotPanelMemoryCount } from '../screens/bot-chat/bot-chat-pane/bot-activity-panel/bot-panel-memory-count';
import {
  keptMemoryDraft,
  memoryDrafts,
  NO_DRAFT,
} from '../screens/bot-chat/bot-chat-pane/lib/memory-draft';

/**
 * The memory's cover on its one fast clock: a keystroke in MEMORY.md, which
 * rewrites the draft kept on the device while the cover stays mounted beside
 * it. The cover says "unsaved" or how many facts there are, so it renders when
 * that answer moves, not once per keystroke. What breaks this: reading the
 * draft's whole text in the cover (`useStoredText`) to work out one boolean.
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
    return null;
  },
}));

const NOW = new Date('2027-01-02T09:00:00Z');
const facts = vi.hoisted(() => ({ rows: [] as BotMemoryFactEntity[] }));

vi.mock('@oppenheimer/frontend-consumer/react', async (original) => ({
  ...(await original<typeof import('@oppenheimer/frontend-consumer/react')>()),
  useSuspenseBotMemory: () => ({ data: facts.rows, error: null }),
}));

function draftOf(botId: string, text: string) {
  const line = { content: text, tier: 'profile' as const };
  act(() => memoryDrafts.write(botId, keptMemoryDraft({ ...NO_DRAFT, added: { mine: line } })));
}

function mount() {
  render(<BotPanelMemoryCount botId="bot-1" onOpen={() => {}} />);
}

beforeEach(() => {
  renders.cover = [];
  facts.rows = [
    new BotMemoryFactEntity(
      'f1',
      'Prefers squash merges',
      'user',
      'profile',
      'bot',
      'bot-1',
      NOW,
      NOW,
    ),
  ];
  memoryDrafts.write('bot-1', '');
  memoryDrafts.write('bot-2', '');
});

afterEach(() => {
  cleanup();
  memoryDrafts.write('bot-1', '');
  memoryDrafts.write('bot-2', '');
});

describe('BotPanelMemoryCount render budget', () => {
  it('renders the cover once when a draft begins, and not again for each keystroke', () => {
    mount();
    expect(renders.cover).toEqual([false]);

    const word = 'Half a line';
    for (let end = 1; end <= word.length; end += 1) draftOf('bot-1', word.slice(0, end));

    expect(renders.cover).toEqual([false, true]);
  });

  it('renders it back once the draft is dropped', () => {
    draftOf('bot-1', 'Half');
    mount();
    act(() => memoryDrafts.write('bot-1', ''));

    expect(renders.cover).toEqual([true, false]);
  });

  it('does not render for another bot’s draft', () => {
    mount();
    draftOf('bot-2', 'Someone else’s line');

    expect(renders.cover).toEqual([false]);
  });
});
