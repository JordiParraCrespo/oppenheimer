/** Whether each case is a real test of the brief, without an agent. */
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { Checkout, ROOT } from '../../lib/checkout.mjs';
import { baseFiles, caseFiles } from './cases.mjs';

/** What is wrong with the cases, without an agent or a worktree. */
export function validateCases(cases, { exists = (path) => new Checkout().has(path) } = {}) {
  const problems = [];
  const ids = new Set();
  const ts = createRequire(join(ROOT, 'package.json'))('typescript');
  for (const testCase of cases) {
    const where = `case ${testCase.id}`;
    if (ids.has(testCase.id)) problems.push(`${where}: duplicate id`);
    ids.add(testCase.id);
    for (const field of ['task', 'commit']) {
      if (!testCase[field]) problems.push(`${where}: no ${field}`);
    }
    const files = caseFiles(testCase.id);
    const base = baseFiles(testCase.id);
    if (files.length === 0) problems.push(`${where}: no files under cases/${testCase.id}/`);
    // A case adds files the repository does not have, so the diff is the case
    // and nothing it overwrote; a file it changes comes from its own base.
    for (const file of [...files, ...base]) {
      if (exists(file) && !base.includes(file))
        problems.push(`${where}: ${file} already exists in the repository`);
      const dir = files.includes(file) ? 'cases' : 'base';
      const source = readFileSync(join(import.meta.dirname, dir, testCase.id, file), 'utf8');
      if (/\.(ts|tsx)$/.test(file)) {
        const out = ts.transpileModule(source, {
          fileName: file,
          reportDiagnostics: true,
          compilerOptions: { jsx: ts.JsxEmit.ReactJSX, experimentalDecorators: true },
        });
        for (const d of out.diagnostics ?? []) {
          problems.push(
            `${where}: ${file} does not parse: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`,
          );
        }
      }
    }
    if (testCase.decoyOf) {
      const planted = cases.find((c) => c.id === testCase.decoyOf);
      if (!planted?.expect) problems.push(`${where}: decoyOf names no planted case`);
      if (testCase.expect) problems.push(`${where}: a decoy expects no finding`);
      continue;
    }
    if (!testCase.from) problems.push(`${where}: no "from" (the pull request the bug came from)`);
    if (!testCase.expect?.files?.length) problems.push(`${where}: expects no file`);
    try {
      new RegExp(testCase.expect?.match ?? '', 'i');
    } catch (error) {
      problems.push(`${where}: match is not a regex: ${error.message}`);
    }
    for (const file of testCase.expect?.files ?? []) {
      if (!files.includes(file) && !base.includes(file))
        problems.push(`${where}: expects ${file}, which it does not add`);
    }
    for (const { file, contains } of testCase.validate ?? []) {
      const dir = files.includes(file) ? 'cases' : 'base';
      const path = join(import.meta.dirname, dir, testCase.id, file);
      if (!existsSync(path) || !readFileSync(path, 'utf8').includes(contains)) {
        problems.push(
          `${where}: ${file} after the case no longer holds ${JSON.stringify(contains)}`,
        );
      }
    }
  }
  return problems;
}

/** What is wrong with the bundles: an unknown case, or two cases writing one path. */
export function validateBundles({ cases, bundles }) {
  const problems = [];
  for (const bundle of bundles) {
    const seen = new Map();
    for (const id of bundle.cases) {
      if (!cases.some((c) => c.id === id)) problems.push(`bundle ${bundle.id}: no case ${id}`);
      for (const file of [...caseFiles(id), ...baseFiles(id)]) {
        if (seen.has(file) && seen.get(file) !== id) {
          problems.push(`bundle ${bundle.id}: ${id} and ${seen.get(file)} both write ${file}`);
        }
        seen.set(file, id);
      }
    }
    if (!bundle.task || !bundle.commit) problems.push(`bundle ${bundle.id}: no task or commit`);
  }
  return problems;
}
