import { Button, ChatTable, cn } from '@oppenheimer/design-system-web';
import {
  ArrowDown,
  ArrowUp,
  ChevronsUpDown,
  type LucideIcon,
} from '@oppenheimer/design-system-web/icons';
import type { VisualBlock, VisualNumberFormat } from '@oppenheimer/shared/schemas/visual';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatVisualNumber, keyed } from '../lib/visual-format';
import {
  nextVisualSort,
  sortVisualRows,
  type VisualCell,
  type VisualSort,
} from '../lib/visual-table';
import { VisualBlockTitle } from './visual-block-title';

type Table = Extract<VisualBlock, { type: 'table' }>;

/** Rows past this fold under "Show all". */
const FOLD = 8;

type SortDirection = NonNullable<VisualSort>['direction'];

const SORT_ICON: Record<SortDirection, LucideIcon> = { asc: ArrowUp, desc: ArrowDown };

const ARIA_SORT: Record<SortDirection, 'ascending' | 'descending'> = {
  asc: 'ascending',
  desc: 'descending',
};

/** What a cell reads as; null when it is empty. */
function cellText(cell: VisualCell, format: VisualNumberFormat | undefined): string | null {
  if (cell === null || cell === '') return null;
  return typeof cell === 'number' ? formatVisualNumber(cell, format) : cell;
}

/**
 * Rows and columns, sortable by a click on a header (numbers largest first,
 * words A to Z), framed exactly as the session chat's Markdown tables, the
 * first rows shown and the rest a click away. It scrolls sideways inside the
 * card, never the page.
 */
export function VisualTable({ block }: { block: Table }) {
  const { t } = useTranslation();
  const [sort, setSort] = useState<VisualSort>(null);
  const [open, setOpen] = useState(false);
  const numeric = block.columns.map((_, c) =>
    block.rows.every((row) => typeof row[c] === 'number' || row[c] === null),
  );
  const rows = sortVisualRows(block.rows, sort);
  const shown = open ? rows : rows.slice(0, FOLD);
  const columns = keyed(block.columns, (column) => column.label);
  // A column the agent aligned keeps it, as a Markdown table's `:--:` does; a column of numbers lines up on the right; the rest read from the start.
  const alignOf = (c: number) => {
    const align = block.columns[c]?.align;
    if (align) return { textAlign: align };
    return numeric[c] ? { textAlign: 'right' as const } : undefined;
  };
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {block.title ? <VisualBlockTitle>{block.title}</VisualBlockTitle> : null}
      <ChatTable>
        <table>
          <thead>
            <tr>
              {columns.map(({ item: column, key }, c) => {
                const active = sort?.column === c ? sort.direction : null;
                const Icon = active ? SORT_ICON[active] : ChevronsUpDown;
                return (
                  <th
                    key={key}
                    scope="col"
                    style={alignOf(c)}
                    aria-sort={active ? ARIA_SORT[active] : undefined}
                  >
                    <button
                      type="button"
                      onClick={() => setSort(nextVisualSort(sort, c, numeric[c] ?? false))}
                      title={t('common.visual.sortBy', { column: column.label })}
                      className={cn(
                        'group/sort inline-flex items-center gap-1 whitespace-nowrap rounded-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        // The sort glyph's room goes before a right-hand label, so the label ends where its numbers do.
                        alignOf(c)?.textAlign === 'right' && 'flex-row-reverse',
                      )}
                    >
                      {column.label}
                      <Icon
                        aria-hidden
                        className={cn(
                          'size-3 shrink-0 transition-opacity duration-fast',
                          active ? 'opacity-100' : 'opacity-0 group-hover/sort:opacity-60',
                        )}
                      />
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {shown.map((row, r) => (
              <tr
                // biome-ignore lint/suspicious/noArrayIndexKey: rows have no identity of their own, and sorting re-keys by content.
                key={`${row.join('\u0000')}-${r}`}
              >
                {columns.map(({ item: column, key }, c) => {
                  const cell = row[c] ?? null;
                  return (
                    <td
                      key={key}
                      style={alignOf(c)}
                      className={cn(
                        // Short cells keep to one line and the table scrolls; prose wraps at a readable width.
                        typeof cell === 'string' && cell.length > 32
                          ? 'min-w-48'
                          : 'whitespace-nowrap',
                        cell === null && 'text-fg-subtle',
                      )}
                    >
                      {cellText(cell, column.format) ?? t('common.visual.empty')}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </ChatTable>
      {rows.length > FOLD ? (
        <Button
          variant="ghost"
          size="sm"
          className="self-start text-fg-muted"
          onClick={() => setOpen(!open)}
        >
          {open ? t('common.visual.showFewer') : t('common.visual.showAll', { rows: rows.length })}
        </Button>
      ) : null}
    </div>
  );
}
