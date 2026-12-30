/**
 * The module layout: a business module directly under an app's `src/`, its
 * files grouped by the view that owns them rather than by technical kind.
 *
 * - `screens/`, `tables/`, `dialogs/` and `forms/` are families: they hold
 *   units. A unit is one file, or a folder entered through the file that has
 *   the folder's name. A unit may also stand at the module's root.
 * - A folder unit keeps its own hooks in its `hooks/` and its plain helpers in
 *   its `lib/`, however few they are.
 * - `components/`, `hooks/` and `lib/` at the module's root hold what several
 *   units use.
 *
 * The import rules (`frontend-app.cjs`) and `scripts/checks/frontend/structure.mjs`
 * both read the tree through this file, so they cannot disagree on it.
 */
const { existsSync, readdirSync } = require('node:fs');
const { join } = require('node:path');

/** What `src/` holds beside modules. */
const APP_DIRS = [
  '__tests__',
  'components',
  'features',
  'lib',
  'providers',
  'routes',
  'styles',
  'types',
];
const FAMILIES = ['screens', 'tables', 'dialogs', 'forms'];
const SHARED = ['components', 'hooks', 'lib', '__tests__'];
/** Where a unit keeps its own hooks and plain helpers, whatever their number. */
const UNIT_DIRS = ['hooks', 'lib'];
/** What takes props and never reads, by its path in the module: `components/`, `forms/` and the files directly in `tables/`. */
const TAKES_PROPS = 'components/|forms/|tables/[^/]+$';

const entriesOf = (dir) => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }) : []);
const dirsOf = (dir) =>
  entriesOf(dir)
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

/** The modules directly under `src`. */
function modulesIn(src) {
  return dirsOf(src).filter((name) => !APP_DIRS.includes(name));
}

/**
 * A module's folder units, nested ones included, as paths under the module:
 * `tables/runs-table`, `dialogs/automation-editor-dialog/editor-trigger-step`.
 */
function unitsIn(moduleDir) {
  const units = [];
  const visit = (path) => {
    units.push(path);
    for (const name of dirsOf(join(moduleDir, path))) {
      if (!UNIT_DIRS.includes(name)) visit(`${path}/${name}`);
    }
  };
  for (const name of dirsOf(moduleDir)) {
    if (SHARED.includes(name)) continue;
    if (!FAMILIES.includes(name)) visit(name);
    else for (const unit of dirsOf(join(moduleDir, name))) visit(`${name}/${unit}`);
  }
  return units;
}

const nameOf = (unit) => unit.split('/').pop();

/** The files of a unit that code outside it may import: its entry, its skeleton, and what it declares. */
function publicFilesOf(unit, { exposes = [] } = {}) {
  return [nameOf(unit), `${nameOf(unit)}-skeleton`, ...exposes];
}

module.exports = {
  FAMILIES,
  SHARED,
  TAKES_PROPS,
  UNIT_DIRS,
  modulesIn,
  nameOf,
  publicFilesOf,
  unitsIn,
};
