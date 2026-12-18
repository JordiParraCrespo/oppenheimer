import { describe, expect, it } from 'vitest';
import { botComputerFolders } from '../bot-computer';

/**
 * How the Computer tab groups a home's listing: the home's own files first,
 * then its top folders in the layout's order, a folder shown by its files.
 * The regressions: a folder's own entry drawn as a file, a top folder with
 * no file in it drawn as an empty group, or a nested folder taken for a top
 * one.
 */
const at = '2026-12-18T10:00:00Z';
const entry = (path: string, bytes = 1) => ({ path, bytes, modifiedAt: at });

describe('botComputerFolders', () => {
  it('puts the home’s own files first, then the layout’s folders, then the rest by name', () => {
    const folders = botComputerFolders([
      entry('zeta/'),
      entry('zeta/z.txt'),
      entry('files/'),
      entry('files/report.pdf'),
      entry('bin/'),
      entry('projects/'),
      entry('projects/invoices/'),
      entry('projects/invoices/report.py'),
      entry('SOUL.md'),
      entry('alpha/'),
      entry('alpha/a.txt'),
      entry('empty/'),
    ]);
    expect(folders.map((folder) => folder.name)).toEqual([
      '',
      'projects',
      'files',
      'alpha',
      'zeta',
    ]);
    expect(folders[1]?.files.map((file) => file.path)).toEqual(['projects/invoices/report.py']);
    expect(folders.some((folder) => folder.name === 'bin' || folder.name === 'empty')).toBe(false);
  });

  it('answers nothing for an empty listing', () => {
    expect(botComputerFolders([])).toEqual([]);
  });
});
