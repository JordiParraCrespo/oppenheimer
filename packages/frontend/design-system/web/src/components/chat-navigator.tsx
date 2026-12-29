'use client';

import { PreviewCard as PreviewCardPrimitive } from '@base-ui/react/preview-card';
import * as React from 'react';

import { cn } from '../lib/utils';

type ChatNavigatorItem = {
  id: string;
  /** What the message says, for a screen reader: the mark draws no words. */
  label: string;
};

/** A line's width by how far its mark is from the one pointed at: the strip swells around the pointer. */
const REACH = ['w-7', 'w-5', 'w-4', 'w-3'];
const REST = 'w-2';

/** How many marks stay in view past the current one, so pressing the last one in view always shows more. */
const AHEAD = 4;

/** Where a key takes the focus from the mark at `at`; none for a key the strip leaves alone. */
function keyTarget(key: string, at: number, count: number): number | null {
  if (key === 'ArrowUp') return Math.max(0, at - 1);
  if (key === 'ArrowDown') return Math.min(count - 1, at + 1);
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
}

/**
 * ChatNavigator — a long chat's messages as a strip of marks, one short line
 * each, for the empty margin beside the column. The one the reader is on
 * (`current`) is in ink. Pointing at a mark, or reaching it with the keyboard,
 * swells the lines around it and opens a card beside it with what `children`
 * draws for that message (`ChatNavigatorPreview`); pressing it is `onJump`.
 *
 * It is one tab stop: the arrows, Home and End move along it. A strip taller
 * than its box shows the stretch around the current mark, and follows it: a
 * wheel over the marks is the chat's, never the strip's own. The card only
 * shows, so it takes no pointer and nothing in it can be pressed.
 */
function ChatNavigator({
  label,
  items,
  current,
  onJump,
  className,
  children,
}: {
  /** Names the strip ("Messages"). */
  label: string;
  items: readonly ChatNavigatorItem[];
  /** The message the reader is on; none when it has no mark. */
  current: string | null;
  onJump: (id: string) => void;
  className?: string;
  /** The preview of one message. */
  children: (id: string) => React.ReactNode;
}) {
  const strip = React.useRef<HTMLElement>(null);
  const [pointed, setPointed] = React.useState<{ id: string; mark: HTMLElement } | null>(null);
  // A mark can leave under the pointer (the chat was reset), and its card with it.
  const pointedAt = pointed ? items.findIndex((item) => item.id === pointed.id) : -1;
  const currentAt = items.findIndex((item) => item.id === current);
  // The strip's one tab stop.
  const stop = [pointedAt, currentAt, items.length - 1].find((at) => at >= 0);

  // Keeps the current mark in the strip's view, with some past it, as it
  // changes and as the strip's box does: a shorter window, or a strip hidden
  // and shown again, which comes back at its top. The observer calls once as it
  // starts. It scrolls the strip alone: `scrollIntoView` would move the chat too.
  React.useEffect(() => {
    const box = strip.current;
    if (!box || currentAt < 0 || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      const mark = box.querySelector<HTMLElement>('[aria-current]');
      if (!mark) return;
      const over = mark.getBoundingClientRect().top - box.getBoundingClientRect().top;
      const ahead = AHEAD * mark.offsetHeight;
      if (over < ahead || over > box.clientHeight - mark.offsetHeight - ahead) {
        box.scrollTop += over - box.clientHeight / 2;
      }
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, [currentAt]);

  const onKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, at: number) => {
    const next = keyTarget(event.key, at, items.length);
    if (next === null || event.metaKey || event.ctrlKey || event.altKey) return;
    // The chat around the strip scrolls on these keys.
    event.preventDefault();
    strip.current?.querySelectorAll('button')[next]?.focus();
  };

  return (
    <>
      <nav
        ref={strip}
        data-slot="chat-navigator"
        aria-label={label}
        onPointerLeave={() => setPointed(null)}
        className={cn('flex w-9 flex-col overflow-hidden', className)}
      >
        {items.map((item, at) => {
          const reach = pointedAt < 0 ? undefined : REACH[Math.abs(at - pointedAt)];
          const inked = pointedAt < 0 ? at === currentAt : at === pointedAt;
          return (
            <button
              key={item.id}
              type="button"
              aria-label={item.label}
              aria-current={at === currentAt ? 'location' : undefined}
              tabIndex={at === stop ? 0 : -1}
              onPointerEnter={(event) => setPointed({ id: item.id, mark: event.currentTarget })}
              onFocus={(event) => {
                // Focus a press gave is the pointer's, which already says where it is.
                if (event.currentTarget.matches(':focus-visible')) {
                  setPointed({ id: item.id, mark: event.currentTarget });
                }
              }}
              onBlur={() => setPointed(null)}
              onKeyDown={(event) => onKeyDown(event, at)}
              onClick={() => onJump(item.id)}
              className="flex h-2.5 w-full shrink-0 cursor-pointer items-center rounded-xs px-1 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              <span
                aria-hidden
                className={cn(
                  'h-0.5 rounded-pill transition-[width,background-color] duration-fast ease-standard motion-reduce:transition-none',
                  reach ?? (at === currentAt ? 'w-4' : REST),
                  inked ? 'bg-fg' : 'bg-fg-subtle/50',
                )}
              />
            </button>
          );
        })}
      </nav>
      <PreviewCardPrimitive.Root
        open={pointedAt >= 0}
        onOpenChange={(open) => {
          if (!open) setPointed(null);
        }}
      >
        <PreviewCardPrimitive.Portal>
          <PreviewCardPrimitive.Positioner
            anchor={pointed?.mark}
            side="right"
            sideOffset={8}
            collisionPadding={8}
            className="pointer-events-none isolate z-50"
          >
            <PreviewCardPrimitive.Popup
              data-slot="chat-navigator-card"
              className="w-80 rounded-md border border-border-default bg-popover px-3 py-2.5 text-popover-foreground shadow-lg transition-opacity duration-fast ease-standard data-ending-style:opacity-0 data-starting-style:opacity-0"
            >
              {pointed ? children(pointed.id) : null}
            </PreviewCardPrimitive.Popup>
          </PreviewCardPrimitive.Positioner>
        </PreviewCardPrimitive.Portal>
      </PreviewCardPrimitive.Root>
    </>
  );
}

/**
 * What a `ChatNavigator`'s card says of a message: its first line, then the
 * start of the answer in up to three.
 */
function ChatNavigatorPreview({
  title,
  children,
}: {
  title: React.ReactNode;
  /** The start of the answer; left out while there is none. */
  children?: React.ReactNode;
}) {
  return (
    <div data-slot="chat-navigator-preview" className="flex flex-col gap-1 text-[13px] leading-normal">
      <p className="truncate font-medium text-fg">{title}</p>
      {children ? <p className="line-clamp-3 text-fg-muted wrap-anywhere">{children}</p> : null}
    </div>
  );
}

export type { ChatNavigatorItem };
export { ChatNavigator, ChatNavigatorPreview };
