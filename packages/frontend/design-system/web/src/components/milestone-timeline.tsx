'use client';

import { FolderIcon } from 'lucide-react';
import * as React from 'react';

import { dateFormat, dateOf, type IsoDate } from '../internal/month';
import { cn } from '../lib/utils';

/** Pixels per day: a week is 112px, enough for a week number and a label. */
const PX = 16;
const DAY = 864e5;
/** A project's track starts three weeks before its first milestone (or today)… */
const LEAD_DAYS = 21;
/** …and ends on its last milestone's day, with room for that diamond's half (px). */
const TAIL_PX = 12;
/** The timeline keeps two weeks of room past the earliest and the latest track… */
const MARGIN_DAYS = 14;
/** …and always shows six weeks ahead of today. */
const AHEAD_DAYS = 42;
/** A milestone's name: 12.5px, set 84px down its row (`top-21`)… */
const LABEL_FONT_PX = 12.5;
const LABEL_TOP_PX = 84;
/** …a name that would touch the one before it drops a line of 18px… */
const LABEL_LINE_PX = 18;
/** …so two names on a line keep this much air between them. */
const LABEL_GAP_PX = 12;
/** A row is 112px (`h-28`) with its names on one line. */
const ROW_PX = 112;

/**
 * A name's width before the page can be measured (a server render): wide,
 * so names stack early rather than collide.
 */
const estimateWidth = (text: string) => text.length * LABEL_FONT_PX * 0.62;

/**
 * How wide a name draws: measured on a canvas in the timeline's own font once
 * it is in the document, and measured again whenever a font finishes loading;
 * the estimate until then.
 */
function useLabelWidth(element: React.RefObject<HTMLElement | null>) {
  const [widthOf, setWidthOf] = React.useState(() => estimateWidth);
  // Synchronises with the DOM's computed font and the document's font loading.
  React.useLayoutEffect(() => {
    const el = element.current;
    if (!el) return;
    const measure = () => {
      const context = document.createElement('canvas').getContext('2d');
      if (!context) return;
      context.font = `${LABEL_FONT_PX}px ${getComputedStyle(el).fontFamily}`;
      setWidthOf(() => (text: string) => context.measureText(text).width);
    };
    measure();
    document.fonts?.addEventListener('loadingdone', measure);
    return () => document.fonts?.removeEventListener('loadingdone', measure);
  }, [element]);
  return widthOf;
}

/**
 * The line each milestone's name sits on, by id: left to right, each takes
 * the first line where it clears the name before it, so names never draw
 * over each other however close their days are.
 */
function labelLines(milestones: { id: string; name: string; x: number }[], widthOf: (text: string) => number) {
  const ends: number[] = [];
  const lines = new Map<string, number>();
  for (const m of [...milestones].sort((a, b) => a.x - b.x)) {
    const half = widthOf(m.name) / 2;
    let line = ends.findIndex((end) => end + LABEL_GAP_PX <= m.x - half);
    if (line === -1) line = ends.length;
    ends[line] = m.x + half;
    lines.set(m.id, line);
  }
  return { lines, count: Math.max(1, ends.length) };
}

type TimelineMilestone = {
  id: string;
  name: string;
  /** The day it starts, when it has one: a band runs from here to `due`. */
  start?: IsoDate;
  /** The day it ends, where its diamond sits. */
  due: IsoDate;
  /** Tasks done and tasks in it; done when every task is. */
  done: number;
  total: number;
};

/** What a page's Today, Earlier and Later buttons do to the timeline. */
type MilestoneTimelineControls = {
  /** Scroll back to where the timeline opened (`openingScrollLeft`). */
  today: () => void;
  /** Four weeks back. */
  earlier: () => void;
  /** Four weeks on. */
  later: () => void;
};

type TimelineRow = {
  id: string;
  name: string;
  /** The share of the project's tasks that are done, 0–100. */
  progress: number;
  milestones: TimelineMilestone[];
};

/**
 * MilestoneGlyph — a milestone's mark: an 8px square turned 45° on a 1.5px
 * stroke in the current ink. On the sidebar's Milestones row, the filter
 * pill and the View card; `filled` for one whose tasks are all done.
 */
function MilestoneGlyph({ filled = false, className }: { filled?: boolean; className?: string }) {
  return (
    <span
      data-slot="milestone-glyph"
      aria-hidden
      className={cn(
        'mx-0.5 inline-block size-2 shrink-0 rotate-45 border-[1.5px] border-current',
        filled && 'bg-current',
        className,
      )}
    />
  );
}

/** The gutter a bleeding page leaves before the timeline's first day. */
const GUTTER = 32;

/**
 * Where the timeline opens: today a quarter in from the left, pulled left to
 * the start of every track that runs through today (so its name shows), but
 * never so far that today leaves the left two thirds of the viewport.
 */
function openingScrollLeft(todayX: number, viewport: number, trackStarts: number[]) {
  const preferred = todayX + GUTTER - viewport * 0.25;
  const leftmostTrack = trackStarts.length > 0 ? Math.min(...trackStarts) : preferred;
  const furthestLeft = todayX + GUTTER - viewport * (2 / 3);
  return Math.max(0, furthestLeft, Math.min(preferred, leftmostTrack));
}

function daysBetween(a: Date, b: Date) {
  return Math.round((+b - +a) / DAY);
}

/**
 * Where everything sits: each project's span (three weeks before its first
 * milestone or today, to the day of its last), the timeline's start on a
 * Monday two weeks before the earliest span, its end six weeks past today
 * at least, and the week and month marks between.
 */
function layout(rows: TimelineRow[], today: IsoDate, locale: string) {
  const now = dateOf(today);
  const spans = rows
    .filter((r) => r.milestones.length > 0)
    .map((r) => {
      const dues = r.milestones.map((m) => +dateOf(m.due));
      const starts = r.milestones.map((m) => +dateOf(m.start ?? m.due));
      return {
        row: r,
        from: new Date(Math.min(Math.min(...starts), +now) - LEAD_DAYS * DAY),
        to: new Date(Math.max(...dues)),
      };
    });
  const earliest = new Date(Math.min(+now, ...spans.map((s) => +s.from)) - MARGIN_DAYS * DAY);
  const start = new Date(earliest.getFullYear(), earliest.getMonth(), earliest.getDate() - ((earliest.getDay() + 6) % 7));
  const end = new Date(Math.max(+now + AHEAD_DAYS * DAY, ...spans.map((s) => +s.to)) + MARGIN_DAYS * DAY);
  const xOf = (d: Date) => daysBetween(start, d) * PX;

  const weeks: { x: number; label: number }[] = [];
  for (let d = start; d <= end; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7)) {
    weeks.push({ x: xOf(d), label: d.getDate() });
  }
  const months: { x: number; label: string }[] = [];
  const short = dateFormat(locale, { month: 'short' });
  const withYear = dateFormat(locale, { month: 'short', year: 'numeric' });
  let first = true;
  for (let d = new Date(start.getFullYear(), start.getMonth() + 1, 1); d <= end; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
    months.push({ x: xOf(d), label: (first || d.getMonth() === 0 ? withYear : short).format(d) });
    first = false;
  }
  return { spans, weeks, months, todayX: xOf(now), width: xOf(end) + 40, xOf };
}

function diamondTone(lit: boolean, complete: boolean): string {
  if (lit) return 'scale-120 border-fg bg-fg';
  return complete ? 'border-fg-muted bg-fg-muted' : 'border-fg-muted bg-card';
}

/**
 * One milestone on its track: with a start, a band from its start day to its
 * due day (muted, in ink while lit); the diamond at its due day (open on the card,
 * done filled muted, lit in ink and grown under the pointer or focus), its
 * name under it, and while lit the card with its share, task count and due
 * day. The pointer and focus both light it, on either of its two buttons.
 */
function MilestoneMarker({
  milestone: m,
  x,
  startX,
  line,
  lit,
  due,
  tasksLabel,
  editLabel,
  onOpen,
  onHover,
}: {
  milestone: TimelineMilestone;
  x: number;
  /** Where its band starts; none without a start. */
  startX?: number;
  /** Which line under the track its name sits on, from 0. */
  line: number;
  lit: boolean;
  /** Its dates as the card shows them: the due day, or start – due. */
  due: string;
  tasksLabel: (total: number) => string;
  /** The hover card's last line when a click opens the milestone. */
  editLabel?: string;
  onOpen: () => void;
  onHover: (on: boolean) => void;
}) {
  const complete = m.total > 0 && m.done === m.total;
  const pct = m.total > 0 ? Math.round((m.done / m.total) * 100) : 0;
  const handlers = {
    onClick: onOpen,
    onMouseEnter: () => onHover(true),
    onMouseLeave: () => onHover(false),
    onFocus: () => onHover(true),
    onBlur: () => onHover(false),
  };
  return (
    <>
      {startX !== undefined && startX < x ? (
        <span
          aria-hidden
          data-slot="milestone-range"
          className={cn(
            'pointer-events-none absolute top-14.75 h-1.5 rounded-pill transition-colors duration-instant ease-standard',
            lit ? 'bg-fg' : 'bg-fg-muted/35',
          )}
          style={{ left: startX, width: x - startX }}
        />
      ) : null}
      <button
        type="button"
        aria-label={m.name}
        className="absolute top-13.25 flex size-5 -translate-x-1/2 items-center justify-center outline-none"
        style={{ left: x }}
        {...handlers}
      >
        <span
          className={cn(
            'size-2.5 rotate-45 border-[1.5px] transition-transform duration-instant ease-standard',
            diamondTone(lit, complete),
          )}
        />
      </button>
      <button
        type="button"
        tabIndex={-1}
        className={cn(
          'absolute -translate-x-1/2 text-[12.5px] whitespace-nowrap outline-none',
          lit ? 'text-fg' : 'text-fg-muted',
        )}
        style={{ left: x, top: LABEL_TOP_PX + line * LABEL_LINE_PX }}
        {...handlers}
      >
        {m.name}
      </button>
      {lit ? (
        <div
          role="tooltip"
          className="pointer-events-none absolute top-0 z-5 flex animate-in flex-col gap-2 rounded-md border border-border-subtle bg-card px-3.5 py-3 whitespace-nowrap shadow-popover fade-in-0 slide-in-from-bottom-1"
          style={{ left: x + 18 }}
        >
          <span className="flex items-center gap-2.5 text-[14px] font-medium">
            <span className={cn('size-2.25 rotate-45 border-[1.5px] border-fg', complete ? 'bg-fg-muted' : 'bg-fg')} />
            {m.name}
          </span>
          <span className="flex items-center gap-2 text-[12.5px] text-fg-muted">
            <span className="h-1 w-10 overflow-hidden rounded-pill bg-hover-surface">
              <span className="block h-full bg-fg" style={{ width: `${pct}%` }} />
            </span>
            <span className="figures font-mono text-fg">{pct}%</span>
            {tasksLabel(m.total)}
            <span className="text-fg-subtle">·</span>
            <span className="figures font-mono">{due}</span>
          </span>
          {editLabel ? <span className="text-[12px] text-fg-subtle">{editLabel}</span> : null}
        </div>
      ) : null}
    </>
  );
}

/**
 * MilestoneTimeline — Plan's milestones laid out on time, one row per
 * project. It scrolls sideways with no bar and opens on today, pulled left
 * to show the start of every track that runs through it.
 *
 * - **Header** (56px): the months in 11px uppercase at their first day, each
 *   with a hairline down into the rows; week numbers in mono under them; today
 *   as an inverted mono pill with a line through every row.
 * - **Row** (112px): the project's name with its folder and its done share,
 *   over a 30px track on the card from three weeks before its first
 *   milestone's start (or today) to the day of its last, ending on that diamond.
 * - **Milestone**: a 10px diamond on the track at its due day, its name under
 *   it; a name that would touch the one before it drops a line, and the row
 *   grows to hold it. One with a start also draws a 6px band from its start
 *   day to the diamond. Open is the card with a muted stroke; done fills muted; under the
 *   pointer or focus it fills in ink, grows to 1.2 and shows a card with the
 *   share done, the task count and the due day.
 *
 * `today` is the caller's clock, as an ISO day. Dates format in `locale`.
 *
 * ```tsx
 * <MilestoneTimeline rows={rows} today="2026-10-13" onOpenMilestone={edit} onOpenRow={openProject} />
 * ```
 */
function MilestoneTimeline({
  rows,
  today,
  locale = 'en',
  onOpenRow,
  onOpenMilestone,
  labels,
  controls,
  className,
  ...props
}: Omit<React.ComponentProps<'div'>, 'children'> & {
  rows: TimelineRow[];
  today: IsoDate;
  locale?: string;
  onOpenRow?: (id: string) => void;
  onOpenMilestone?: (id: string) => void;
  labels?: {
    /** "4 of 6 tasks": the hover card's count, after the share. */
    tasks?: (total: number) => string;
    edit?: string;
  };
  /** A handle for the page's Today, Earlier and Later buttons. */
  controls?: React.Ref<MilestoneTimelineControls>;
}) {
  const [hover, setHover] = React.useState<string | null>(null);
  const tasksLabel = labels?.tasks ?? ((total: number) => `of ${total} tasks`);
  const { spans, weeks, months, todayX, width, xOf } = layout(rows, today, locale);
  const now = dateOf(today);
  const todayLabel = dateFormat(locale, { day: 'numeric', month: 'short' }).format(now);
  const dueFormat = dateFormat(locale, { month: 'short', day: 'numeric' });

  // Open once, at `openingScrollLeft`: the reader scrolls from there, and
  // Today comes back to it.
  const opened = React.useRef(false);
  const element = React.useRef<HTMLDivElement | null>(null);
  const labelWidth = useLabelWidth(element);
  const trackStarts = spans.filter((s) => +s.to >= +now).map((s) => xOf(s.from));
  const onToday = (el: HTMLDivElement) => openingScrollLeft(todayX, el.clientWidth, trackStarts);
  const scroller = (el: HTMLDivElement | null) => {
    element.current = el;
    if (el && !opened.current) {
      opened.current = true;
      el.scrollLeft = onToday(el);
    }
  };
  React.useImperativeHandle(
    controls,
    () => ({
      today: () => {
        const el = element.current;
        el?.scrollTo({ left: el ? onToday(el) : 0, behavior: 'smooth' });
      },
      earlier: () => element.current?.scrollBy({ left: -28 * PX, behavior: 'smooth' }),
      later: () => element.current?.scrollBy({ left: 28 * PX, behavior: 'smooth' }),
    }),
  );

  return (
    <div
      {...props}
      ref={scroller}
      data-slot="milestone-timeline"
      className={cn('overflow-x-auto overflow-y-hidden overscroll-x-contain pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden', className)}
    >
      <div className="relative min-w-full" style={{ width }}>
        <div className="relative h-14 border-b border-border-subtle">
          {months.map((m) => (
            <React.Fragment key={m.x}>
              <span
                className="absolute top-1 text-[11px] font-medium tracking-[0.02em] whitespace-nowrap text-fg-muted uppercase"
                style={{ left: m.x }}
              >
                {m.label}
              </span>
              <span className="absolute top-6 -bottom-px w-px bg-border-subtle" style={{ left: m.x }} />
            </React.Fragment>
          ))}
          {weeks.map((w) => (
            <span
              key={w.x}
              className="figures absolute top-7.5 -translate-x-1/2 font-mono text-[12px] text-fg-subtle"
              style={{ left: w.x }}
            >
              {w.label}
            </span>
          ))}
          <span
            className="figures absolute top-6.75 z-2 inline-flex h-5.5 -translate-x-1/2 items-center rounded-pill bg-fg px-2 font-mono text-[11.5px] font-medium whitespace-nowrap text-canvas uppercase"
            style={{ left: todayX }}
          >
            {todayLabel}
          </span>
        </div>
        <span
          aria-hidden
          className="pointer-events-none absolute top-14 bottom-0 z-1 w-px bg-fg opacity-35"
          style={{ left: todayX }}
        />
        {spans.map(({ row, from, to }) => {
          const placed = row.milestones.map((m) => ({ id: m.id, name: m.name, x: xOf(dateOf(m.due)) }));
          const { lines, count } = labelLines(placed, labelWidth);
          return (
            <div key={row.id} className="relative" style={{ height: ROW_PX + (count - 1) * LABEL_LINE_PX }}>
              {/* The name rides its track: it sticks to the left edge while the
                  track is scrolled past it, and leaves with the track's end. */}
              <div className="absolute top-4.5" style={{ left: xOf(from), width: xOf(to) - xOf(from) + TAIL_PX }}>
                <button
                  type="button"
                  onClick={() => onOpenRow?.(row.id)}
                  className="sticky left-4 flex w-max items-center gap-2 text-[15px] font-medium tracking-[-0.011em] whitespace-nowrap text-fg outline-none hover:text-link focus-visible:text-link"
                >
                  <FolderIcon className="size-3.75 text-fg-muted" />
                  {row.name}
                  <span className="figures font-mono text-[12px] font-normal text-fg-subtle">{row.progress}%</span>
                </button>
              </div>
              <div
                className="absolute top-12 h-7.5 rounded-sm border border-border-subtle bg-card"
                style={{ left: xOf(from), width: xOf(to) - xOf(from) + TAIL_PX }}
              />
              {row.milestones.map((m) => (
                <MilestoneMarker
                  key={m.id}
                  milestone={m}
                  x={xOf(dateOf(m.due))}
                  startX={m.start ? xOf(dateOf(m.start)) : undefined}
                  line={lines.get(m.id) ?? 0}
                  lit={hover === m.id}
                  due={
                    m.start
                      ? dueFormat.formatRange(dateOf(m.start), dateOf(m.due))
                      : dueFormat.format(dateOf(m.due))
                  }
                  tasksLabel={tasksLabel}
                  editLabel={onOpenMilestone ? (labels?.edit ?? 'Click to edit') : undefined}
                  onOpen={() => onOpenMilestone?.(m.id)}
                  onHover={(on) =>
                    setHover((h) => {
                      if (on) return m.id;
                      return h === m.id ? null : h;
                    })
                  }
                />
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export { MilestoneGlyph, MilestoneTimeline };
export type { MilestoneTimelineControls, TimelineMilestone, TimelineRow };
