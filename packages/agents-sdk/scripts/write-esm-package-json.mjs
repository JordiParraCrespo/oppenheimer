#!/usr/bin/env node
// `dist/*.js` is CommonJS and `dist/esm/*.js` the same source as ES modules;
// the nearest package.json is what tells Node and the bundlers which.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const out = fileURLToPath(new URL('../dist/esm/', import.meta.url));
mkdirSync(out, { recursive: true });
writeFileSync(
  `${out}package.json`,
  `${JSON.stringify({ type: 'module', sideEffects: false }, null, 2)}\n`,
);
