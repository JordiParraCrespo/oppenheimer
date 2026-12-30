import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BotAvatar, Mascot } from '@oppenheimer/design-system-web';
import { BOT_AVATAR_COLORS, BOT_CHARACTERS } from '@oppenheimer/shared';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The design system's mascot, tested here because that package has no DOM
 * tests of its own: which picture or clip stands for a bot, and when one clip
 * gives way to the next.
 */

const motion = { reduced: false, changed: () => undefined as unknown };

beforeEach(() => {
  motion.reduced = false;
  vi.stubGlobal('matchMedia', () => ({
    matches: motion.reduced,
    addEventListener: (_: string, notify: () => void) => {
      motion.changed = notify;
    },
    removeEventListener: () => undefined,
  }));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const clips = () => [...document.querySelectorAll('video')];
const clipOf = (mood: string) => {
  const clip = clips().find((video) => video.src.includes(`/${mood}.`));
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

  // Breaks when the clips move to a host the console's policy does not name:
  // every character stands still in production, and nowhere else.
  it('plays from a host the Content-Security-Policy lets it load from', () => {
    render(<Mascot name="curie" />);
    const nginx = readFileSync(resolve(import.meta.dirname, '../../nginx.conf'), 'utf8');
    const media = nginx.match(/media-src ([^;]*)/)?.[1]?.split(' ');
    expect(media).toContain(new URL(clipOf('idle').src).origin);
  });
});

describe('BotAvatar', () => {
  const row = (mood: 'idle' | 'working' | 'asleep') => (
    <BotAvatar option={{ initials: 'NB' }} size={20} face={{ color: 'lilac' }} mood={mood} />
  );

  // Breaks when the API's list and the design system's drift apart: a bot
  // created as Curie would be drawn as somebody else.
  it.each(BOT_AVATAR_COLORS)('draws %s as the character the API calls it', (color) => {
    render(<BotAvatar option={{ initials: 'B' }} size={40} face={{ color }} />);
    const face = document.querySelector('img')?.getAttribute('src');
    expect(face).toContain(`/${BOT_CHARACTERS[color].toLowerCase()}/face.webp`);
  });

  // Breaks when a list of bots loads the large clips, eight times the weight.
  it('moves in a row, on the light clip of its face, once told what the bot does', () => {
    render(
      <BotAvatar option={{ initials: 'NB' }} size={20} face={{ color: 'lilac' }} mood="working" />,
    );
    expect(clips().map((clip) => clip.src)).toEqual([
      expect.stringContaining('/curie/working-face.'),
    ]);
    expect(document.querySelector('img')?.src).toContain('/curie/face.webp');
  });

  // Breaks when every idle row loops, or all start as one: forty bots keep the
  // computer busy for nothing.
  it('takes its first turn in a row a moment after it loads, then rests between turns', () => {
    vi.useFakeTimers();
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    const { unmount } = render(row('idle'));
    expect(clipOf('idle-face').autoplay).toBe(false);
    vi.advanceTimersByTime(6_000);
    expect(play).toHaveBeenCalledTimes(1);

    fireEvent.playing(clipOf('idle-face'));
    fireEvent.ended(clipOf('idle-face'));
    vi.advanceTimersByTime(5_000);
    expect(play).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(12_000);
    expect(play).toHaveBeenCalledTimes(2);

    fireEvent.ended(clipOf('idle-face'));
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  // Breaks when a bot whose host was already offline looks awake for its first seconds.
  it('is asleep in a row at once, where idling waits for its turn', () => {
    render(row('asleep'));
    expect(clipOf('asleep-face').autoplay).toBe(true);
  });

  // Breaks when motion allowed again starts every face of the list at once.
  it('waits for its first turn again once motion is allowed again', () => {
    render(row('idle'));
    fireEvent.playing(clipOf('idle-face'));
    const allow = (reduced: boolean) =>
      act(() => {
        motion.reduced = reduced;
        motion.changed();
      });
    allow(true);
    expect(clips()).toEqual([]);
    allow(false);
    expect(clipOf('idle-face').autoplay).toBe(false);
  });

  // Breaks when the turn chains on `play()`: jsdom's returns nothing, and any spec
  // that draws a list of bots for a few seconds fails with an unhandled TypeError.
  it('takes its turn where playing returns no promise', () => {
    vi.useFakeTimers();
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play');
    render(row('idle'));
    expect(() => vi.advanceTimersByTime(6_000)).not.toThrow();
    expect(play).toHaveBeenCalledTimes(1);
  });

  it('tries its turn again when the browser refused to play', async () => {
    vi.useFakeTimers();
    const play = vi
      .spyOn(HTMLMediaElement.prototype, 'play')
      .mockRejectedValue(new Error('refused'));
    render(row('idle'));
    await vi.advanceTimersByTimeAsync(6_000);
    await vi.advanceTimersByTimeAsync(16_000);
    expect(play).toHaveBeenCalledTimes(2);
  });

  // Breaks when a bot that stops working waits its turn, still at its laptop.
  it('keeps moving in a row while it works, and idles at once when it is done', () => {
    const { rerender } = render(row('working'));
    expect(clipOf('working-face').loop).toBe(true);
    fireEvent.playing(clipOf('working-face'));
    rerender(row('idle'));
    expect(clipOf('idle-face').autoplay).toBe(true);
  });

  it('is a still face in a row for a reader who asked for less motion', () => {
    motion.reduced = true;
    render(
      <BotAvatar option={{ initials: 'NB' }} size={20} face={{ color: 'lilac' }} mood="idle" />,
    );
    expect(clips()).toEqual([]);
  });

  // Breaks when a tab or a menu, which says no mood, starts to move.
  it('is a still face while small and the moving character where it is large', () => {
    const { rerender } = render(
      <BotAvatar option={{ initials: 'NB' }} size={44} face={{ color: 'lilac' }} />,
    );
    expect(clips()).toEqual([]);
    expect(document.querySelector('img')?.src).toContain('/curie/face.webp');

    rerender(<BotAvatar option={{ initials: 'NB' }} size={72} face={{ color: 'lilac' }} />);
    expect(clipOf('idle').muted).toBe(true);
  });
});
