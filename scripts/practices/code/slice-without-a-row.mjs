/**
 * Whoever asks what a kit, a package or the evals already have reads the list and
 * not the folder: what the list leaves out is not found, and is written again.
 */
const kit = (name) => ({
  folder: new RegExp(`^packages/frontend/${name}/src/([\\w-]+)/index\\.ts$`),
  lists: [
    `packages/frontend/${name}/ARCHITECTURE.md#The concerns`,
    `packages/frontend/${name}/README.md#What it exports`,
    `packages/frontend/${name}/.dependency-cruiser.cjs`,
  ],
});

const MAP = 'AGENTS.md#Monorepo map';
const STRUCTURE = 'apps/docs/docs/getting-started/project-structure.md#Project Structure';

/** Folders by the file that makes each one of its kind, and the lists that name every one. */
const KINDS = [
  kit('web'),
  kit('mobile'),
  {
    folder: /^apps\/([\w-]+)\/package\.json$/,
    lists: [MAP, STRUCTURE, 'README.md#Repository'],
  },
  {
    folder: /^packages\/(?:backend\/|frontend\/)?([\w-]+)\/package\.json$/,
    lists: [MAP, STRUCTURE],
  },
  { folder: /^packages\/go\/([\w-]+)\/go\.mod$/, lists: [MAP, 'packages/go/README.md'] },
  {
    folder: /^packages\/shared\/src\/([\w-]+)\/index\.ts$/,
    lists: ['packages/shared/AGENTS.md#Layout'],
  },
  {
    folder: /^scripts\/evals\/([\w-]+)\/run\.(?:mjs|ts)$/,
    lists: ['scripts/evals/README.md#Which eval covers what'],
  },
];

/** The words directly under a heading, or of the whole file where no heading is named. */
function wordsOf(tree, list) {
  const [path, heading] = list.split('#');
  const text = tree.read(path) ?? '';
  const under = text.split(/^#+ /m).find((part) => part.startsWith(`${heading}\n`));
  return new Set((heading ? under : text)?.match(/[\w-]+/g));
}

export default {
  rule: '.agents/rules/edge-cases.md#Copy promises only what the code does',
  fix: 'Add its line to the list named here, in the shape of the lines beside it: `packages/frontend/web/ARCHITECTURE.md` says of each concern what it holds and its layer.',
  reads: (path) => KINDS.some(({ folder }) => folder.test(path)),
  prepare: (tree) =>
    new Map(KINDS.flatMap(({ lists }) => lists).map((list) => [list, wordsOf(tree, list)])),
  file(file) {
    const { folder, lists } = KINDS.find((kind) => kind.folder.test(file.path));
    const [, name] = file.path.match(folder);
    for (const list of lists) {
      if (!file.facts.get(list).has(name)) file.hit(1, `\`${name}\` is not in ${list}`);
    }
  },
};
