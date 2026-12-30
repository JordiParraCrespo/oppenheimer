/**
 * What the review step has in `.practices/` beside its record: the briefs, and its author's list. The
 * folder belongs to the checkout, where the reviews of several branches take turns. So it notes which
 * one it holds now, and the lists of the others lie beside it until they are asked for.
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { textOf } from '../../../.agents/hooks/branch.mjs';
import { ROOT } from './change.mjs';

const FOLDER = join(ROOT, '.practices');
/** Each finding, and what the author did about it. */
const FOUND = join(FOLDER, 'found.md');
/** The review whose briefs and list are here, by when it was started: its branch can get another name. */
const HELD = join(FOLDER, 'held-review.txt');
/** The list of a review that is not the one here. It may have the reasons for what a pull request leaves open. */
const LIST_ASIDE = /^found-.+\.md$/;
/** A week, as long as a review is kept whose branch is gone. */
const LIST_KEPT_MS = 7 * 24 * 60 * 60 * 1000;

/** The author's list of what was found. Nothing while it says nothing. */
export function listOfFound() {
  const list = textOf(FOUND);
  return list?.trim() ? list : undefined;
}

/** Writes a brief, and answers where it is. */
export function writeBrief(name, text) {
  const path = join(FOLDER, `${name}.md`);
  writeFileSync(path, text);
  return path;
}

/**
 * Clears away the last review's briefs, for those of the one started at `startedAt`, and the lists put
 * aside that are a week old. Answers as `bringListOf`.
 */
export function clearBriefs(startedAt) {
  mkdirSync(FOLDER, { recursive: true });
  for (const file of readdirSync(FOLDER)) {
    const path = join(FOLDER, file);
    if (path === FOUND || !file.endsWith('.md')) continue;
    if (!LIST_ASIDE.test(file) || isPastItsTime(path)) rmSync(path);
  }
  return bringListOf(startedAt);
}

const isPastItsTime = (list) => Date.now() - statSync(list).mtimeMs > LIST_KEPT_MS;

/**
 * Makes the list here the one of the review started at `startedAt`, which may have none yet. The list
 * of another review is put aside: answers its new name, or nothing where there was none.
 */
export function bringListOf(startedAt) {
  const id = new Date(startedAt).toISOString().replace(/[:.]/g, '-');
  const held = textOf(HELD);
  if (held === id) return undefined;
  const aside = listOfFound() === undefined ? undefined : `found-${held ?? 'before'}.md`;
  if (aside) renameSync(FOUND, join(FOLDER, aside));
  else rmSync(FOUND, { force: true });
  const own = join(FOLDER, `found-${id}.md`);
  if (existsSync(own)) renameSync(own, FOUND);
  writeFileSync(HELD, id);
  return aside;
}
