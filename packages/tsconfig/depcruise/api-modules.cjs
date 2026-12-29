/**
 * What a module of the API is: a folder of `apps/api/src/`, or a folder in the `modules/` of one.
 * That is how a module too large to read is taken apart and stays in its place. One inside another
 * is a module like any other, so it has the whole shape, tables of its own, and a line in
 * `module-graph.json` for each module that it imports, the one around it among them.
 *
 * The import rules, the checks of the structure and of the graph and the practices all ask here, so
 * they cannot disagree.
 */
const { existsSync, readdirSync } = require('node:fs');
const { join } = require('node:path');

/** What `src/` holds beside modules. */
const NO_MODULES = ['config', 'database', '__tests__'];

/** The folder of a module that holds the modules inside it. */
const INNER = 'modules';

/** A module in a pattern, by its path under `src/`. The longer one is first: of two that fit, the first is taken. */
const MODULE = `(?:[^/]+/${INNER}/[^/]+|[^/]+)`;

/** Any module but the one that `$1` stands for. The one around it, and one inside it, are others. */
const OTHER_MODULE = `(?!$1/(?!${INNER}/))${MODULE}`;

const FILE_IN_A_MODULE = new RegExp(`^(?:apps/api/)?src/(${MODULE})/`);

/** `sessions` or `sessions/modules/sharing`, of a file by its path from the repository or from `apps/api`. */
const moduleOf = (path) => FILE_IN_A_MODULE.exec(path)?.[1];

const foldersIn = (dir) =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort()
    : [];

/** The modules inside a module of `src`, each by its path there. */
const innerModulesOf = (src, module) =>
  foldersIn(join(src, module, INNER)).map((inner) => `${module}/${INNER}/${inner}`);

/** Every module of `src`, each by its path there and followed by those inside it. */
const modulesIn = (src) =>
  foldersIn(src)
    .filter((name) => !NO_MODULES.includes(name))
    .flatMap((name) => [name, ...innerModulesOf(src, name)]);

module.exports = { INNER, MODULE, NO_MODULES, OTHER_MODULE, moduleOf, modulesIn };
