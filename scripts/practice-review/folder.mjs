/** What the review step has in `.practices/` beside its record: the briefs, and its author's list. */
import { mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { textOf } from '../../.agents/hooks/branch.mjs';
import { ROOT } from './change.mjs';

const FOLDER = join(ROOT, '.practices');
/** Each finding, and what the author did about it. */
const FOUND = join(FOLDER, 'found.md');
/** The list of the review before, which may have the reasons for what a pull request leaves open. */
const FOUND_BEFORE = join(FOLDER, 'found-before.md');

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

/** Clears the last review's briefs away, and moves its list aside. Answers whether there was one. */
export function clearBriefs() {
  mkdirSync(FOLDER, { recursive: true });
  const hasList = listOfFound() !== undefined;
  if (hasList) renameSync(FOUND, FOUND_BEFORE);
  for (const path of readdirSync(FOLDER).map((file) => join(FOLDER, file))) {
    if (path.endsWith('.md') && path !== FOUND_BEFORE) rmSync(path);
  }
  return hasList;
}
