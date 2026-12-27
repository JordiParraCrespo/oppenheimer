/**
 * Which files are ours to hold a practice to, by repository-relative path. A
 * practice's `reads` is built from these, so "production code" means the same
 * thing in each of them. What a tool writes and what is only a sample is listed
 * beside the hooks, which ask for it too.
 */
import { isGenerated, isSample } from '../../../.agents/hooks/file-kinds.mjs';

export { isGenerated };

const SOURCE = /\.(ts|tsx|mts|mjs)$/;
/** The samples of the link's messages are for the tests of its two ends. */
const SPEC =
  /(\.(spec|test|e2e)\.[cm]?[jt]sx?$|\.spec-support\.ts$|\/__tests__\/|\/test\/|\/protocol\/samples\.ts$|^e2e\/)/;

/** Not held to a practice either: types without code, and what is installed or built. */
const NOT_OURS = [/\.d\.[cm]?ts$/, /(^|\/)(node_modules|dist)\//];

/** Migrations are history: written once, never edited. */
const MIGRATION = /(^|\/)migrations\//;

export const isSource = (path) => SOURCE.test(path);
export const isOurs = (path) =>
  isSource(path) && !isGenerated(path) && !isSample(path) && !NOT_OURS.some((p) => p.test(path));
export const isSpec = (path) => isOurs(path) && SPEC.test(path);
export const isProduction = (path) => isOurs(path) && !SPEC.test(path) && !MIGRATION.test(path);

/** The runner and its packages, read as text: a practice gets a Go file's lines and no nodes. */
export const isGo = (path) =>
  /^(apps\/runner|packages\/go)\/.*\.go$/.test(path) && !path.endsWith('.gen.go');

/** A Go test, and the fakes and helpers in folders of their own that tests share. */
const GO_SPEC = /(_test|\/(fake|\w+test)\/\w+)\.go$/;

/** Production code in either language: what a reviewer follows and a spec has to hold. */
export const isCode = (path) => isProduction(path) || (isGo(path) && !GO_SPEC.test(path));

export const isApi = (path) => path.startsWith('apps/api/src/');
/** Puts a few first rows in the tables of several modules, by hand, on a developer's machine. */
export const SEED = 'apps/api/src/database/seed.ts';
export const isBackend = (path) => isApi(path) || path.startsWith('packages/backend/');
/** What a browser or a phone runs. */
export const isClient = (path) => /^(apps\/(web|mobile|extension)|packages\/frontend)\//.test(path);
