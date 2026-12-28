/**
 * An entity's property has the name of its column, and a date has the type that
 * one constant gives: without one TypeORM picks a type with no zone, and a type
 * typed by hand is one more place to get it wrong. TypeORM's soft delete hides a
 * row from the queries that TypeORM writes, and the SQL here still finds it.
 */
import ts from 'typescript';
import { isBackend, isProduction } from './support/paths.mjs';
import { propertyOf } from './support/statements.mjs';

/** `@Column`, `@PrimaryColumn`, `@UpdateDateColumn`. A `@JoinColumn` has to name the one it joins on. */
const DECLARES = /^(?!Join)\w*Column$/;
/** `timestamptz`, `timestamp with time zone`. */
const A_DATE = /^timestamp/i;

/** The type of a column: `@Column('uuid')` or `@Column({ type: 'uuid' })`. */
const typeOf = (argument) =>
  ts.isObjectLiteralExpression(argument) ? propertyOf(argument, 'type')?.initializer : argument;

const isTypedDate = (type) => ts.isStringLiteralLike(type) && A_DATE.test(type.text);

/** Whether the property that a decorator is on holds a date: `Date`, `Date | null`. */
const holdsDate = ({ parent }) => /\bDate\b/.test(parent.type?.getText() ?? '');

const holdsUnion = ({ parent }) => parent.type !== undefined && ts.isUnionTypeNode(parent.type);

export default {
  rule: '.agents/rules/typeorm.md#Points in time are `timestamptz`',
  fix: 'Give a date `type: TIMESTAMP_COLUMN_TYPE`, from `@oppenheimer/backend-ddd`, and the property the name that its column has, with no `name:`. A `deletedAt` is a plain `@Column` like any other date, as in `apps/api/src/automations/database/automation.orm-entity.ts`.',
  reads: (path) => isBackend(path) && isProduction(path),
  on: {
    Decorator(node, { hit }) {
      const { expression: called, arguments: args } = node.expression;
      if (!called || !DECLARES.test(called.getText())) return;
      if (called.getText() === 'DeleteDateColumn') hit(node, 'uses the soft delete of TypeORM');
      const types = args.map(typeOf).filter(Boolean);
      if (types.some(isTypedDate)) hit(node, 'types the type of a date by hand');
      if (types.length === 0 && holdsDate(node)) hit(node, 'gives a date no type');
      else if (types.length === 0 && holdsUnion(node)) hit(node, 'gives a union no type');
      if (args.some((argument) => propertyOf(argument, 'name'))) {
        hit(node, 'gives its column another name than the property has');
      }
    },
  },
};
