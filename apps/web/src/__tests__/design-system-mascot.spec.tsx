import { BotAvatar, Mascot } from '@oppenheimer/design-system-web';
import { BOT_AVATAR_COLORS, BOT_CHARACTERS } from '@oppenheimer/shared';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The design system's mascot, tested here because that package has no DOM
 * tests of its own: which picture or clip stands for a bot, and when one clip
 * gives way to the next.
 */

const motion = { reduced: false };

beforeEach(() => {
  motion.reduced = false;
  vi.stubGlobal('matchMedia', () => ({
    matches: motion.reduced,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const clips = () => [...document.querySelectorAll('video')];
const clipOf = (mood: string) => {
  const clip = clips().find((video) => video.src.endsWith(`/${mood}.mp4`));
  if (!clip) throw new Error(`no ${mood} clip on screen`);
  return clip;
};
const moodShown = () => document.querySelector('[data-slot="mascot"]')?.getAttribute('data-mood');

describe('Mascot', () => {
  // Breaks when a change of mood drops the old clip before the new one can play:
  // the face blinks to the still each time a bot starts working.
  it('keeps the clip that plays until the next one can', () => {
    const { rerender } = render(<Mascot name="curie" mood="idle" />);
    fireEvent.playing(clipOf('idle'));
    rerender(<Mascot name="curie" mood="working" />);
    expect(clipOf('idle').className).not.toContain('opacity-0');
    expect(clipOf('working').className).toContain('opacity-0');

    fireEvent.playing(clipOf('working'));
    expect(clips()).toEqual([clipOf('working')]);
    expect(clipOf('working').className).not.toContain('opacity-0');
  });

  it('wakes once before it works, when it was asleep', () => {
    const { rerender } = render(<Mascot name="curie" mood="asleep" />);
    fireEvent.playing(clipOf('asleep'));
    rerender(<Mascot name="curie" mood="working" />);
    expect(moodShown()).toBe('waking');
    fireEvent.playing(clipOf('waking'));
    expect(clipOf('waking').loop).toBe(false);
    fireEvent.ended(clipOf('waking'));
    expect(moodShown()).toBe('working');
  });

  // Breaks when a clip counts as shown once it has loaded: a browser that plays
  // nothing by itself would hold the character frozen half awake.
  it('shows the still while the browser plays no clip', () => {
    const { rerender } = render(<Mascot name="curie" mood="asleep" />);
    fireEvent.loadedData(clipOf('asleep'));
    expect(clipOf('asleep').className).toContain('opacity-0');
    rerender(<Mascot name="curie" mood="working" />);
    expect(moodShown()).toBe('working');
  });

  // Breaks when a clip that will not load holds the character in it for good.
  it('goes on to its mood when waking cannot play', () => {
    const { rerender } = render(<Mascot name="curie" mood="asleep" />);
    fireEvent.playing(clipOf('asleep'));
    rerender(<Mascot name="curie" mood="idle" />);
    fireEvent.error(clipOf('waking'));
    expect(moodShown()).toBe('idle');
  });

  it('stands still, loading no clip, for a reader who asked for less motion', () => {
    motion.reduced = true;
    render(<Mascot name="curie" mood="working" />);
    expect(clips()).toEqual([]);
    expect(document.querySelector('img')?.src).toContain('/curie/still.webp');
  });
});

describe('BotAvatar', () => {
  // Breaks when the API's list and the design system's drift apart: a bot
  // created as Curie would be drawn as somebody else.
  it.each(BOT_AVATAR_COLORS)('draws %s as the character the API calls it', (color) => {
    render(<BotAvatar option={{ initials: 'B' }} size={40} face={{ color }} />);
    const face = document.querySelector('img')?.getAttribute('src');
    expect(face).toContain(`/${BOT_CHARACTERS[color].toLowerCase()}/face.webp`);
  });

  // Breaks when a list of bots loads a clip for each row.
  it('is a still face in a row and the moving character where it is large', () => {
    const { rerender } = render(
      <BotAvatar option={{ initials: 'NB' }} size={44} face={{ color: 'lilac' }} />,
    );
    expect(clips()).toEqual([]);
    expect(document.querySelector('img')?.src).toContain('/curie/face.webp');

    rerender(<BotAvatar option={{ initials: 'NB' }} size={72} face={{ color: 'lilac' }} />);
    expect(clipOf('idle').muted).toBe(true);
  });
});
