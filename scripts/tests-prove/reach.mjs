import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { git } from '../../.agents/hooks/branch.mjs';
import { dependantsOf, packageOf, sourceBehind, specifiersIn } from './workspace.mjs';

/**
 * Which specs could run a changed line, read from the sources alone. A spec has
 * to import the declaration, however far away, and a chain of callers has to
 * lead from it to the line. Both follow names, not files: a package's `index.ts`
 * re-exports everything, and a container builds every class, so by file alone a
 * change to one schema or one method would reach nearly every spec there is.
 */

const SPEC = /\.(spec|test)\.tsx?$/;
const TYPE_ONLY = /\b(import|export)\s+type\b[^;'"]*from\s*['"][^'"]+['"]/g;
const NAME = /[A-Za-z_$][\w$]*/g;

export function readImports(workspace) {
  const { root } = workspace;
  const listed = ['ls-files', '-z', '--cached', '--others', '--exclude-standard'];
  const files = git(root, ...listed, '--', 'apps/*.ts*', 'packages/*.ts*')
    .split('\0')
    .filter((path) => /\.tsx?$/.test(path) && !path.endsWith('.d.ts'));
  const importers = new Map();
  const texts = new Map();
  for (const path of files) {
    const file = join(root, path);
    const text = readText(file);
    if (text === undefined) continue;
    texts.set(file, text);
    for (const specifier of specifiersIn(text.replace(TYPE_ONLY, ''))) {
      const target = sourceBehind(workspace, specifier, file);
      if (!target) continue;
      if (!importers.has(target)) importers.set(target, new Set());
      importers.get(target).add(file);
    }
  }
  return { workspace, importers, texts, units: new Map(), words: new Map(), mentioning: new Map() };
}

function readText(file) {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return undefined; // Deleted on the branch and still listed by git.
  }
}

/** As few as these are run even when nothing in them seems to call the line. */
const FEW_SPECS = 6;

/**
 * The specs that could run one of `lines` of `file`, the fewest steps away first;
 * `stopAt` is not looked beyond.
 */
export function specsReaching(imports, file, lines, stopAt) {
  const importing = follow(imports, file, lines, { stopAt, byMember: false });
  if (importing.size <= FEW_SPECS) return [...importing];
  const calling = follow(imports, file, lines, { stopAt, byMember: true }) ?? importing;
  return [...calling].filter((spec) => importing.has(spec));
}

/** The specs below `dir` that import `target` themselves. */
export const specsImporting = (imports, target, dir) =>
  [...(imports.importers.get(target) ?? [])].filter(
    (path) => SPEC.test(path) && path.startsWith(`${dir}/`),
  );

/** Past these the callers are everywhere, and following them says nothing. */
const MOST_STEPS = 400;
const MOST_FILES_WITH_A_NAME = 120;

/**
 * Walks from the declarations on `lines` to what uses them, as far as the specs.
 * With `byMember` a method is followed by its own name, wherever it is mentioned,
 * and the answer is undefined when that leads everywhere; without it, a method is
 * its class.
 */
function follow(imports, file, lines, { stopAt, byMember }) {
  const unitsIn = (path) => unitsOf(imports, path, byMember);
  const specs = new Set();
  const seen = new Set();
  const queue = unitsIn(file)
    .filter(({ from, to }) => [...lines].some((line) => line >= from && line <= to))
    .flatMap((unit) => stepsFrom(file, unit));
  for (const step of queue) {
    const key = `${step.file}\0${step.name}\0${step.isMember}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (byMember && seen.size > MOST_STEPS) return undefined;
    const users = step.isMember
      ? filesMentioning(imports, step.name, file)
      : [step.file, ...(imports.importers.get(step.file) ?? [])];
    if (step.isMember && users.length > MOST_FILES_WITH_A_NAME) return undefined;
    for (const user of users) {
      if (stopAt?.test(user)) continue;
      if (SPEC.test(user)) {
        if (step.name === WHOLE_FILE || wordsOf(imports, user).has(step.name)) specs.add(user);
        continue;
      }
      for (const unit of unitsIn(user)) {
        if (unit.isStarExport && user !== step.file) queue.push({ ...step, file: user });
        else if (step.name === WHOLE_FILE ? user !== step.file : unit.mentions.has(step.name)) {
          queue.push(...stepsFrom(user, unit));
        }
      }
    }
  }
  return specs;
}

/** Stands for a file as a whole: what runs on import and declares nothing. */
const WHOLE_FILE = '*';

const stepsFrom = (file, { declares, isMember }) =>
  declares.map((name) => ({ file, name, isMember: isMember ?? false }));

/** Files of the packages that can see `file` and hold the word `name`. */
function filesMentioning(imports, name, file) {
  const owner = packageOf(imports.workspace, file);
  const key = `${owner.dir}\0${name}`;
  if (!imports.mentioning.has(key)) {
    const dirs = [owner, ...dependantsOf(imports.workspace, owner)].map(({ dir }) => `${dir}/`);
    const holding = [...imports.texts].filter(
      ([path, text]) =>
        text.includes(name) &&
        dirs.some((dir) => path.startsWith(dir)) &&
        wordsOf(imports, path).has(name),
    );
    imports.mentioning.set(
      key,
      holding.map(([path]) => path),
    );
  }
  return imports.mentioning.get(key);
}

function wordsOf({ words, texts }, file) {
  if (!words.has(file)) words.set(file, new Set(texts.get(file)?.match(NAME) ?? []));
  return words.get(file);
}

/** Methods a framework calls: whoever holds the class is their caller. */
const CALLED_BY_A_FRAMEWORK =
  /^(execute|handle|process|transform|canActivate|intercept|catch|use|toString|toJSON|(on|before)[A-Z]\w*)$/;

/**
 * The top-level declarations of a file, as `{ from, to, declares, mentions }`.
 * With `byMember` a class is split into its members.
 */
function unitsOf(imports, file, byMember) {
  const key = `${file}\0${byMember}`;
  if (!imports.units.has(key)) {
    const text = imports.texts.get(file) ?? '';
    imports.units.set(key, readUnits(file, text, byMember));
  }
  return imports.units.get(key);
}

function readUnits(file, text, byMember) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.ESNext, false);
  const lineOf = (position) => source.getLineAndCharacterOfPosition(position).line + 1;
  const unit = (node, declares, more) => ({
    from: lineOf(node.getStart(source)),
    to: lineOf(node.end),
    declares,
    mentions: new Set(text.slice(node.pos, node.end).match(NAME)),
    ...more,
  });
  return source.statements.flatMap((statement) => {
    if (ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) return [];
    if (ts.isImportDeclaration(statement)) return renamed(statement.importClause?.namedBindings);
    if (ts.isExportDeclaration(statement)) {
      if (!statement.exportClause) return [unit(statement, [], { isStarExport: true })];
      return (statement.exportClause.elements ?? []).map((element) =>
        unit(element, [element.name.text]),
      );
    }
    if (byMember && ts.isClassDeclaration(statement)) return membersOf(statement);
    return [unit(statement, declaredBy(statement))];
  });

  /** `import { a as b }`: whoever mentions `b` here means `a`. */
  function renamed(bindings) {
    const elements = bindings?.elements ?? [];
    return elements
      .filter(({ propertyName }) => propertyName)
      .map((element) => unit(element, [element.name.text]));
  }

  function membersOf(owner) {
    const whole = owner.name ? [owner.name.text] : [WHOLE_FILE];
    return owner.members.map((member) => {
      const isMember = isCalledByName(member);
      return unit(member, isMember ? [member.name.text] : whole, { isMember });
    });
  }
}

const isCalledByName = (member) =>
  ts.isMethodDeclaration(member) &&
  ts.isIdentifier(member.name) &&
  !ts.getDecorators(member)?.length &&
  !CALLED_BY_A_FRAMEWORK.test(member.name.text);

function declaredBy(statement) {
  if (ts.isVariableStatement(statement)) {
    return statement.declarationList.declarations.flatMap(({ name }) => boundNames(name));
  }
  if (statement.name && ts.isIdentifier(statement.name)) return [statement.name.text];
  return ts.isModuleDeclaration(statement) ? [] : [WHOLE_FILE];
}

const boundNames = (name) =>
  ts.isIdentifier(name)
    ? [name.text]
    : name.elements.flatMap((element) => (element.name ? boundNames(element.name) : []));
