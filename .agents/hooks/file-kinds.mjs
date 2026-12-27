// Files that nobody reads line by line, by repository-relative path. The lists
// are here and not in `scripts/practices/support/paths.mjs`, which builds on
// them, because the verification guard needs them too, and a hook imports
// nothing from `scripts/`: a checkout may be pruned of it.

/**
 * What is written again from a file that is ours: by a tool, and the product
 * brief by whoever changed a note, in lines of thousands of characters.
 */
const GENERATED = [
  /\.gen\.\w+$/,
  // Go runs the tests of a file only when its name ends in `_test.go`.
  /_gen_test\.go$/,
  /(^|\/)(generated|protocol-schema)\//,
  /\.ledger\.json$/,
  /(^|\/)(openapi|index|browser)\.json$/,
  /^packages\/frontend\/api-client\/src\/index\.ts$/,
  /(^|\/)(pnpm-lock\.yaml|go\.sum)$/,
  /^product\/brief\.html$/,
];
export const isGenerated = (path) => GENERATED.some((written) => written.test(path));

/** Code that nothing runs: the gallery of the design system, and what an eval or a lint rule is tried on. */
const SAMPLES = [
  /^apps\/web-showcase\//,
  /^scripts\/evals\/[^/]+\/(base|cases|controls|fixtures|hidden|planted|reference)\//,
  /^biome-plugins\/fixtures\//,
  /^packages\/tsconfig\/depcruise\/__fixtures__\//,
];
export const isSample = (path) => SAMPLES.some((sample) => sample.test(path));

/** What says how much may still break a rule: a practice's count for each file, or one number for them all. */
export const isLedgerOrBudget = (path) => /(\.ledger|-budget)\.json$/.test(path);
