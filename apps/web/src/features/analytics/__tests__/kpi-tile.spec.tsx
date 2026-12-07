import { KpiTile, KpiTileSkeleton, Sparkline } from '@oppenheimer/design-system-web';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { sumByDay } from '../lib/kpi-figures';

/**
 * The Analytics headline tile and the sparkline beside its figure. What breaks
 * this: a day nothing measured drawn as 0 (the line dives to the floor instead
 * of stopping), a range of zeros drawn as nothing or stretched to the top, a
 * range of one day drawn as an invisible zero-length line, a not-measured
 * figure given a sparkline of zeros, or a long label cut off with an ellipsis
 * on a phone.
 */

afterEach(cleanup);

const lines = (root: ParentNode) => [...root.querySelectorAll('path[fill="none"]')];
const washes = (root: ParentNode) => [...root.querySelectorAll('path[fill^="url("]')];
const dots = (root: ParentNode) => [...root.querySelectorAll('path[stroke-width="5"]')];
/** The y of every point a path's commands name. */
const ys = (d: string) =>
  [...d.matchAll(/[MLC]\s*([^MLCZ]+)/g)].flatMap((m) => {
    const numbers = (m[1] ?? '')
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    return numbers.filter((_, i) => i % 2 === 1);
  });

describe('Sparkline', () => {
  it('stops at a day nothing measured and starts again after it, never falling to 0', () => {
    const { container } = render(<Sparkline values={[4, 6, null, 5, 8]} />);
    expect(lines(container)).toHaveLength(2);
    expect(washes(container)).toHaveLength(2);
    const floor = Math.max(...lines(container).flatMap((p) => ys(p.getAttribute('d') ?? '')));
    // The lowest value drawn is 4, well above the floor a 0 would sit on.
    expect(floor).toBeLessThan(92);
  });

  it('draws a value with a gap on both sides as a dot', () => {
    const { container } = render(<Sparkline values={[3, null, 7, null, 2, 4]} />);
    expect(dots(container)).toHaveLength(2);
    expect(lines(container)).toHaveLength(1);
  });

  it('draws a range of zeros as a flat line on the floor', () => {
    const { container } = render(<Sparkline values={[0, 0, 0, 0, 0, 0, 0]} />);
    const [line] = lines(container);
    const points = ys(line?.getAttribute('d') ?? '');
    expect(new Set(points)).toEqual(new Set([92]));
  });

  it('draws a range of one day as a dot', () => {
    const { container } = render(<Sparkline values={[12]} />);
    expect(dots(container)).toHaveLength(1);
    expect(washes(container)).toHaveLength(0);
  });

  it('draws nothing for a range nothing measured', () => {
    const { container } = render(<Sparkline values={[null, null, null]} />);
    expect(container.querySelector('[data-slot="sparkline"]')).toBeNull();
  });
});

describe('KpiTile', () => {
  it('draws the figure, its unit, its detail and its sparkline', () => {
    const { container } = render(
      <KpiTile
        family="time"
        label="Attended"
        value="42h 10m"
        unit="total"
        detail="Sessions 40h · Bots 2h"
        series={[1, 2, 3]}
      />,
    );
    expect(screen.getByText('42h 10m')).toBeTruthy();
    expect(screen.getByText('total')).toBeTruthy();
    expect(screen.getByText('Sessions 40h · Bots 2h')).toBeTruthy();
    expect(container.querySelector('[data-slot="sparkline"]')).not.toBeNull();
  });

  it('keeps the unit on its figure’s line and the detail after the figure row', () => {
    const { container } = render(
      <KpiTile
        family="spend"
        label="Cost"
        value="$1,234.56"
        unit="total"
        detail="At API prices"
        series={[1, 2]}
      />,
    );
    const unit = screen.getByText('total');
    expect(unit.className).toContain('whitespace-nowrap');
    expect(unit.parentElement?.className).not.toContain('flex-wrap');
    // The figure keeps its own width (never squeezed into "$104.8" / "7"); the sparkline gets what is left.
    const figure = unit.parentElement?.parentElement;
    expect(figure?.className).toMatch(/\bw-max\b/);
    expect(figure?.className).toMatch(/\bshrink-0\b/);
    expect(screen.getByText('$1,234.56').className).not.toMatch(/break-all|break-words/);
    const tile = container.querySelector('[data-slot="kpi-tile"]');
    const parts = [...(tile?.children ?? [])];
    // Label, then the figure row (with its sparkline), then the detail: never the figure pushed below the line.
    expect(parts).toHaveLength(3);
    expect(parts[1]?.querySelector('[data-slot="sparkline"]')).not.toBeNull();
    expect(parts[2]?.textContent).toBe('At API prices');
    expect(tile?.className).not.toContain('mt-auto');
    expect(tile?.innerHTML).not.toContain('mt-auto');
  });

  it('says a figure nothing measured in its place, with no sparkline', () => {
    const { container } = render(
      <KpiTile family="spend" label="Cost at API prices" value="No price" />,
    );
    expect(screen.getByText('No price')).toBeTruthy();
    expect(container.querySelector('[data-slot="sparkline"]')).toBeNull();
  });

  it('wraps a long label rather than cutting it', () => {
    const label = 'Sesiones iniciadas por una automatización de revisión';
    render(<KpiTile family="activity" label={label} value="1.284" />);
    const head = screen.getByText(label).parentElement;
    expect(head?.className).toContain('break-words');
    expect(head?.className).not.toMatch(/truncate|text-ellipsis|whitespace-nowrap/);
  });

  it('holds the head and the sparkline’s place while the figure loads', () => {
    const { container } = render(<KpiTileSkeleton family="time" label="Attended" sparkline />);
    expect(screen.getByText('Attended')).toBeTruthy();
    expect(container.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(2);
  });
});

describe('sumByDay', () => {
  it('adds the series day by day over the range, a missing series adding nothing', () => {
    expect(sumByDay(3, [[1, 2, 3], [4, 5, 6], []])).toEqual([5, 7, 9]);
    expect(sumByDay(2, [])).toEqual([0, 0]);
  });
});
