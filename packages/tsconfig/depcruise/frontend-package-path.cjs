/**
 * A pattern for imports of packages in `packages/frontend`. Dependency-cruiser
 * names a file from the package it runs in: `../consumer/dist/index.d.ts` from
 * one beside it, `../../packages/frontend/consumer/dist/index.d.ts` from an
 * app. An import that does not resolve, because the package is not built, not
 * declared or not there, keeps its name: `@oppenheimer/frontend-consumer`.
 *
 * @param {string} path from `packages/frontend` on, as a pattern: `consumer|admin`
 */
module.exports = function frontendPackagePath(path) {
  return `^(\\.\\./|\\.\\./\\.\\./packages/frontend/|@oppenheimer/frontend-)(${path})(/|$)`;
};
