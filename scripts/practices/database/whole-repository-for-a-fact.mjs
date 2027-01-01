/**
 * A repository port is all that its owner can do to its rows. Another module
 * that takes it to read one thing may also write them, past what the owner keeps
 * true, and is one more reason the owner cannot change it.
 */
import { basename } from 'node:path';
import { moduleOf } from '../../../packages/tsconfig/depcruise/api-modules.cjs';
import { importedPaths } from '../support/imports.mjs';
import { isApi, isProduction } from '../support/paths.mjs';
import { isWrite, methodsCalledOn } from '../support/ports.mjs';

/** `bots/bot`, of a repository port and of the entity it stores alike. */
const aggregateOf = (path) => `${moduleOf(path)}/${basename(path).split('.')[0]}`;

/** What a file calls on a port it holds, and what it names in `Pick<BotRepositoryPort, 'findForTurn'>`. */
function methodsTaken(port, text) {
  const picked = text.match(new RegExp(`\\bPick<\\s*${port},([^>]*)>`))?.[1] ?? '';
  return [...methodsCalledOn(port, text), ...(picked.match(/\w+/g) ?? [])];
}

/** The line that takes it, which is the one with `Pick<` where the formatter broke that. */
function lineTaking(port, text) {
  const at = text.search(new RegExp(`(: |\\bPick<\\s*)${port}\\b`));
  return text.slice(0, at).split('\n').length;
}

/** The repository ports of other modules that a file takes, and what it takes them for. */
function portsTaken(source) {
  return [...importedPaths(source)]
    .filter(([port]) => port.endsWith('RepositoryPort'))
    .filter(([, path]) => moduleOf(path) !== moduleOf(source.fileName))
    .map(([port, path]) => ({
      port,
      aggregate: aggregateOf(path),
      methods: methodsTaken(port, source.text),
    }));
}

/** `profile users/user`: a module, and an aggregate of another's that it writes, so takes whole. */
const writingOf = (path, aggregate) => `${moduleOf(path)} ${aggregate}`;

function surveyAggregates(tree, { parse }) {
  const paths = tree.list('apps/api/src').filter(isProduction);
  const written = new Set();
  for (const path of paths.filter((path) => tree.read(path).includes('.repository.port'))) {
    for (const { aggregate, methods } of portsTaken(parse(path, tree.read(path)))) {
      if (methods.some(isWrite)) written.add(writingOf(path, aggregate));
    }
  }
  const entities = paths.filter((path) => path.endsWith('.entity.ts'));
  return { aggregates: new Set(entities.map(aggregateOf)), written };
}

export default {
  rule: 'apps/api/CONTRIBUTING.md#2. Dependencies between modules',
  fix: 'Take a port that answers this and nothing else, from its owner: an interface in the owner’s `application/` and a token it exports, as `UserLookupPort` and `USER_LOOKUP` in `apps/api/src/users/`. Use the one that is there, or add it there. A `Pick` counts where the owner makes it and gives it a token, as `ArtifactCountReader` in `apps/api/src/artifacts/`.',
  reads: (path) => isApi(path) && isProduction(path),
  prepare: surveyAggregates,
  file(file) {
    const { aggregates, written } = file.facts;
    for (const { port, aggregate, methods } of portsTaken(file.source)) {
      // With no entity beside it, as `bot-ledger` has none, a port is a reader already.
      if (!aggregates.has(aggregate) || written.has(writingOf(file.path, aggregate))) continue;
      if (methods.length === 0) continue;
      file.hit(lineTaking(port, file.text), `another module’s \`${port}\`, for \`${methods[0]}\``);
    }
  },
};
