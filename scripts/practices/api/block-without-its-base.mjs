/**
 * A command has its correlation id from its base, an event its id and the reason
 * in its outbox row, an entity and a value object the constructor that runs
 * `validate()`. On no base, or on the `Command` that Nest's own documentation
 * shows, a class compiles and has none of it.
 */
import ts from 'typescript';
import { baseOf } from '../support/classes.mjs';
import { importedPaths } from '../support/imports.mjs';
import { isApi, isProduction } from '../support/paths.mjs';

/** What each kind of file declares, by the bases of `@oppenheimer/backend-ddd` that it may stand on. */
const BASES = {
  command: ['CommandBase'],
  query: ['QueryBase'],
  entity: ['AggregateRoot', 'VersionedAggregateRoot', 'Entity'],
  'value-object': ['ValueObject'],
  'domain-event': ['DomainEvent'],
};
const KIND = new RegExp(`\\.(${Object.keys(BASES).join('|')})\\.ts$`);

/** What the constructor of an entity's or a value object's base sets. */
const SET_BY_BASE = /^(_id|props)$/;

/** A field that is made anew once the base has set it. One that is only declared, `declare props: X`, is not. */
const isMadeAnew = (member) =>
  ts.isPropertyDeclaration(member) &&
  SET_BY_BASE.test(member.name.getText()) &&
  !member.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.DeclareKeyword);

export default {
  rule: 'apps/api/ARCHITECTURE.md#Building blocks',
  fix: 'Extend the base that `@oppenheimer/backend-ddd` has for it (`CommandBase`, `QueryBase`, `AggregateRoot` or `Entity`, `ValueObject`, `DomainEvent`), and declare none of its fields again. In `apps/api/src/users/`, copy `commands/update-user/update-user.command.ts`, `domain/user.entity.ts` or `domain/events/user-deleted.domain-event.ts`.',
  reads: (path) => isApi(path) && isProduction(path) && KIND.test(path),
  file({ path, source, hit }) {
    const [, kind] = path.match(KIND);
    const classes = source.statements.filter(ts.isClassDeclaration);
    if (classes.length === 0) hit(1, `no class in it, and so none on \`${BASES[kind][0]}\``);
    // One of ours is asked for its own base, where it is declared.
    const ours = [...classes.map(({ name }) => name?.text), ...importedPaths(source).keys()];
    for (const declared of classes) {
      const base = baseOf(declared)?.getText();
      if (!BASES[kind].includes(base) && !ours.includes(base)) {
        const on = base ? `on \`${base}\`` : 'on no base';
        hit(declared.name ?? declared, `a class ${on}, where \`${BASES[kind][0]}\` belongs`);
      }
      if (kind !== 'entity' && kind !== 'value-object') continue;
      for (const field of declared.members.filter(isMadeAnew)) {
        hit(field, `\`${field.name.getText()}\` made anew, after its base has set it`);
      }
    }
  },
};
