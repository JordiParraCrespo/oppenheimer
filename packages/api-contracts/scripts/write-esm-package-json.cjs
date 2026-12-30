#!/usr/bin/env node
/**
 * Marks `dist/esm/` as ES modules, the second half of `tsc -p tsconfig.esm.json`: the package
 * has no `"type"`, because the API requires `dist/*.js` as CommonJS.
 */
const { mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const outDir = join(__dirname, '..', 'dist', 'esm');
mkdirSync(outDir, { recursive: true });
writeFileSync(
  join(outDir, 'package.json'),
  `${JSON.stringify({ type: 'module', sideEffects: false }, null, 2)}\n`,
);
