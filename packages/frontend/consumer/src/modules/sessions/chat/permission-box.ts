import type { PermissionOption, PermissionPromptSpec } from '@oppenheimer/shared/sessions';
import type { ChatPermissionPrompt } from './permission-prompt';
import { DIALOG_ROWS, lowestRow } from './screen-rows';

/**
 * A dialog drawn as a box with its options inside it, the way Hermes and ZCode
 * do: read apart from the numbered lists because ZCode's options have no
 * number, its title is in the box's edge, and Hermes says why it asks under its
 * options.
 */

/** The box's top edge, with what is written in it. */
const TOP = /^\s*[╭┌]─*\s*(.*?)\s*─*[╮┐]\s*$/u;
const BOTTOM = /^\s*[╰└]─{8,}[╯┘]\s*$/u;
const INSIDE = /^\s*[│┃] ?(.*?)\s*[│┃]\s*$/u;
/** An option, under the cursor or not, with its number where it has one. */
const OPTION = /^\s*(?:([❯>])\s+)?(?:([1-9])\.\s+)?(\S.*)$/u;

/** The characters that take two cells of a terminal: Chinese, Japanese, Korean, and emoji. */
const WIDE =
  /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]/gu;
const cellsOf = (text: string) => text.length + (text.match(WIDE)?.length ?? 0);

type BoxSpec = PermissionPromptSpec & Required<Pick<PermissionPromptSpec, 'box'>>;

/** The lowest box on the screen: what its edge says, its rows, and the first row under it. */
function lowestBox(rows: readonly string[]) {
  const bottom = lowestRow(rows, (row) => BOTTOM.test(row));
  const top = lowestRow(rows.slice(0, Math.max(0, bottom)), (row) => !INSIDE.test(row));
  const edge = TOP.exec(rows[top] ?? '')?.[1];
  if (edge === undefined) return null;
  return {
    edge,
    inside: rows.slice(top + 1, bottom).map((row) => INSIDE.exec(row)?.[1] ?? ''),
    under: rows.slice(bottom + 1).find((row) => row.trim() !== '') ?? '',
  };
}

interface Row extends PermissionOption {
  cursor: boolean;
}

/**
 * The options from the row `from` on, which is the first of them; none when one
 * cannot be told, or has not the number of its place.
 */
function optionsFrom(spec: BoxSpec, inside: readonly string[], from: number): Row[] | null {
  const options: Row[] = [];
  for (const row of inside.slice(from)) {
    if (row.trim() === '' || spec.box.foot.test(row)) break;
    const [, cursor, number, label = ''] = OPTION.exec(row) ?? [];
    const rule = spec.choices.find((choice) => choice.label.test(label));
    const placed = spec.box.stacked || number === String(options.length + 1);
    if (!rule || !placed) return null;
    options.push({
      label,
      kind: rule.kind,
      index: options.length,
      key: rule.key ?? null,
      cursor: cursor !== undefined,
    });
  }
  return options;
}

/**
 * What the dialog says it asks about, and under it what "always" would allow.
 * The last such line only: a command can hold one that reads the same.
 */
function scopeOf({ box: { scope } }: BoxSpec, said: readonly string[]) {
  const at = scope ? lowestRow(said, (row) => scope.test(row)) : -1;
  return at < 0
    ? { asked: said, always: null }
    : { asked: said.slice(0, at), always: said.slice(at).join(' ') };
}

/** The dialog in a box at the bottom of a screen; none when none is drawn, or it cannot be answered. */
export function readPermissionBox(
  spec: BoxSpec,
  screen: readonly string[],
): ChatPermissionPrompt | null {
  const box = lowestBox(screen.slice(-DIALOG_ROWS));
  if (!box) return null;
  const { edge, inside, under } = box;
  const { foot, more, cutAt = 0, stacked } = spec.box;
  if (!foot.test(under) && !inside.some((row) => foot.test(row))) return null;
  const headAt = edge === '' ? inside.findIndex((row) => row.trim() !== '') : -1;
  const titled = edge || (inside[headAt]?.trim() ?? '');
  if (!spec.titles.some((title) => title.test(titled))) return null;

  // The lowest row that allows once: what is asked about is over it, and may read like one.
  const first = lowestRow(inside, (row) => {
    const label = OPTION.exec(row)?.[3] ?? '';
    return spec.choices.some((choice) => choice.kind === 'once' && choice.label.test(label));
  });
  const found = first < 0 ? null : optionsFrom(spec, inside, first);
  const cursor = found?.findIndex((option) => option.cursor) ?? -1;
  if (!found?.some(({ kind }) => kind === 'decline' || kind === 'deny') || cursor < 0) return null;

  const said = inside
    .slice(headAt + 1, first)
    .map((row) => row.trim())
    .filter((row) => row !== '');
  // Its own words over the call, on as many rows as they take.
  const over = said.findIndex((_, at) => spec.noise?.test(said.slice(0, at + 1).join(' ')));
  const { asked, always } = scopeOf(spec, said.slice(over + 1));
  const last = asked.at(-1) ?? '';
  const cut = more.test(last) && cellsOf(asked.join(' ')) >= cutAt;
  const shown = cut ? [...asked.slice(0, -1), last.replace(more, '').trimEnd()] : asked;
  // A call's input as JSON is one line, wherever the box wrapped it.
  const detail = shown[0]?.startsWith('{"') ? [shown.join(' ')] : shown;
  const options = found.map(
    ({ cursor: _cursor, ...option }): PermissionOption =>
      option.kind === 'always' && always
        ? { ...option, label: `${option.label} · ${always}` }
        : option,
  );
  // Without the sign before it, nor a letter left beside that by what was drawn there before.
  const title = titled.replace(/^\P{L}+(?:\S\s{2,})?/u, '');
  const offered = options.filter((option) => option.kind !== 'mode');
  return {
    id: [title, ...said, ...offered.map((option) => option.label)].join('\u0000'),
    title,
    head: null,
    detail: detail.filter((line) => line !== ''),
    cut: cut ? 'bottom' : null,
    options,
    cursor,
    amendKey: null,
    stacked,
    startsOnly: cut,
  };
}
