/**
 * A staged job is two strings that nothing compares: the queue, which the relay
 * has to hold, and the name, which the queue's processor has to look for. One
 * that is off is stored like the others, and its work is not done. So each is a
 * constant that both ends read, and never the same text typed twice.
 */
import ts from 'typescript';
import { filesOf } from '../support/constants.mjs';
import { isApi, isProduction } from '../support/paths.mjs';
import { nodesUnder, propertyOf } from '../support/statements.mjs';

const REGISTRY = 'apps/api/src/queue/queue.module.ts';

const queuesIn = (text = '') => [...text.matchAll(/\bQUEUE_NAMES\.(\w+)/g)].map(([, name]) => name);

/** What the processors of each queue mention: a job's name is one of these words. */
function wordsOfProcessors(tree, parse) {
  const words = new Map();
  for (const { path, text } of filesOf(tree)) {
    if (!path.endsWith('.processor.ts')) continue;
    const said = nodesUnder(parse(path, text), ts.isIdentifier).map((word) => word.text);
    for (const queue of queuesIn(text.match(/@Processor\([^)]*/)?.[0])) words.set(queue, said);
  }
  return words;
}

/** The queues that `queue.module.ts` hands to the relay. */
const queuesFed = (tree, parse) =>
  nodesUnder(parse(REGISTRY, tree.read(REGISTRY) ?? ''), ts.isObjectLiteralExpression)
    .map((registration) => registration.getText())
    .filter((registration) => registration.includes('stagedOnOutbox: true'))
    .flatMap(queuesIn);

/** A constant; what a variable holds is not known. */
const isConstant = (name) => /^[A-Z][A-Z\d_]*$/.test(name.getText());

export default {
  rule: 'apps/api/CONTRIBUTING.md#6. Events and jobs',
  fix: 'Name the queue by `QUEUE_NAMES`, mark it `stagedOnOutbox: true` in `apps/api/src/queue/queue.module.ts`, and compare the job’s name in its processor by the constant that stages it, as `apps/api/src/sessions/infrastructure/session-wakes.processor.ts` does.',
  reads: (path) => isApi(path) && isProduction(path),
  prepare: (tree, { parse }) => ({
    fed: queuesFed(tree, parse),
    words: wordsOfProcessors(tree, parse),
  }),
  on: {
    ObjectLiteralExpression(job, { facts, hit }) {
      const name = propertyOf(job, 'jobName')?.initializer;
      const at = propertyOf(job, 'queue')?.initializer;
      if (!name || !at) return;
      for (const typed of [at, name].filter(ts.isStringLiteralLike)) {
        hit(typed, 'typed here, with nothing to tie it to what the processor takes');
      }
      for (const queue of queuesIn(at.getText())) {
        const said = facts.words.get(queue) ?? [];
        if (!facts.fed.includes(queue)) hit(job, `the relay does not hold \`${queue}\``);
        else if (isConstant(name) && !said.includes(name.text)) {
          hit(name, `no processor of \`${queue}\` takes this name`);
        }
      }
    },
  },
};
