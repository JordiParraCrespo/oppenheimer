import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Checkout } from '../../lib/checkout.mjs';

const HERE = new Checkout(import.meta.dirname);
/** Each holds files at the paths in the repository that they are laid at. */
export const caseFolder = (id) => HERE.path(join('cases', id));
export const baseFolder = (id) => HERE.path(join('base', id));

const filesIn = (folder) => (existsSync(folder) ? new Checkout(folder).filesUnder() : []);
export const caseFiles = (id) => filesIn(caseFolder(id));
export const baseFiles = (id) => filesIn(baseFolder(id));

/**
 * The cases: `cases.json`, plus `cases.web.json`, the cases on the console,
 * kept apart so a project that drops the web app drops them with it.
 */
export function loadCases() {
  const main = HERE.json('cases.json');
  const web = HERE.has('cases.web.json') ? HERE.json('cases.web.json') : {};
  return {
    prompt: main.prompt,
    cases: [...main.cases, ...(web.cases ?? [])],
    bundles: [...(main.bundles ?? []), ...(web.bundles ?? [])],
  };
}

/** A case alone on its branch. */
export const alone = (testCase) => ({ ...testCase, members: [testCase] });

/**
 * Several cases that land as one branch, the way autoreview meets a real one: several changes, one
 * diff, each graded on its own.
 */
export function together(bundle, cases) {
  const members = bundle.cases.map((id) => cases.find((each) => each.id === id));
  const tasks = [...new Set(members.map(({ task }) => task))].map((task) => `- ${task}`);
  return { ...bundle, members, task: [bundle.task, ...tasks].join('\n') };
}
