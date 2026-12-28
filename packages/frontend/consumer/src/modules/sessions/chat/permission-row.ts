import type { PermissionOption, PermissionPromptSpec } from '@oppenheimer/shared/sessions';
import type { ChatPermissionPrompt } from './permission-prompt';

/**
 * A dialog whose options are one row under its question (`Allow once   Allow
 * always   Reject`), the way OpenCode draws it: read apart from the numbered
 * lists because nothing in its words says where the cursor is, or where the
 * options start.
 */

/** The colour behind a character, by its row and column on the screen: how a row of options shows its cursor. */
export type ScreenShade = (row: number, column: number) => number | string | undefined;

/** How many rows of the bottom of the screen a dialog may take. */
const DIALOG_ROWS = 40;
/** The bar down a dialog's left side, and what pads a line after it. */
const BAR = /^[\s│┃]+/u;
const GAP = / {2,}/;

type AcrossSpec = PermissionPromptSpec & Required<Pick<PermissionPromptSpec, 'across'>>;

interface Row {
  /** Where it is on the screen. */
  at: number;
  raw: string;
  text: string;
}

/** The bottom of the screen, its bar and the column drawn beside the dialog taken off. */
function dialogRows(spec: AcrossSpec, screen: readonly string[]): Row[] {
  const from = Math.max(0, screen.length - DIALOG_ROWS);
  const bottom = screen.slice(from);
  const side = Math.max(...bottom.map((row) => row.search(spec.across.beside)));
  return bottom.map((row, index) => {
    const raw = (side > 0 ? row.slice(0, side) : row).trimEnd();
    return { at: from + index, raw, text: raw.replace(BAR, '') };
  });
}

/** The options a row starts with, each with where its label is; what follows them is hints. */
function optionsOf(spec: AcrossSpec, row: Row): Array<PermissionOption & { column: number }> {
  const options: Array<PermissionOption & { column: number }> = [];
  let column = row.raw.length - row.text.length;
  for (const cell of row.text.split(GAP)) {
    const rule = spec.choices.find((choice) => choice.label.test(cell));
    if (!rule) break;
    column = row.raw.indexOf(cell, column);
    options.push({
      label: cell,
      kind: rule.kind,
      index: options.length,
      key: rule.key ?? null,
      column,
    });
    column += cell.length;
  }
  return options;
}

/** The index of the lowest row that is one of these, or -1. */
function lowest(rows: readonly Row[], is: (row: Row) => boolean): number {
  for (let at = rows.length - 1; at >= 0; at--) {
    const row = rows[at];
    if (row && is(row)) return at;
  }
  return -1;
}

/** Whether everything under a dialog's last row is its own hints: a dialog is the last thing on the screen. */
const endsWith = (rows: readonly Row[], hint: RegExp) =>
  rows.some((row) => hint.test(row.text)) &&
  rows.every((row) => row.text === '' || hint.test(row.text));

/** The first row of the dialog `under` is in, whose bar runs down it without a break. */
const topOver = (rows: readonly Row[], under: number) =>
  lowest(rows.slice(0, under), (row) => row.raw === '') + 1;

/**
 * The row its question is on: the first of the dialog's own, which its bar
 * runs down without a break, so a line of the command that reads like the
 * question hides nothing over it.
 */
function titleOver(rows: readonly Row[], under: number, titles: readonly RegExp[]): number {
  const top = topOver(rows, under);
  const at = rows
    .slice(top, under)
    .findIndex((row) => titles.some((title) => title.test(row.text)));
  return at < 0 ? -1 : top + at;
}

/**
 * The option under the cursor, told only by the colour behind it: the one
 * unlike the gap past it, or, in a theme that paints every option, the one
 * unlike the others. -1 when neither tells one, and nothing is answered: an
 * arrow walked from the wrong option takes another.
 */
function cursorOf(shades: ReadonlyArray<{ on: unknown; past: unknown }>): number {
  const lone = (is: (shade: { on: unknown; past: unknown }) => boolean) =>
    shades.filter(is).length === 1 ? shades.findIndex(is) : -1;
  const raised = lone(({ on, past }) => on !== past);
  if (raised >= 0 || shades.length < 3) return raised;
  return lone(({ on }) => shades.filter((other) => other.on === on).length === 1);
}

const words = (title: string) => title.replace(/^\P{L}+/u, '');

/** The field a refusal opened, which takes the person's words or none. */
function readNoteStep(
  spec: PermissionPromptSpec,
  rows: readonly Row[],
): ChatPermissionPrompt | null {
  const step = spec.noteStep;
  if (!step) return null;
  const hintAt = lowest(rows, (row) => step.hint.test(row.text));
  const at = titleOver(rows, hintAt, [step.title]);
  if (at < 0 || !endsWith(rows.slice(hintAt), step.hint)) return null;
  const title = words(rows[at]?.text ?? '');
  return {
    id: title,
    title,
    head: null,
    detail: [],
    options: [
      { label: title, kind: 'deny', index: 0, key: step.send },
      { label: 'Cancel', kind: 'back', index: 1, key: step.back },
    ],
    cursor: 0,
    amendKey: '',
    pastesNote: spec.pastesNote === true,
    step: true,
  };
}

/** The dialog with its options in a row at the bottom of a screen; none when none is drawn. */
export function readPermissionRow(
  spec: AcrossSpec,
  screen: readonly string[],
  shade: ScreenShade,
): ChatPermissionPrompt | null {
  const rows = dialogRows(spec, screen);
  const optionsAt = lowest(rows, (row) => optionsOf(spec, row).length > 1);
  const row = rows[optionsAt];
  // The hints may share the options' row, or have one of their own on a narrow screen.
  const hinted = row !== undefined && spec.across.hint.test(row.text);
  const under = rows.slice(optionsAt + 1);
  if (
    !row ||
    !(hinted ? under.every(({ text }) => text === '') : endsWith(under, spec.across.hint))
  )
    return readNoteStep(spec, rows);
  const titleAt = titleOver(rows, optionsAt, spec.titles);
  if (titleAt < 0) return null;

  const found = optionsOf(spec, row);
  const kinds = found.map((option) => option.kind);
  const allows = kinds.includes('once') || kinds.includes('always');
  const refuses = kinds.includes('deny') || kinds.includes('back');
  if (!allows || !refuses) return null;

  const cursor = cursorOf(
    found.map(({ column, label }) => ({
      on: shade(row.at, column),
      past: shade(row.at, column + label.length + 1),
    })),
  );
  if (cursor < 0) return null;
  const tall = rows.slice(topOver(rows, optionsAt)).filter(({ raw }) => raw !== '').length;
  const titled = rows[titleAt]?.text ?? '';
  const title = words(titled);
  const detail = rows
    .slice(titleAt + 1, optionsAt)
    .map(({ text }) => text)
    .filter((text) => text !== '');
  return {
    id: [title, ...detail, ...found.map((option) => option.label)].join('\u0000'),
    title,
    head: null,
    detail,
    cut: tall >= spec.across.rows ? 'bottom' : null,
    options: found.map(({ column: _column, ...option }) => option),
    cursor,
    amendKey: null,
    across: true,
    startsOnly: spec.startsOnly === true,
    step: spec.steps?.some((step) => step.test(titled)) === true,
  };
}
