import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatImageGallery } from './chat-image-gallery';

/**
 * A chat's images open where they are, the way Claude's chat shows them.
 * The regressions this guards: a tile that sends the reader to a new tab,
 * a viewer that cannot reach the message's other images, and a tile still
 * loading (or that failed) that opens onto nothing.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: { name?: string }) =>
      values?.name === undefined ? key : `${key} ${values.name}`,
  }),
}));

afterEach(cleanup);

const images = [
  { key: 'a', name: 'before.png', src: 'data:image/png;base64,AAAA' },
  { key: 'b', name: 'after.png', src: 'data:image/png;base64,BBBB' },
  { key: 'c', name: 'loading.png' },
];

describe('ChatImageGallery', () => {
  it('opens a tile in the viewer and goes through the others with the arrows', () => {
    render(<ChatImageGallery images={images} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    // The tile that has not loaded is no button: there is nothing to open.
    expect(screen.getAllByRole('button')).toHaveLength(2);

    fireEvent.click(screen.getAllByRole('button')[0] as HTMLElement);
    const viewer = screen.getByRole('dialog');
    expect(viewer.querySelector('[data-slot="chat-image-viewer-image"]')?.getAttribute('src')).toBe(
      images[0]?.src,
    );

    fireEvent.keyDown(viewer, { key: 'ArrowRight' });
    expect(screen.getByRole('dialog').querySelector('img')?.getAttribute('alt')).toBe('after.png');
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'ArrowRight' });
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'ArrowRight' });
    // Round the end and back to the first.
    expect(screen.getByRole('dialog').querySelector('img')?.getAttribute('alt')).toBe('before.png');
  });

  it('says in words that an image did not come, on its tile and in the viewer', () => {
    // What breaks this: a viewer that breathes for ever on an image that
    // failed, or a tile whose reason only a screen reader hears.
    const onRetry = vi.fn();
    const whole = images.slice(0, 1);
    const { rerender } = render(
      <ChatImageGallery images={[...whole, { key: 'd', name: 'gone.png', failed: true }]} />,
    );
    expect(screen.getByText('common.chat.images.unavailable')).toBeTruthy();
    fireEvent.click(screen.getByRole('button'));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'ArrowRight' });
    const viewer = screen.getByRole('dialog');
    expect(within(viewer).getByText('common.chat.images.unavailable')).toBeTruthy();
    expect(viewer.querySelector('[aria-busy]')).toBeNull();
    expect(within(viewer).queryByRole('button', { name: 'common.retry' })).toBeNull();

    rerender(
      <ChatImageGallery
        images={[...whole, { key: 'd', name: 'late.png', failed: true, onRetry }]}
      />,
    );
    fireEvent.click(within(viewer).getByRole('button', { name: 'common.retry' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('names the image a retry tile would load again', () => {
    // What breaks this: a label joined outside t() in English word order, or
    // one that no longer says which of several failed images it loads.
    render(
      <ChatImageGallery
        images={[{ key: 'd', name: 'late.png', failed: true, onRetry: vi.fn() }]}
      />,
    );
    expect(screen.getByRole('button', { name: 'common.chat.images.retry late.png' })).toBeTruthy();
  });

  it('offers the open image to save, under its own name', () => {
    render(<ChatImageGallery images={images.slice(1, 2)} />);
    fireEvent.click(screen.getByRole('button'));
    const save = screen.getByRole('dialog').querySelector('a[download]');
    expect(save?.getAttribute('download')).toBe('after.png');
    expect(save?.getAttribute('href')).toBe(images[1]?.src);
  });

  // Breaks if a composer's cross also opens the image, or names another one.
  it('takes an image off by its key, without opening it', () => {
    const onRemove = vi.fn();
    render(
      <ChatImageGallery images={images} remove={{ label: (name) => `Remove ${name}`, onRemove }} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Remove after.png' }));
    expect(onRemove).toHaveBeenCalledExactlyOnceWith('b');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
