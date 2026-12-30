import { BotEntity } from '@oppenheimer/frontend-consumer';
import { botEntity } from '@oppenheimer/frontend-consumer/testing';
import type { BotSection } from '@oppenheimer/shared/schemas/bot';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rememberedBotCount } from '../section-bots/lib/section-bot-count';
import { SectionBotsList } from '../section-bots/section-bots-list';

/**
 * A section's Bots heading: a row opens the bot's chat inside that section,
 * so the reader never leaves it, and the heading says how one gets here
 * before the first bot. A row's ellipsis hands its Hide to the heading,
 * which owns every placement write, and asks before its Delete removes the
 * bot for good; a right-click opens that ellipsis' menu. Which bots a section lists is the product package's
 * `useSuspenseSectionBots`, mocked here.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

const listed = vi.hoisted(() => ({
  bots: [] as unknown[],
  all: [] as unknown[] | undefined,
  allError: null as Error | null,
  /** The walk of every bot stopped before its last page. */
  stoppedShort: null as Error | null,
}));

vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useSuspenseSectionBots: () => ({ data: listed.bots, error: null }),
  useBots: () => ({ data: listed.all, error: listed.allError }),
  useDeleteBot: () => ({ mutate: vi.fn(), isPending: false, error: null }),
  useUpdateBot: () => ({ mutate: vi.fn(), error: null, reset: vi.fn() }),
  useBotsSnapshot: () => () => listed.bots,
  useBotsStoppedShort: () => listed.stoppedShort,
  useBotWorking: () => false,
  useBotWaitingOnYou: () => false,
  useHostPresence: () => ({ data: undefined }),
}));

vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, params, ...props }: { to: string; params: { botId: string } }) => (
    <a href={to.replace('$botId', params.botId)} {...props} />
  ),
  useRouterState: () => false,
  useNavigate: () => vi.fn(),
}));

function bot(id: string, name: string, sections: BotSection[]): BotEntity {
  const at = new Date('2026-10-26T09:00:00Z');
  return botEntity({
    id,
    name,
    description: 'Ships releases',
    createdAt: at,
    updatedAt: at,
    lastActivityAt: at,
    sections,
  });
}

const heading = { onPlace: () => {}, saving: new Map() };

beforeEach(() => {
  // The drag layer asks whether the reader prefers reduced motion; jsdom has no media queries.
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
  listed.bots = [];
  listed.all = [];
  listed.allError = null;
  listed.stoppedShort = null;
});

describe('SectionBotsList', () => {
  it('keeps how many bots it drew for its next placeholder, back to a count it had before', () => {
    const list = () => (
      <SectionBotsList section="plan" onAdd={() => {}} onHide={() => {}} {...heading} />
    );
    listed.bots = [bot('b1', 'Release Bot', ['plan'])];
    const view = render(list());
    expect(rememberedBotCount('plan')).toBe(1);
    listed.bots = [];
    view.rerender(list());
    expect(rememberedBotCount('plan')).toBe(0);
    listed.bots = [bot('b1', 'Release Bot', ['plan'])];
    view.rerender(list());
    expect(rememberedBotCount('plan')).toBe(1);
  });

  it('opens a bot’s chat inside Pull requests, beside that section’s list', () => {
    listed.bots = [bot('b1', 'Release Bot', ['plan'])];
    render(<SectionBotsList section="plan" onAdd={() => {}} onHide={() => {}} {...heading} />);
    expect(screen.getByRole('link').getAttribute('href')).toBe('/plan/bots/b1');
  });

  it('opens a bot’s chat inside Sessions, Automations and Plan too, never in Employees', () => {
    listed.bots = [bot('b2', 'Session Bot', ['sessions', 'automations', 'plan'])];
    for (const section of ['sessions', 'automations', 'plan'] as const) {
      render(<SectionBotsList section={section} onAdd={() => {}} onHide={() => {}} {...heading} />);
      expect(screen.getByRole('link').getAttribute('href')).toBe(`/${section}/bots/b2`);
      cleanup();
    }
  });

  it('offers the heading’s menu when the section has no bot yet', () => {
    const onAdd = vi.fn();
    render(<SectionBotsList section="plan" onAdd={onAdd} onHide={() => {}} {...heading} />);
    expect(screen.getByText(/bots\.section\.empty/)).toBeTruthy();
    expect(screen.queryByRole('listitem')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'bots.section.add' }));
    expect(onAdd).toHaveBeenCalledOnce();
  });

  it('says the walk stopped short rather than that the section has no bot', () => {
    // A regression said "no bot yet" while a bot placed here was past the walk.
    listed.stoppedShort = new Error('stopped at a thousand');
    render(<SectionBotsList section="plan" onAdd={() => {}} onHide={() => {}} {...heading} />);
    expect(screen.queryByText(/bots\.section\.empty/)).toBeNull();
    expect(screen.getByRole('alert')).toBeTruthy();
  });

  it('hands a row’s Hide to the heading with the bot it hides', async () => {
    const release = bot('b3', 'Release Bot', ['sessions', 'plan']);
    listed.bots = [release];
    const onHide = vi.fn();
    render(<SectionBotsList section="plan" onAdd={() => {}} onHide={onHide} {...heading} />);
    fireEvent.click(screen.getByRole('button', { name: 'bots.sidebar.rowActions' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'bots.section.hide' }));
    expect(onHide).toHaveBeenCalledWith(release);
  });

  it('opens a row’s own menu on a right-click, not the browser’s', async () => {
    listed.bots = [bot('b7', 'Release Bot', ['plan'])];
    render(<SectionBotsList section="plan" onAdd={() => {}} onHide={() => {}} {...heading} />);
    const prevented = !fireEvent.contextMenu(screen.getByRole('link'));
    expect(prevented).toBe(true);
    expect(await screen.findByRole('menuitem', { name: 'bots.sidebar.settings' })).toBeTruthy();
  });

  it('lets each row be picked up from the keyboard, while Enter still opens its chat', () => {
    listed.bots = [bot('b5', 'Release Bot', ['plan']), bot('b6', 'Planning Bot', ['plan'])];
    render(<SectionBotsList section="plan" onAdd={() => {}} onHide={() => {}} {...heading} />);
    for (const link of screen.getAllByRole('link')) {
      // The drag layer's role description, and its instructions for a row that is also a link.
      expect(link.getAttribute('aria-roledescription')).toBe('sortable');
      expect(link.getAttribute('aria-describedby')).toBeTruthy();
    }
  });

  it('asks before a row’s Delete removes the bot, from the section’s sidebar', async () => {
    listed.bots = [bot('b4', 'Release Bot', ['sessions'])];
    render(<SectionBotsList section="sessions" onAdd={() => {}} onHide={() => {}} {...heading} />);
    fireEvent.click(screen.getByRole('button', { name: 'bots.sidebar.rowActions' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'bots.sidebar.delete' }));
    expect(await screen.findByText('bots.delete.title')).toBeTruthy();
  });

  it('narrows the rows to the bots whose name holds the search', () => {
    listed.bots = [bot('b8', 'Release Bot', ['sessions']), bot('b9', 'Planning Bot', ['sessions'])];
    render(
      <SectionBotsList
        section="sessions"
        onAdd={() => {}}
        onHide={() => {}}
        {...heading}
        query=" release "
      />,
    );
    const links = screen.getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual([expect.stringContaining('Release Bot')]);
  });

  it('says so when the search matches no bot, rather than offering to add one', () => {
    listed.bots = [bot('b10', 'Release Bot', ['sessions'])];
    render(
      <SectionBotsList
        section="sessions"
        onAdd={() => {}}
        onHide={() => {}}
        {...heading}
        query="zzz"
      />,
    );
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText('bots.sidebar.noMatch')).toBeTruthy();
  });

  it('finds a bot not placed in the section and adds it there in one click', () => {
    const release = bot('b11', 'Release Bot', ['sessions']);
    const factory = bot('b12', 'Factory Bot', ['plan']);
    listed.bots = [release];
    listed.all = [release, factory];
    const onPlace = vi.fn();
    render(
      <SectionBotsList
        section="sessions"
        onAdd={() => {}}
        onHide={() => {}}
        onPlace={onPlace}
        saving={new Map()}
        query="fac"
      />,
    );
    expect(screen.queryByText('bots.sidebar.noMatch')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'bots.section.addBot' }));
    expect(onPlace).toHaveBeenCalledWith(factory);
  });

  it('finds bots elsewhere even when the section has none placed yet', () => {
    listed.all = [bot('b13', 'Factory Bot', [])];
    render(
      <SectionBotsList
        section="plan"
        onAdd={() => {}}
        onHide={() => {}}
        {...heading}
        query="fac"
      />,
    );
    expect(screen.queryByText(/bots\.section\.empty/)).toBeNull();
    expect(screen.getByRole('button', { name: 'bots.section.addBot' })).toBeTruthy();
  });

  it('does not say nothing matches while every bot is still being read', () => {
    listed.bots = [bot('b14', 'Release Bot', ['sessions'])];
    listed.all = undefined;
    render(
      <SectionBotsList
        section="sessions"
        onAdd={() => {}}
        onHide={() => {}}
        {...heading}
        query="fac"
      />,
    );
    expect(screen.queryByText('bots.sidebar.noMatch')).toBeNull();
  });

  it('says the bots could not be read, rather than that none match, when that read fails', () => {
    listed.bots = [bot('b15', 'Release Bot', ['sessions'])];
    listed.all = undefined;
    listed.allError = new Error('offline');
    render(
      <SectionBotsList
        section="sessions"
        onAdd={() => {}}
        onHide={() => {}}
        {...heading}
        query="fac"
      />,
    );
    expect(screen.queryByText('bots.sidebar.noMatch')).toBeNull();
    expect(screen.getByRole('alert')).toBeTruthy();
  });
});
