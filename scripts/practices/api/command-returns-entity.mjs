/**
 * A command that answers its entity hands a writer to whoever dispatched it,
 * and what one screen shows becomes something every other caller waits for.
 */
import { isApi } from '../support/paths.mjs';

/** Any but a token's: its secret exists only in the command that made it. */
const ENTITY = /\b(?!\w*Token)[A-Z]\w*Entity\b/;
const RESULT = /(Result|Outcome|Answer|Response)$/;

/** `interface RestoreProjectResult { project: ProjectEntity }`, the same thing in an envelope. */
function hitEnvelope(node, file) {
  if (RESULT.test(node.name.text) && ENTITY.test(file.textOf(node))) {
    file.hit(node, `${node.name.text} carries an entity`);
  }
}

export default {
  rule: '.agents/rules/nestjs-architecture.md#CQRS command/query handlers',
  fix: 'Return the id (`Promise<AggregateID>`, or `Promise<BotId>` where it has a type) and have the controller dispatch the query that reads it back, as `bots/commands/create-bot/` does.',
  reads: (path) => isApi(path) && /\/commands\/.*\.command(-handler)?\.ts$/.test(path),
  on: {
    MethodDeclaration(node, file) {
      const answer = node.type ? file.textOf(node.type) : '';
      if (file.textOf(node.name) === 'execute' && ENTITY.test(answer)) {
        file.hit(node, `a command that answers ${answer}`);
      }
    },
    InterfaceDeclaration: hitEnvelope,
    TypeAliasDeclaration: hitEnvelope,
  },
};
