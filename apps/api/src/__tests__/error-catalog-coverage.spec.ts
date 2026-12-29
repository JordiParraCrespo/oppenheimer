import { existsSync, globSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { AllExceptionsFilter, AppError } from '@oppenheimer/backend-core';
import { describe, expect, it } from 'vitest';

/**
 * An error code is a four-part contract:
 * the catalog entry, an `@ApiProblemResponse` on the endpoint, a row in
 * `errors.md`, and a message in every locale.
 *
 * The first is the only part the compiler sees. This covers the two that are
 * silently skippable: a missing docs row makes the problem `type` URI a dead
 * link, and a missing translation drops every client back to a generic
 * sentence.
 */

const SRC = resolve(__dirname, '..');
const REPO_ROOT = resolve(__dirname, '../../../..');
const ERRORS_DOC = join(REPO_ROOT, 'apps/docs/docs/errors.md');
const TRANSLATIONS = join(REPO_ROOT, 'packages/translations');
const PACKAGES = join(REPO_ROOT, 'packages/backend');

/** An entry of a catalog, or a problem document written out: `code: 'TENANT_001'`. */
const ENTRY = /code:\s*'([A-Z][A-Z0-9_]*)'/g;
/** The building blocks list their codes without an entry. */
const GENERIC = /'(GENERIC\.[A-Z0-9_]+)'/g;

/** The codes in the files. The lines of a comment are left out: its example may name any code. */
function codesIn(files: string[], pattern: RegExp): string[] {
  return files.flatMap((file) => {
    const code = readFileSync(file, 'utf8').replace(/^\s*[/*].*$/gm, '');
    return [...code.matchAll(pattern)].map((match) => match[1]);
  });
}

const packageFiles = globSync(`${PACKAGES}/*/src/**/*.ts`).filter(
  (file) => !/__tests__|\.spec\./.test(file),
);
/** The codes of the modules' catalogs, and those that a package refuses with by itself. */
const codes = [
  ...codesIn(globSync(`${SRC}/**/*.errors.ts`), ENTRY),
  ...codesIn(packageFiles, ENTRY),
];
/** Kept apart from the others, because no locale has a message for one. */
const genericCodes = codesIn(packageFiles, GENERIC);

const filter = new AllExceptionsFilter();

/** Where the problem `type` of a code points on the page. */
function anchorOf(code: string): string {
  const refusal = new AppError({ code, message: code, httpStatus: 400 });
  return new URL(filter.toProblemDetails(refusal).type).hash.slice(1);
}

function localeCodes(locale: string): Set<string> {
  const bundle = JSON.parse(readFileSync(join(TRANSLATIONS, locale, 'index.json'), 'utf8'));
  return new Set(Object.keys(bundle.errors?.byCode ?? {}));
}

const locales = readdirSync(TRANSLATIONS, { withFileTypes: true })
  // Locale directories contain a compiled index bundle. Other package folders,
  // such as scripts and caches, can live beside them.
  .filter(
    (entry) => entry.isDirectory() && existsSync(join(TRANSLATIONS, entry.name, 'index.json')),
  )
  .map((entry) => entry.name);

describe('error catalog coverage', () => {
  it('finds the catalogs and locales to check', () => {
    expect(codes.length).toBeGreaterThan(20);
    expect(codes).toEqual(expect.arrayContaining(['TENANT_001', 'VALIDATION_FAILED']));
    expect(genericCodes).toContain('GENERIC.VERSION_CONFLICT');
    expect(locales.length).toBeGreaterThan(1);
  });

  it('declares each code exactly once', () => {
    const duplicates = codes.filter((code, index) => codes.indexOf(code) !== index);
    expect([...new Set(duplicates)]).toEqual([]);
  });

  it('documents every code in errors.md', () => {
    const page = readFileSync(ERRORS_DOC, 'utf8');
    const missing = [...codes, ...genericCodes].flatMap((code) => {
      const anchor = anchorOf(code);
      const row = `\`${code}\` <a id="${anchor}" />`;
      return page.includes(row) || page.includes(`{#${anchor}}`) ? [] : [row];
    });
    expect(missing).toEqual([]);
  });

  it('translates every code in every locale', () => {
    const missing = locales.flatMap((locale) => {
      const translated = localeCodes(locale);
      return codes.filter((code) => !translated.has(code)).map((code) => `${locale}: ${code}`);
    });
    expect(missing).toEqual([]);
  });
});
