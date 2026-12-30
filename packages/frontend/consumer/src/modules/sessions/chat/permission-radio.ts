import type { PermissionOption, PermissionPromptSpec } from '@oppenheimer/shared/sessions';
import type { ChatPermissionPrompt } from './permission-prompt';

/**
 * A dialog whose options are radio buttons under a bar, each with the key that
 * picks it, the way Grok draws it: read apart from the numbered lists because
 * its numbers start at 2, its title is the agent's own words, and the last
 * option has no key.
 */

/** How many rows of the bottom of the screen a dialog may take. */
const DIALOG_ROWS = 40;
/** The bar down its left side, with what follows it. */
const BAR = /^\s*┃(.*)$/u;
const TITLE = /^\s*›\s+(\S.*)$/u;
/** A row of the command, or one it wrapped onto; a wrapped row ends in a dot. */
const COMMAND = /^\s*[│┆] ?(.*)$/u;
const WRAPPED = /·$/u;
const OPTION = /^\s*(?:(\d)\s+)?\(([○●])\)\s+(\S.*)$/u;

type RadioSpec = PermissionPromptSpec & Required<Pick<PermissionPromptSpec, 'radio'>>;

interface Radio {
  key: string | null;
  label: string;
  cursor: boolean;
}

/** The options a dialog's rows end on, a long label's rows joined. */
function radiosOf(rows: readonly string[]): Radio[] {
  const radios: Radio[] = [];
  for (const row of rows) {
    const match = OPTION.exec(row);
    const last = radios.at(-1);
    if (match) {
      radios.push({
        key: match[1] ?? null,
        cursor: match[2] === '●',
        label: (match[3] ?? '').trim(),
      });
    } else if (last && row.trim() !== '') {
      last.label = `${last.label} ${row.trim()}`;
    }
  }
  return radios;
}

/** The command a dialog shows, each line of it on one row again. */
function commandOf(rows: readonly string[]): string[] {
  const lines: string[] = [];
  let goesOn = false;
  for (const row of rows) {
    const part = COMMAND.exec(row)?.[1]?.trimEnd();
    if (part === undefined) continue;
    const text = part.replace(WRAPPED, '');
    if (goesOn) lines.push(`${lines.pop() ?? ''} ${text.trimStart()}`);
    else lines.push(text);
    goesOn = WRAPPED.test(part);
  }
  return lines;
}

/** The dialog with radio buttons at the bottom of a screen; none when none is drawn, or it cannot be answered. */
export function readPermissionRadio(
  spec: RadioSpec,
  screen: readonly string[],
): ChatPermissionPrompt | null {
  const drawn = screen.slice(-DIALOG_ROWS).filter((row) => row.trim() !== '');
  if (!spec.radio.keys.test(drawn.at(-1)?.trim() ?? '')) return null;
  const barred = drawn.slice(0, -1).map((row) => BAR.exec(row)?.[1]);
  const rows = barred.slice(barred.lastIndexOf(undefined) + 1).map((row) => (row ?? '').trimEnd());
  const titleAt = rows.findIndex((row) => TITLE.test(row));
  const firstAt = rows.findIndex((row) => OPTION.test(row));
  if (titleAt < 0 || firstAt < titleAt) return null;

  const said = rows.slice(titleAt, firstAt);
  const commandAt = said.findIndex((row) => COMMAND.test(row));
  const command = commandOf(said);
  const titled = commandAt < 0 ? said : said.slice(0, commandAt);
  const title = titled
    .map((row) => (TITLE.exec(row)?.[1] ?? row).trim())
    .filter((row) => row !== '')
    .join(' ');

  const radios = radiosOf(rows.slice(firstAt));
  const options: PermissionOption[] = [];
  for (const [index, { key, label }] of radios.entries()) {
    const rule = spec.choices.find((choice) => choice.label.test(label));
    // One it cannot tell, or without its key, is no option to offer.
    if (!rule || (key === null && rule.kind !== 'mode')) return null;
    options.push({ label, kind: rule.kind, index, key });
  }
  const kinds = options.map((option) => option.kind);
  if (!kinds.includes('once') || !kinds.includes('deny')) return null;

  const detail = command.map((line, index) => (index === 0 ? `$ ${line}` : line));
  const offered = options.filter((option) => option.kind !== 'mode');
  return {
    id: [title, ...detail, ...offered.map((option) => option.label)].join('\u0000'),
    title,
    head: null,
    detail,
    cut: null,
    options,
    cursor: Math.max(
      0,
      radios.findIndex((radio) => radio.cursor),
    ),
    amendKey: null,
  };
}
