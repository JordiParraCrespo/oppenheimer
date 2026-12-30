import ts from 'typescript';
import { isAssignment, operatorOf } from '../../practices/support/comparisons.mjs';
import { shortened } from '../../practices/support/text.mjs';
import { sqlBreaks } from './sql-breaks.mjs';
import {
  isCreated,
  isFunction,
  isLogical,
  isNullish,
  isSchema,
  isSchemaCheck,
  isTest,
  leavesEarly,
  runsAtLoad,
  stepOf,
  unwrapped,
} from './syntax.mjs';

/**
 * The small ways to make a changed line wrong. Each one is a mistake a person
 * makes and the compiler or a reader can miss: a rule left out, a limit dropped,
 * a field not passed on. Logs, metrics, decorators, types and imports are left
 * alone, and so is what runs once at module load, other than a schema's checks.
 *
 * A break is `{ line, kind, what, start, end, with, probe }`: the text from
 * `start` to `end` becomes `with`, `what` says so to a person, and `probe` is
 * where `probes.mjs` records that a spec ran it. A `field` left out of an object
 * of several lines has that object as its `owner`.
 */

/** The most telling first. A run tries as many as `--max` says. */
const RANK = [
  'zone',
  'operand',
  'guard',
  'sql',
  'schema',
  'boundary',
  'filter',
  'condition',
  'query',
  'property',
  'statement',
  'argument',
  'always default',
  'default',
  'result',
];
/** From the third of its line on, a break waits until every other one had its turn. */
const FIRST_OF_A_LINE = 2;

export const rankOf = ({ kind }) => RANK.indexOf(kind);

const EQUALITY = [
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.InstanceOfKeyword,
  ts.SyntaxKind.InKeyword,
];
const NEXT_BOUNDARY = { '>': '>=', '>=': '>', '<': '<=', '<=': '<' };
const LIST_STEPS = new Set(['filter', 'slice', 'sort', 'toSorted', 'reverse', 'toReversed']);
const QUERY_STEPS = new Set(['where', 'andWhere', 'orWhere', 'having', 'andHaving']);
const TIME_ZONE = /^(timeZone|timezone|zone|tz)$/;
/** By what it is called on: a list that is called `log` is no logger. */
const TELLS_NOBODY = /(^|\.)\s*(logger|console|metrics?)\s*[?!]?\.\s*\w+$/;

/** What a report quotes of a break, in characters. */
const LONGEST_QUOTE = 60;

export function breaksOf(path, text, lines) {
  const kind = path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.ESNext, true, kind);
  const found = [];
  const blocks = [];
  const lineOf = (position) => source.getLineAndCharacterOfPosition(position).line + 1;
  const textOf = (node) => node.getText(source);
  const short = (node) => shortened(typeof node === 'string' ? node : textOf(node), LONGEST_QUOTE);

  /** Replaces `start..end`, at the line of `at`, and probes `probed` as `how`. */
  const add = (kind, what, [start, end], replacement, at, probed, how = 'expression') => {
    const line = lineOf(at);
    if (!lines.has(line)) return undefined;
    const added = {
      line,
      kind,
      what,
      start,
      end,
      with: replacement,
      declaration: declarationOf(probed),
      probe: { how, start: probed.getStart(source), end: probed.getEnd() },
    };
    found.push(added);
    return added;
  };
  const force = (kind, node, value, what) =>
    add(kind, what, [node.getStart(source), node.getEnd()], value, node.getStart(source), node);
  const cutStep = (kind, call, how) => {
    const { expression, name } = call.expression;
    const cut = [expression.getEnd(), call.getEnd()];
    const what = `dropped \`.${name.text}(${short(call.arguments.map(textOf).join(', '))})\``;
    add(kind, what, cut, '', name.getStart(source), how === 'schema' ? call : chainTop(call), how);
  };

  const collect = {
    [ts.SyntaxKind.IfStatement](node) {
      const test = node.expression;
      if (isLogical(unwrapped(test))) return;
      if (leavesEarly(node.thenStatement) && !node.elseStatement) {
        force('guard', test, 'false', `\`if (${short(test)})\` never holds`);
        return;
      }
      force('condition', test, 'false', `\`${short(test)}\` never holds`);
      force('condition', test, 'true', `\`${short(test)}\` always holds`);
    },
    [ts.SyntaxKind.ConditionalExpression](node) {
      const test = node.condition;
      if (isLogical(unwrapped(test))) return;
      force('condition', test, 'false', `\`${short(test)}\` never holds`);
      force('condition', test, 'true', `\`${short(test)}\` always holds`);
    },
    [ts.SyntaxKind.BinaryExpression](node) {
      const operator = operatorOf(node);
      if (isLogical(node)) dropOperands(node);
      else if (operator === ts.SyntaxKind.QuestionQuestionToken) breakDefault(node);
      else if (NEXT_BOUNDARY[node.operatorToken.getText(source)]) moveBoundary(node);
      else if (EQUALITY.includes(operator)) forceValue(node);
    },
    [ts.SyntaxKind.PrefixUnaryExpression](node) {
      if (node.operator === ts.SyntaxKind.ExclamationToken) forceValue(node);
    },
    [ts.SyntaxKind.ObjectLiteralExpression](node) {
      for (const property of node.properties) dropProperty(property);
    },
    [ts.SyntaxKind.CallExpression](node) {
      const step = stepOf(node);
      if (isSchemaCheck(node)) cutStep('schema', node, 'schema');
      else if (LIST_STEPS.has(step)) cutStep('filter', node, 'expression');
      else if (QUERY_STEPS.has(step)) cutStep('query', node, 'expression');
      else loseArgument(node);
    },
    [ts.SyntaxKind.NewExpression]: loseArgument,
    [ts.SyntaxKind.PropertyAccessExpression]: loseZone,
    [ts.SyntaxKind.Identifier]: loseZone,
    [ts.SyntaxKind.ExpressionStatement](node) {
      const doing = unwrapped(node.expression);
      const acts =
        ts.isCallExpression(doing) ||
        ts.isDeleteExpression(doing) ||
        ts.isPostfixUnaryExpression(doing) ||
        isAssignment(doing);
      if (!acts || textOf(doing).startsWith('super(')) return;
      const range = [node.getStart(source), node.getEnd()];
      add('statement', `removed \`${short(node)}\``, range, ';', range[0], node, 'statement');
    },
    [ts.SyntaxKind.ReturnStatement](node) {
      if (!node.expression || isNullish(node.expression)) return;
      const range = [node.expression.getStart(source), node.expression.getEnd()];
      const at = node.getStart(source);
      const lost = add('result', 'returned nothing', range, 'undefined', at, node.expression);
      if (lost && lineOf(range[0]) !== lineOf(range[1])) lost.owner = range[0];
    },
  };

  /** A chain of one operator loses one operand at a time. */
  function dropOperands(node) {
    const { left, right } = node;
    const dropped = [[right, left, [left.getEnd(), right.getEnd()]]];
    const isInner = operatorOf(unwrapped(left)) === operatorOf(node);
    if (!isInner) dropped.push([left, right, [left.getStart(source), right.getStart(source)]]);
    for (const [operand, other, range] of dropped) {
      if (!narrows(operand, other)) {
        const what = `dropped \`${short(operand)}\` from the condition`;
        add('operand', what, range, '', operand.getStart(source), node);
      }
    }
  }

  /** `x !== null && x.y`: without the first half the type checker refuses the second. */
  function narrows(operand, other) {
    const checked = textOf(operand)
      .replace(/^!+/, '')
      .replace(/\s*(===|!==|==|!=)\s*(null|undefined|'\w+')$/, '')
      .replace(/^typeof /, '');
    if (!/^[\w$.?]+$/.test(checked)) return false;
    const mention = new RegExp(`(^|[^\\w$.])${checked.replace(/[.?$]/g, '\\$&')}\\b`);
    return mention.test(textOf(other));
  }

  function breakDefault(node) {
    const { left, right } = node;
    const value = [left.getStart(source), right.getStart(source)];
    const what = `always \`${short(right)}\`, never \`${short(left)}\``;
    add('always default', what, value, '', left.getStart(source), node);
    if (isNullish(right)) return;
    const fallback = [left.getEnd(), right.getEnd()];
    add('default', `without \`?? ${short(right)}\``, fallback, '', right.getStart(source), node);
  }

  function moveBoundary(node) {
    const { operatorToken } = node;
    const was = operatorToken.getText(source);
    const range = [operatorToken.getStart(source), operatorToken.getEnd()];
    const becomes = NEXT_BOUNDARY[was];
    add('boundary', `\`${was}\` became \`${becomes}\``, range, becomes, range[0], node);
  }

  /** A comparison that is a value (returned, passed on), not the test of a branch. */
  function forceValue(node) {
    if (isTest(node)) return;
    const isPredicate = ts.isArrowFunction(node.parent) && stepOf(node.parent.parent) === 'filter';
    force('condition', node, 'false', `\`${short(node)}\` is always false`);
    if (!isPredicate) force('condition', node, 'true', `\`${short(node)}\` is always true`);
  }

  function dropProperty(property) {
    if (ts.isMethodDeclaration(property) || ts.isAccessor(property)) return;
    const start = property.getStart(source);
    const comma = /^\s*,/.exec(text.slice(property.getEnd()))?.[0].length ?? 0;
    const range = [start, property.getEnd() + comma];
    const name = property.name ? textOf(property.name) : textOf(property);
    const what = `dropped \`${short(name)}\``;
    const value = property.initializer ?? property.expression ?? property.name;
    if (runsAtLoad(property)) {
      const isField =
        property.initializer && isSchema(value) && stepOf(property.parent.parent) === 'object';
      if (isField) drop('schema');
      return;
    }
    if (property.initializer && operatorOf(value) === ts.SyntaxKind.QuestionQuestionToken) return;
    if (isNullish(value) && isCreated(property.parent)) return;
    drop(ts.isShorthandPropertyAssignment(property) ? 'shorthand' : 'expression');

    function drop(how) {
      const dropped = add('property', what, range, '', start, value, how);
      if (!dropped) return;
      dropped.field = name;
      const [from, to] = [property.parent.getStart(source), property.parent.getEnd()];
      if (lineOf(from) !== lineOf(to)) dropped.owner = from;
    }
  }

  /** A day cut in the wrong zone is right for most of the day, so a spec has to try the edge. */
  function loseZone(node) {
    const name = ts.isPropertyAccessExpression(node) ? node.name.text : node.text;
    const { parent } = node;
    const isPassedOn =
      (ts.isCallExpression(parent) && parent.arguments.includes(node)) ||
      ts.isArrayLiteralExpression(parent) ||
      (ts.isPropertyAssignment(parent) && parent.initializer === node);
    if (!TIME_ZONE.test(name) || !isPassedOn) return;
    force('zone', node, "'UTC'", `in UTC, not in \`${short(node)}\``);
  }

  /** An optional argument a caller forgets still compiles. */
  function loseArgument(node) {
    const last = node.arguments?.at(-1);
    if (!last || node.arguments.length < 2 || runsAtLoad(node)) return;
    const isValue =
      ts.isIdentifier(last) || ts.isPropertyAccessExpression(last) || ts.isCallExpression(last);
    if (!isValue || isNullish(last) || /^(Math|Object|Array)\./.test(textOf(node.expression)))
      return;
    const range = [last.getStart(source), last.getEnd()];
    const what = `\`${short(last)}\` not passed to \`${short(node.expression)}\``;
    add('argument', what, range, 'undefined', range[0], last);
  }

  function chainTop(node) {
    let top = node;
    while (
      (ts.isPropertyAccessExpression(top.parent) || ts.isCallExpression(top.parent)) &&
      top.parent.expression === top
    ) {
      top = top.parent;
    }
    return top;
  }

  /** Whether all a statement does is log or count, so that nothing could notice. */
  function onlyTells(statement) {
    if (ts.isBlock(statement)) return statement.statements.every(onlyTells);
    return ts.isExpressionStatement(statement) && isLeftAlone(unwrapped(statement.expression));
  }

  function isLeftAlone(node) {
    if (ts.isDecorator(node) || ts.isTypeNode(node)) return true;
    if (ts.isIfStatement(node)) return onlyTells(node.thenStatement) && !node.elseStatement;
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return true;
    if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) return true;
    if (ts.isJsxAttribute(node)) return /^(className|style)$/.test(textOf(node.name));
    if (ts.isCallExpression(node)) {
      const callee = textOf(node.expression);
      return TELLS_NOBODY.test(callee) || /^(cn|cva)$/.test(callee);
    }
    return ts.isObjectLiteralExpression(node) && isAssigned(node);
  }

  const isAssigned = (node) =>
    operatorOf(node.parent) === ts.SyntaxKind.EqualsToken && node.parent.left === node;

  /** A function's body or a branch of it, so that one no spec enters is said once. */
  function noteBlock(node) {
    const isArrowBody = node.parent && ts.isArrowFunction(node.parent) && node.parent.body === node;
    const isBlock = ts.isBlock(node);
    if (!isBlock && !isArrowBody) return;
    if (ts.isConstructorDeclaration(node.parent) || runsAtLoad(node)) return;
    const [start, end] = [node.getStart(source), node.getEnd()];
    const [from, to] = [lineOf(start), lineOf(end)];
    const changed = [...lines].filter((line) => line >= from && line <= to);
    if (changed.length === 0) return;
    const probe = isBlock
      ? { how: 'block', start: start + 1, end: end - 1 }
      : { how: 'expression', start, end };
    const isBody = isFunction(node.parent);
    const line = Math.min(...changed);
    const declaration = declarationOf(node);
    blocks.push({ line, start, end, name: nameOf(node), isBody, declaration, probe });
  }

  /** The top-level declaration a node is part of, as an import would name it. */
  function declarationOf(node) {
    let up = node;
    while (!ts.isSourceFile(up.parent)) up = up.parent;
    return textOf(up.name ?? up.declarationList?.declarations[0].name ?? up).split('\n')[0];
  }

  /** What a person calls a block: its function, or the one it is a callback or a branch of. */
  function nameOf(node) {
    let isOwn = true;
    for (let up = node.parent; up; up = up.parent) {
      if (!isFunction(up)) continue;
      const named = up.name ?? (ts.isVariableDeclaration(up.parent) ? up.parent.name : undefined);
      if (named) return isOwn ? textOf(named) : `a callback in ${textOf(named)}`;
      isOwn = false;
    }
    return 'a callback';
  }

  function visit(node) {
    if (isLeftAlone(node)) return;
    if (ts.isExpressionStatement(node) && isLeftAlone(unwrapped(node.expression))) return;
    noteBlock(node);
    const isStaticValue =
      runsAtLoad(node) && !ts.isObjectLiteralExpression(node) && !isSchemaCheck(node);
    if (!isStaticValue) collect[node.kind]?.(node);
    if (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) {
      const inside = node.getStart(source) + 1;
      for (const sql of sqlBreaks(text.slice(inside, node.getEnd() - 1))) {
        const at = inside + sql.start;
        add('sql', sql.what, [at, inside + sql.end], sql.with, at, node);
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(source);
  return { breaks: inOrder(found.filter((candidate) => stillParses(candidate))), blocks };

  function stillParses(candidate) {
    const broken = applyBreak(text, candidate);
    return (
      ts.createSourceFile(path, broken, ts.ScriptTarget.ESNext, false, kind).parseDiagnostics
        .length === 0
    );
  }
}

/** Those of each line, the most telling first. What is returned counts only where a line has no other. */
function inOrder(breaks) {
  const byLine = Map.groupBy(breaks, ({ line }) => line);
  return [...byLine.values()].flatMap((candidates) => {
    const telling = candidates.filter(({ kind }) => kind !== 'result');
    const pool = telling.length > 0 ? telling : candidates;
    return pool
      .sort((a, b) => rankOf(a) - rankOf(b))
      .map((broken, index) => ({ ...broken, isSpare: index >= FIRST_OF_A_LINE }));
  });
}

export const applyBreak = (text, { start, end, with: replacement }) =>
  text.slice(0, start) + replacement + text.slice(end);
