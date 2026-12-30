import { BOT_AVATAR_COLORS, BOT_NAME_MAX } from '@oppenheimer/shared';
import {
  avatarColorFor,
  BOT_FIRST_NAMES,
  firstNameFor,
  uniqueBotName,
} from '../domain/creation/bot-naming.policy';

/**
 * What a new bot is called and drawn on: a name the workspace does not have
 * yet, and the next colour. The create handler's spec covers that it asks;
 * this is the whole rule.
 */
describe('firstNameFor', () => {
  const many = (taken: readonly string[]) => Array.from({ length: 200 }, () => firstNameFor(taken));

  // What breaks this (2026-11-15): every workspace's first bot was Juno,
  // because names were handed out in order.
  it('gives a first name at random, so workspaces do not all start with the same one', () => {
    const names = many(['Release manager']);
    for (const name of names) expect(BOT_FIRST_NAMES).toContain(name);
    expect(new Set(names).size).toBeGreaterThan(5);
  });

  it('never gives a name the workspace has, compared without case', () => {
    const taken = [` ${BOT_FIRST_NAMES[0].toUpperCase()} `, BOT_FIRST_NAMES[1]];
    const names = many(taken);
    expect(names).not.toContain(BOT_FIRST_NAMES[0]);
    expect(names).not.toContain(BOT_FIRST_NAMES[1]);
    expect(many(BOT_FIRST_NAMES.slice(1))).toEqual(Array(200).fill(BOT_FIRST_NAMES[0]));
  });

  it('numbers a name once every first name is taken', () => {
    const name = firstNameFor([...BOT_FIRST_NAMES]);
    expect(name).toMatch(/ 2$/);
    expect(BOT_FIRST_NAMES).toContain(name.slice(0, -2));
  });

  it('gives every first name its own initial, so avatars in a sidebar differ', () => {
    const initials = BOT_FIRST_NAMES.map((name) => name[0]);
    expect(new Set(initials).size).toBe(BOT_FIRST_NAMES.length);
  });
});

describe('uniqueBotName', () => {
  it('keeps a name the workspace does not have', () => {
    expect(uniqueBotName('New Bot', ['Release manager'])).toBe('New Bot');
  });

  it('numbers a taken name from 2, skipping numbers already used', () => {
    expect(uniqueBotName('New Bot', ['New Bot'])).toBe('New Bot 2');
    expect(uniqueBotName('New Bot', ['New Bot', 'New Bot 2', 'New Bot 4'])).toBe('New Bot 3');
  });

  it('compares names without case or surrounding spaces, as a person reads the sidebar', () => {
    expect(uniqueBotName('new bot', [' New Bot '])).toBe('new bot 2');
  });

  it('shortens a long name so the number still fits the column', () => {
    const long = 'x'.repeat(BOT_NAME_MAX);
    const named = uniqueBotName(long, [long]);
    expect(named).toHaveLength(BOT_NAME_MAX);
    expect(named.endsWith(' 2')).toBe(true);
  });

  it('drops an emoji the cut would split, never leaving half of it', () => {
    const long = `${'a'.repeat(BOT_NAME_MAX - 3)}😀`;
    const named = uniqueBotName(long, [long]);
    expect(named).toBe(`${'a'.repeat(BOT_NAME_MAX - 3)} 2`);
    expect(named.isWellFormed()).toBe(true);
  });
});

describe('avatarColorFor', () => {
  it('walks the eight colours in order and starts over', () => {
    expect(avatarColorFor('Alvarez', 0)).toBe(BOT_AVATAR_COLORS[0]);
    expect(avatarColorFor('Alvarez', 1)).toBe(BOT_AVATAR_COLORS[1]);
    expect(avatarColorFor('Alvarez', BOT_AVATAR_COLORS.length)).toBe(BOT_AVATAR_COLORS[0]);
  });

  // What breaks this: a bot called Curie drawn as Meitner, because the colour
  // that is the character went by the count alone.
  it('gives a bot named after a character that character, whatever the count', () => {
    expect(avatarColorFor('Curie', 0)).toBe('lilac');
    expect(avatarColorFor(' bohr ', 5)).toBe('sky');
  });

  it('gives a numbered copy the next colour, whatever its first word is', () => {
    expect(avatarColorFor('Curie 2', 1)).toBe(BOT_AVATAR_COLORS[1]);
  });
});
