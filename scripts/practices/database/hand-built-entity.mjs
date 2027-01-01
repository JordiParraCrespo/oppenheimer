/**
 * An entity is made in two ways. Its mapper makes it again from a stored row, and
 * a static method of its own makes a new one, checks the rules that a new one has
 * and raises its event. Put together by hand anywhere else, it has neither: the
 * write passes, and whoever listens for the new one never hears of it.
 */
import ts from 'typescript';
import { isApi, isProduction } from '../support/paths.mjs';
import { propertyOf } from '../support/statements.mjs';

/** An entity of the domain. The one TypeORM stores ends in `OrmEntity`. */
const ENTITY = /^(?!\w*OrmEntity$)[A-Z]\w*Entity$/;

/** The policies and factories beside the entity, and the mapper. */
const MAY_BUILD = /\/domain\/|\.mapper\.ts$/;

/** `{ id, props: { … } }`, everything a stored entity holds. A method for a new one takes less, by name. */
const isWhole = (given) => propertyOf(given, 'props') !== undefined;

/** Whether a file declares the class itself, whose static methods are the ones that make it. */
const declares = ({ source }, entity) =>
  source.statements.some(({ name }) => name?.text === entity);

const isMadeByHand = (file, name) => ENTITY.test(name) && !declares(file, name);

export default {
  rule: 'apps/api/AGENTS.md#Mappers own all data-shape transformations',
  fix: 'Read a stored one through its mapper’s `toDomain`. Make a new one with a static method of the entity that is named for it, checks its rules and raises its event, as `ProjectEntity.createNew` in `apps/api/src/projects/domain/project.entity.ts` does.',
  reads: (path) => isApi(path) && isProduction(path) && !MAY_BUILD.test(path),
  on: {
    NewExpression({ expression }, file) {
      const name = file.textOf(expression);
      if (isMadeByHand(file, name)) file.hit(expression, `\`new ${name}\` outside the domain`);
    },
    CallExpression({ expression, arguments: given }, file) {
      if (!ts.isPropertyAccessExpression(expression) || !given.some(isWhole)) return;
      const name = file.textOf(expression.expression);
      if (isMadeByHand(file, name)) {
        file.hit(expression, `the \`props\` of \`${name}\` written out here`);
      }
    },
  },
};
