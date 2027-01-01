/**
 * `0.1 + 0.2` is not `0.3`: an amount worked out with JavaScript's operators is a cent off
 * sooner or later. Money is told by its name (`spentUsd`, `priceOf`) and by where a value came
 * from in the same file, so a plain name (`left`, `value`) does not hide it.
 */
import ts from 'typescript';
import { isProduction } from '../support/paths.mjs';
import { shortened } from '../support/text.mjs';

const words = (text) => new Set(text.split(' '));

/** These name money anywhere. */
const CURRENCY = words('usd eur gbp cent cents dollar dollars euro euros money price prices');
/** A cost can be in tokens and a budget in milliseconds: money only in a file that names one above. */
const COST = words('cost costs spend spent budget budgets amount amounts fee fees');
const OTHER_UNIT = words(
  'token tokens ms seconds minutes hours days at date chars bytes kb units count percent ratio ' +
    'share weight turns calls steps rows length size width scale digits currency id key label ' +
    'name text title state status model',
);
const EXACT_HELPERS = /^@oppenheimer\/(math|shared\/(decimal|pricing))$/;
/** Asked of the text first, so a file with no money in it is not walked. */
const MAY_NAME_MONEY = /usd|eur|gbp|cent|dollar|price|money|shared\/decimal/i;
/** `formatUsd` answers text and `compareCosts` an order, not an amount. */
const NOT_AN_AMOUNT = /^(format|compare|describe|is|has|can)(?![a-z])/;

const FLOAT_OPERATORS = new Set(['+', '-', '*', '/', '%', '**', '+=', '-=', '*=', '/=', '%=']);
const FLOAT_METHODS = new Set(['toFixed', 'toPrecision']);
const FLOAT_ROUNDING = /^(round|floor|ceil|trunc)$/;
/** `round2`, `roundTo`: the effect of `Math.round` under another name. `roundHalfUp` is exact. */
const OWN_ROUNDING = /^round(?!HalfUp)/;

/** A call that answers the amount, or the amounts, it was given. */
const KEEPS_ARGUMENT = /^(Number|String|parseFloat|sumExact|roundHalfUp|toFixedExact|decimalOf)$/;
const KEEPS_RECEIVER = /^(map|filter|slice|concat|flat|at|sort|toSorted|reduce|toFixed|toString)$/;
/** Which parameter of its callback a list method hands each item to. */
const ITEM_PARAMETER = { map: 0, flatMap: 0, forEach: 0, reduce: 1 };

/** What a figure counts: `monthly budget usd`, and `cost` for `costPerToken`. */
function countedBy(name) {
  const all = name
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z]+/);
  const per = all.indexOf('per');
  return per > 0 ? all.slice(0, per) : all;
}

function namesCurrency(name) {
  const counted = countedBy(name);
  return counted.some((word) => CURRENCY.has(word)) && !OTHER_UNIT.has(counted.at(-1));
}

function namesCost(name) {
  const counted = countedBy(name);
  return counted.some((word) => COST.has(word)) && !counted.some((word) => OTHER_UNIT.has(word));
}

function walk(node, visit) {
  visit(node);
  ts.forEachChild(node, (child) => walk(child, visit));
}

/** The function a node is in, or the file. */
function scopeOf(node) {
  let scope = node.parent;
  while (scope && !ts.isFunctionLike(scope) && !ts.isSourceFile(scope)) scope = scope.parent;
  return scope;
}

/** `left` for `function left() {}` and for `const left = () => {}`. */
const functionName = (fn) => (fn.name ?? fn.parent.name)?.getText() ?? '';

/** `round` for `Math.round(…)`, `costOf` for `costOf(…)`. */
function calledName(call) {
  const callee = call.expression;
  if (ts.isPropertyAccessExpression(callee)) return callee.name.text;
  return ts.isIdentifier(callee) ? callee.text : '';
}

const receiverOf = (call) =>
  ts.isPropertyAccessExpression(call.expression) ? call.expression.expression : null;

const isMath = (call) => receiverOf(call)?.getText() === 'Math';

const isWrapper = (node) =>
  ts.isParenthesizedExpression(node) ||
  ts.isAsExpression(node) ||
  ts.isSatisfiesExpression(node) ||
  ts.isNonNullExpression(node) ||
  ts.isAwaitExpression(node) ||
  ts.isSpreadElement(node);

const isDeclaration = (node) =>
  (ts.isVariableDeclaration(node) || ts.isParameter(node) || ts.isBindingElement(node)) &&
  ts.isIdentifier(node.name);

/** Answers which values of one file are money. */
function moneyIn(source) {
  const declared = new Map();
  const calls = new Map();
  let isAboutMoney = false;
  walk(source, (node) => {
    if (ts.isIdentifier(node)) isAboutMoney ||= namesCurrency(node.text);
    if (ts.isImportDeclaration(node)) {
      isAboutMoney ||= EXACT_HELPERS.test(node.moduleSpecifier.text);
    }
    if (isDeclaration(node)) {
      const names = declared.get(scopeOf(node)) ?? new Map();
      declared.set(scopeOf(node), names.set(node.name.text, node));
    }
    if (ts.isCallExpression(node)) {
      const name = calledName(node);
      calls.set(name, [...(calls.get(name) ?? []), node]);
    }
  });

  const namesMoney = (name) => namesCurrency(name) || (isAboutMoney && namesCost(name));

  function declarationOf(identifier) {
    let scope = scopeOf(identifier);
    while (scope && !declared.get(scope)?.has(identifier.text)) scope = scopeOf(scope);
    return scope && declared.get(scope).get(identifier.text);
  }

  const known = new Map();
  function isDeclaredMoney(declaration) {
    if (!known.has(declaration)) {
      known.set(declaration, false); // `let total = total ?? 0` would ask about itself for ever
      known.set(declaration, comesFromMoney(declaration));
    }
    return known.get(declaration);
  }

  function comesFromMoney(declaration) {
    if (ts.isParameter(declaration)) return isHandedMoney(declaration);
    if (ts.isVariableDeclaration(declaration)) return isSetToMoney(declaration);
    if (ts.isArrayBindingPattern(declaration.parent))
      return isSetToMoney(declaration.parent.parent);
    return namesMoney((declaration.propertyName ?? declaration.name).getText());
  }

  /** `const left = budgetUsd`, `for (const each of costs)`. */
  function isSetToMoney({ initializer, parent }) {
    if (initializer) return isMoney(initializer);
    return ts.isForOfStatement(parent.parent) && isMoney(parent.parent.expression);
  }

  /** `costs.reduce((sum, value) => …)`, or `round2(spentUsd)` where this file declares `round2`. */
  function isHandedMoney(parameter) {
    const fn = parameter.parent;
    const index = fn.parameters.indexOf(parameter);
    if (ts.isCallExpression(fn.parent)) {
      const list = receiverOf(fn.parent);
      return list !== null && ITEM_PARAMETER[calledName(fn.parent)] === index && isMoney(list);
    }
    return (calls.get(functionName(fn)) ?? []).some((call) => {
      const handed = call.arguments[index];
      return handed !== undefined && isMoney(handed);
    });
  }

  function isMoneyBinary({ left, operatorToken, right }) {
    switch (operatorToken.getText()) {
      case '??':
      case '||':
      case '+':
      case '-':
      case '*':
        return isMoney(left) || isMoney(right);
      case '/':
        return isMoney(left) && !isMoney(right); // money over money is a share
      default:
        return false;
    }
  }

  function isMoneyCall(call) {
    const name = calledName(call);
    const receiver = receiverOf(call);
    const [first] = call.arguments;
    if (KEEPS_ARGUMENT.test(name) || isMath(call)) return call.arguments.some(isMoney);
    if (name === 'map' && first && ts.isArrowFunction(first)) return isMoney(first.body);
    if (receiver && KEEPS_RECEIVER.test(name)) return isMoney(receiver);
    return namesMoney(name) && !NOT_AN_AMOUNT.test(name);
  }

  function isMoneyIdentifier(node) {
    if (namesMoney(node.text)) return true;
    const declaration = declarationOf(node);
    return declaration !== undefined && isDeclaredMoney(declaration);
  }

  /** `spend.costUsd`, and `price.input`: a price is several amounts. */
  function isMoneyProperty({ expression: owner, name }) {
    if (namesMoney(name.text)) return true;
    const ownerName = ts.isPropertyAccessExpression(owner) ? owner.name.text : owner.getText();
    return namesCurrency(ownerName) && !OTHER_UNIT.has(countedBy(name.text).at(-1));
  }

  function isMoney(node) {
    if (isWrapper(node) || ts.isElementAccessExpression(node)) return isMoney(node.expression);
    if (ts.isIdentifier(node)) return isMoneyIdentifier(node);
    if (ts.isPropertyAccessExpression(node)) return isMoneyProperty(node);
    if (ts.isPrefixUnaryExpression(node)) return isMoney(node.operand);
    if (ts.isConditionalExpression(node)) return isMoney(node.whenTrue) || isMoney(node.whenFalse);
    if (ts.isArrayLiteralExpression(node)) return node.elements.some(isMoney);
    if (ts.isBinaryExpression(node)) return isMoneyBinary(node);
    return ts.isCallExpression(node) && isMoneyCall(node);
  }

  return isMoney;
}

function isText(node) {
  if (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) return true;
  if (ts.isBinaryExpression(node)) return isText(node.left) || isText(node.right);
  return ts.isCallExpression(node) && NOT_AN_AMOUNT.test(calledName(node));
}

/** `(a, b) => a.price - b.price` reads only the sign, which a float gets right. */
function isInComparator(node) {
  const fn = scopeOf(node);
  if (ts.isSourceFile(fn)) return false;
  if (ts.isCallExpression(fn.parent)) return /^(sort|toSorted)$/.test(calledName(fn.parent));
  return /^(by|compare)[A-Z]/.test(functionName(fn));
}

function isFloatMath(node, isMoney) {
  if (ts.isBinaryExpression(node)) {
    return (
      FLOAT_OPERATORS.has(node.operatorToken.getText()) &&
      (isMoney(node.left) || isMoney(node.right)) &&
      !isText(node) &&
      !isInComparator(node)
    );
  }
  if (!ts.isCallExpression(node)) return false;
  const name = calledName(node);
  const receiver = receiverOf(node);
  if (FLOAT_METHODS.has(name)) return receiver !== null && isMoney(receiver);
  const rounds = isMath(node) ? FLOAT_ROUNDING.test(name) : OWN_ROUNDING.test(name);
  return (rounds || name === 'parseFloat') && node.arguments.some(isMoney);
}

const MAX_QUOTED_CHARS = 60;

export default {
  rule: 'apps/api/CONTRIBUTING.md#10. Time and money',
  fix: 'Use the helpers of `@oppenheimer/shared/decimal`: what is left is `sumExact([budgetUsd, -spentUsd])`, a share is `divideExact(spentUsd, budgetUsd)`, two digits are `toFixedExact(usd, 2)`. Cents are no way round it: `Math.round(1.005 * 100)` is 100.',
  reads: (path) => isProduction(path) && /^(apps|packages)\//.test(path),
  file(file) {
    if (!MAY_NAME_MONEY.test(file.text)) return;
    const isMoney = moneyIn(file.source);
    (function visit(node) {
      if (isFloatMath(node, isMoney)) {
        const quoted = shortened(file.textOf(node), MAX_QUOTED_CHARS);
        file.hit(node, `money worked out as a float: \`${quoted}\``);
        return;
      }
      ts.forEachChild(node, visit);
    })(file.source);
  },
  excusable: true,
};
