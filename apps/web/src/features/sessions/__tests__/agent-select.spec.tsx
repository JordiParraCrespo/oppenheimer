import { AgentSelect } from '@oppenheimer/frontend-web';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { toEngineAgents } from '../lib/session-options';

/**
 * Claude Code's earlier generations sit behind "More models", the way
 * Claude's own picker keeps them, so the tab stays the four current models.
 * What breaks this: the legacy rows listed with the current ones, or hidden
 * where a search or a session already on one cannot reach them.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  // The kit's i18n concern registers itself on import.
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

afterEach(cleanup);

function open(model: string) {
  const onValueChange = vi.fn();
  const onConfigure = vi.fn();
  render(
    <AgentSelect
      agents={toEngineAgents(false, null)}
      value={{ agent: 'claude-code', model }}
      onValueChange={onValueChange}
      favourites={[]}
      onFavouritesChange={vi.fn()}
      effort={null}
      onEffortChange={vi.fn()}
      onConfigure={onConfigure}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'common.launch.agent.label' }));
  return { onValueChange, onConfigure };
}

const options = () => screen.getAllByRole('option').map((option) => option.textContent);
const more = () => screen.getByRole('button', { name: 'common.launch.agent.moreModels' });

describe('the engine button’s Claude Code tab', () => {
  it('lists the current models, and the earlier ones in a list beside More models', () => {
    const { onValueChange } = open('claude-opus-5-5');
    expect(options()).toEqual(['Opus 5.6', 'Opus 5.5', 'Fable 5.2', 'Sonnet 5.6', 'Haiku 5.5']);
    expect(more().getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(more());
    // Beside the list, not in it: the tab still lists the current models.
    expect(options()).toEqual(['Opus 5.6', 'Opus 5.5', 'Fable 5.2', 'Sonnet 5.6', 'Haiku 5.5']);
    const earlier = screen.getByRole('menu', { name: 'common.launch.agent.moreModels' });
    expect(
      Array.from(earlier.querySelectorAll('[role="menuitemradio"]')).map(
        (item) => item.textContent,
      ),
    ).toEqual([
      'Sonnet 5.5',
      'Fable 5.1',
      'Haiku 4.5',
      'Sonnet 5',
      'Opus 5',
      'Fable 5',
      'Opus 4.8',
      'Opus 4.7',
      'Opus 4.6',
      'Sonnet 4.6',
    ]);

    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Opus 4.8' }));
    expect(onValueChange).toHaveBeenCalledWith({ agent: 'claude-code', model: 'claude-opus-4-8' });
  });

  it('names the earlier model the session runs on More models, and checks it beside', () => {
    open('claude-sonnet-4-6');
    expect(more().textContent).toContain('Sonnet 4.6');
    fireEvent.click(more());
    expect(
      screen.getByRole('menuitemradio', { name: 'Sonnet 4.6' }).getAttribute('aria-checked'),
    ).toBe('true');
  });

  /** Opened by the keys, the focus goes into the list; ← brings it back to the search. */
  it('walks the earlier models from the keys and comes back with ←', async () => {
    const { onValueChange } = open('claude-opus-5-5');
    const search = document.activeElement as HTMLInputElement;
    for (let step = 0; step < 5; step++) fireEvent.keyDown(search, { key: 'ArrowDown' });
    fireEvent.keyDown(search, { key: 'ArrowRight' });
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Sonnet 5.5'));

    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowDown' });
    expect(document.activeElement?.textContent).toBe('Fable 5.1');
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowLeft' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(search);

    fireEvent.keyDown(search, { key: 'ArrowRight' });
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Sonnet 5.5'));
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowUp' });
    fireEvent.click(document.activeElement as HTMLElement);
    expect(onValueChange).toHaveBeenCalledWith({
      agent: 'claude-code',
      model: 'claude-sonnet-4-6',
    });
  });

  /** A search hides More models; clearing it must not bring the list back with no pointer on the row. */
  it('closes the earlier models when the search is typed, and keeps them closed once cleared', () => {
    open('claude-opus-5-5');
    fireEvent.pointerEnter(more());
    expect(screen.getByRole('menu')).toBeTruthy();
    const search = screen.getByRole('combobox');
    fireEvent.change(search, { target: { value: 'op' } });
    fireEvent.change(search, { target: { value: '' } });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('finds an earlier model by search without opening More models', () => {
    open('claude-opus-5-5');
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'opus 4' } });
    expect(options()).toEqual(['Opus 4.8', 'Opus 4.7', 'Opus 4.6']);
  });
});

/**
 * The gear at the end of the strip is how a reader with too many tabs finds
 * Settings → Agents from the picker itself. What breaks this: the gear drawn
 * as a tab (it would steal a tab's arrow-key place), or left open over the
 * page it navigates to.
 */
describe('the engine popup’s configure glyph', () => {
  it('sits outside the tabs, calls through and closes the popup', () => {
    const { onConfigure } = open('claude-opus-5-5');
    const gear = screen.getByRole('button', { name: 'common.launch.agent.configure' });

    expect(screen.getAllByRole('tab').includes(gear)).toBe(false);
    fireEvent.click(gear);
    expect(onConfigure).toHaveBeenCalledOnce();
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  /**
   * A favourite's star sits in the row beside the model, inside the list
   * that walks the models with the arrows. Enter on the star is the star's:
   * a regression let the list take it and switch to the highlighted model.
   */
  it('leaves Enter on a star to the star, and switches no model', () => {
    const { onValueChange } = open('claude-opus-5-5');
    const star = screen.getAllByRole('button', { pressed: false })[1];
    star.focus();
    fireEvent.keyDown(star, { key: 'Enter' });
    expect(onValueChange).not.toHaveBeenCalled();
  });
});

/**
 * The tab strip answers the arrows as it reads: with nothing typed, ← and →
 * step through the tabs, wrapping at the ends, and → on a closed More models
 * opens it. A typed search spans every tab, so there they stay the caret's.
 * What breaks this: the arrows lost to the caret on an empty search, leaving
 * the reader reaching for the pointer to change agent.
 */
describe('the engine popup’s arrow keys', () => {
  const selectedTab = () =>
    screen.getAllByRole('tab').find((tab) => tab.getAttribute('aria-selected') === 'true');
  const search = () => document.activeElement as HTMLInputElement;

  it('walks the tabs with ← and →, wrapping, and opens More models with →', () => {
    open('claude-opus-5-5');
    const tabs = screen.getAllByRole('tab');
    const claude = selectedTab();
    const at = tabs.indexOf(claude as HTMLElement);

    fireEvent.keyDown(search(), { key: 'ArrowRight' });
    expect(selectedTab()).toBe(tabs[(at + 1) % tabs.length]);
    fireEvent.keyDown(search(), { key: 'ArrowLeft' });
    fireEvent.keyDown(search(), { key: 'ArrowLeft' });
    expect(selectedTab()).toBe(tabs[(at - 1 + tabs.length) % tabs.length]);
    fireEvent.keyDown(search(), { key: 'ArrowRight' });
    expect(selectedTab()).toBe(claude);

    // Down past the current models to More models, then → opens it.
    for (let step = 0; step < 5; step++) fireEvent.keyDown(search(), { key: 'ArrowDown' });
    fireEvent.keyDown(search(), { key: 'ArrowRight' });
    expect(more().getAttribute('aria-expanded')).toBe('true');
    expect(selectedTab()).toBe(claude);
  });

  it('leaves ← and → to the caret once a search is typed', () => {
    open('claude-opus-5-5');
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'opus' } });
    const before = screen.getAllByRole('option').length;
    fireEvent.keyDown(search(), { key: 'ArrowRight' });
    fireEvent.keyDown(search(), { key: 'ArrowLeft' });
    expect(screen.getAllByRole('option').length).toBe(before);
    expect(search().value).toBe('opus');
  });
});
