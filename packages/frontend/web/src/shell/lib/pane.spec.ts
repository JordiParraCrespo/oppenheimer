import { describe, expect, it } from 'vitest';
import {
  type ContentPane,
  resolveContentPane,
  screenHidesTabBar,
  screenOwnsBar,
  screenOwnsBarOnPhone,
} from './pane';

/**
 * Which pane the shell draws is decided by the route, and the rule is the one
 * the auth layout already uses for its legal note: the innermost match wins.
 * It matters here because the console's layout route and its screens both sit
 * in the match chain — a screen has to be able to say "not this one" without
 * the layout above it having to know about it.
 */
const match = (pane?: ContentPane) => ({ staticData: pane ? { pane } : {} });

describe('resolveContentPane', () => {
  it('is the narrow page when no route asks for anything', () => {
    expect(resolveContentPane([match(), match()])).toBe('narrow');
  });

  it('lets a screen take the pane from the page its layout declares', () => {
    expect(resolveContentPane([match(), match('wide'), match('full')])).toBe('full');
  });

  it('lets a layout route set the page for its whole subtree', () => {
    expect(resolveContentPane([match(), match('board'), match()])).toBe('board');
  });

  it('reads a pane declared from the search off that match', () => {
    const views = {
      staticData: {
        pane: (search: Record<string, unknown>) =>
          (search.view === 'changes' ? 'fluid' : 'wide') as ContentPane,
      },
    };
    expect(resolveContentPane([match('wide'), { ...views, search: { view: 'changes' } }])).toBe(
      'fluid',
    );
    expect(resolveContentPane([match('wide'), { ...views, search: {} }])).toBe('wide');
  });

  it('survives an empty match chain', () => {
    expect(resolveContentPane([])).toBe('narrow');
  });
});

describe('screenOwnsBar', () => {
  it('leaves the bar to the shell unless a route in the chain claims it', () => {
    expect(screenOwnsBar([{ staticData: {} }, { staticData: {} }])).toBe(false);
    expect(screenOwnsBar([{ staticData: {} }, { staticData: { bar: 'own' as const } }])).toBe(true);
  });

  it('keeps the shell drawing its bar from 768px for a route that owns it on a phone only, as the Inbox does', () => {
    const inbox = [{ staticData: {} }, { staticData: { bar: 'own-on-phone' as const } }];
    expect(screenOwnsBar(inbox)).toBe(false);
    expect(screenOwnsBarOnPhone(inbox)).toBe(true);
    expect(screenOwnsBarOnPhone([{ staticData: { bar: 'own' as const } }])).toBe(false);
  });
});

describe('screenHidesTabBar', () => {
  it('keeps the phone tab bar unless a route in the chain hides it, as a session does', () => {
    expect(screenHidesTabBar([{ staticData: {} }, { staticData: {} }])).toBe(false);
    expect(
      screenHidesTabBar([{ staticData: {} }, { staticData: { tabBar: 'hidden' as const } }]),
    ).toBe(true);
  });
});
