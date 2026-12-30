#!/usr/bin/env node
// The pending changesets assemble into a release plan, the way the Release
// workflow's `changeset version` assembles them on main. A changeset that
// names an ignored package (`.changeset/config.json`) beside versioned ones
// is refused there, after merge; this refuses it in `ci:local` instead.
import { createRequire } from 'node:module';
import { Check } from '../../lib/check.mjs';

// `@changesets/cli`'s own copy, so the plan is the one it builds.
const fromCli = createRequire(
  createRequire(import.meta.url).resolve('@changesets/cli/package.json'),
);
const getReleasePlan = fromCli('@changesets/get-release-plan').default;

export class Changesets extends Check {
  name = 'Changesets';

  async problems() {
    try {
      const { changesets } = await getReleasePlan(this.checkout.root);
      this.pending = changesets.length;
      return [];
    } catch (error) {
      return [error instanceof Error ? error.message : String(error)];
    }
  }

  summary() {
    return `${this.pending} assemble into a release plan`;
  }
}

await Changesets.runIfMain(import.meta.url);
