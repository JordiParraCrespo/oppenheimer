import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitsIn } from '../support/harness.mjs';
import practice from './slice-without-a-row.mjs';

const KIT = 'packages/frontend/web';
const STATS = `${KIT}/src/stats/index.ts`;

/** The three lists of the web kit, each with these concerns. */
const kitLists = ({ table = '', readme = '', layers = '' }) => ({
  [`${KIT}/ARCHITECTURE.md`]: `# Kit\n\nIts stats.\n\n## The concerns\n\n| Concern |\n${table}\n\n## The layering\n\nstats\n`,
  [`${KIT}/README.md`]: `# Kit\n\n## What it exports\n\n${readme}\n`,
  [`${KIT}/.dependency-cruiser.cjs`]: `module.exports = kit({ leaves: [${layers}] });`,
});

test('a concern is a hit for each list of its kit that leaves it out', () => {
  const lists = kitLists({ table: '| `theme` | the theme |', layers: "'theme'" });
  assert.deepEqual(hitsIn(practice, { ...lists, [STATS]: '' }), [
    `${STATS}:1`,
    `${STATS}:1`,
    `${STATS}:1`,
  ]);
});

test('a concern that every list names is none', () => {
  const lists = kitLists({
    table: '| `stats` | the parts of a chart |',
    readme: '- **stats** — the parts of a chart.',
    layers: "'theme', 'stats'",
  });
  assert.deepEqual(hitsIn(practice, { ...lists, [STATS]: '' }), []);
});

test('a folder with no index of its own is no concern, nor is one inside a concern', () => {
  const files = {
    ...kitLists({}),
    [`${KIT}/src/types/i18next.d.ts`]: '',
    [`${KIT}/src/stats/lib/index.ts`]: '',
  };
  assert.deepEqual(hitsIn(practice, files), []);
});

test('a longer name does not stand for a shorter one', () => {
  const files = (index) => ({
    'scripts/evals/README.md': `# Evals\n\n## Which eval covers what\n\n${index}\n`,
    'scripts/evals/bot-home/run.mjs': '',
  });
  const live = '| A home on its host | `node scripts/evals/bot-home-live/run.mjs` |';
  assert.deepEqual(hitsIn(practice, files(live)), ['scripts/evals/bot-home/run.mjs:1']);
  assert.deepEqual(hitsIn(practice, files('| A home | `pnpm eval:bot-home` |')), []);
});

test('each kind of folder is a hit for each of its lists, a list that is not there included', () => {
  const listsOf = {
    'packages/frontend/mobile/src/theme/index.ts': 3,
    'apps/cli/package.json': 3,
    'packages/env/package.json': 2,
    'packages/backend/queue/package.json': 2,
    'packages/go/ws/go.mod': 2,
    'packages/shared/src/text/index.ts': 1,
    'scripts/evals/bot-home/run.ts': 1,
  };
  for (const [path, lists] of Object.entries(listsOf)) {
    assert.equal(hitsIn(practice, { [path]: '' }).length, lists, path);
  }
});

test('a package is looked for in the map and on the page of the docs', () => {
  const files = (map) => ({
    'AGENTS.md': `# Agents\n\n## Monorepo map\n\n\`\`\`\npackages/    ${map}\n\`\`\`\n`,
    'apps/docs/docs/getting-started/project-structure.md':
      '# Project Structure\n\n```\n├── math/  # Exact decimals\n```\n',
    'packages/math/package.json': '{}',
  });
  assert.deepEqual(hitsIn(practice, files('env (root .env loader)')), [
    'packages/math/package.json:1',
  ]);
  assert.deepEqual(hitsIn(practice, files('env · math (exact numbers)')), []);
});
