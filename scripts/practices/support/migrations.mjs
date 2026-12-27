/** The migrations a branch adds, and what each one runs when it is applied. */
import ts from 'typescript';
import { nodesUnder } from './statements.mjs';

const MIGRATION = /^apps\/api\/src\/([\w-]+\/)?database\/migrations\/[^/]+\.ts$/;

export const isMigration = (path) => MIGRATION.test(path);

/** The migrations this branch adds. The others are history: written once, never edited. */
export const newMigrations = (tree) =>
  new Set(tree.changed().filter((path) => isMigration(path) && tree.before(path) === null));

/** Where a new module's permissions are given to the owner, by adding to them. */
export const isPermissionTable = (table) => /^(role|role_catalog_version)$/.test(table);

const isText = (node) => ts.isStringLiteralLike(node) || ts.isTemplateExpression(node);

/** Whether a text is in `down()`, or the `down` of a list of statements: no deploy runs it. */
const isUndoing = (node) => ts.findAncestor(node, (at) => at.name?.getText() === 'down');

export const statementsOf = (source) =>
  nodesUnder(source, isText).filter((node) => !isUndoing(node));
