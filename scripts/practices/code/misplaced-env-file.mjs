/**
 * Every app loads the `.env` at the root. One in a package is read by nobody, or by a single tool
 * that looks beside its own files (Expo, Next, Compose), and what it sets is documented nowhere.
 *
 * Git ignores `.env` and `.env.local`, so what somebody keeps on their own machine is not a hit.
 */

/** `.env` and `.env.<anything>` in a folder. `.envrc` is another tool's. */
const ENV_FILE_IN_A_FOLDER = /\/\.env(\.[^/]+)?$/;

/** What a test or an eval is run on. */
const IS_TRIED_ON = /\/(__fixtures__|fixtures|testdata)\/|^scripts\/evals\//;

export default {
  rule: '.agents/rules/api-config.md#One `.env`, at the root of the repo',
  fix: 'Put the variable in the `.env.example` at the root, with a note on what it does, and take this file out. What only a server sets is in `deploy/dev/config/api.env.example`.',
  reads: (path) => ENV_FILE_IN_A_FOLDER.test(path) && !IS_TRIED_ON.test(path),
  file({ hit }) {
    hit(1, 'an env file outside the root of the repository');
  },
};
