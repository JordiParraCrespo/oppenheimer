/** The migrations a branch adds, and what each one runs when it is applied. */
import ts from 'typescript';
import { MODULE } from '../../../packages/tsconfig/depcruise/api-modules.cjs';
import { nodesUnder } from './statements.mjs';

const MIGRATION = new RegExp(`^apps/api/src/(${MODULE}/)?database/migrations/[^/]+\\.ts$`);

export const isMigration = (path) => MIGRATION.test(path);

/** The migrations this branch adds. The others are history: written once, never edited. */
export const newMigrations = (tree) =>
  new Set(tree.changed().filter((path) => isMigration(path) && tree.before(path) === null));

/** What the first migration runs, in a file for each module. */
export const isFirstSchema = (path) =>
  /^apps\/api\/src\/database\/migrations\/initial-schema\/[^/]+\.ts$/.test(path);

/** Where a new module's permissions are given to the owner, by adding to them. */
export const isPermissionTable = (table) => /^(role|role_catalog_version)$/.test(table);

const isText = (node) => ts.isStringLiteralLike(node) || ts.isTemplateExpression(node);

/** Whether it is in `down()`, or the `down` of a list of statements: no deploy runs it. */
export const isUndoing = (node) => ts.findAncestor(node, (at) => at.name?.getText() === 'down');

/** The class of a migration. What a reason or a header says stands above it. */
export const classOf = (source) => source.statements.find(ts.isClassDeclaration);

export const statementsOf = (source) =>
  nodesUnder(source, isText).filter((node) => !isUndoing(node));
