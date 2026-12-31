#!/usr/bin/env node
/**
 * TypeScript 7's compiler, for the packages whose own `typescript` stays 6
 * because something in them calls its JavaScript API, which 7 does not have.
 * Resolved from this file, so it is found however pnpm laid out
 * `node_modules`: the Docker builds do not hoist, a checkout does.
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const manifest = createRequire(import.meta.url).resolve('typescript-native/package.json');
await import(pathToFileURL(join(dirname(manifest), 'bin', 'tsc')).href);
