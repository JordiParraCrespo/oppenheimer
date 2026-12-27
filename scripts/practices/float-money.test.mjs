import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findHits } from '../check-practices.mjs';
import practice from './float-money.mjs';
import { linesIn, memoryTree } from './support/harness.mjs';

const at = (text, path = 'apps/api/src/projects/domain/project-budget.policy.ts') =>
  linesIn(practice, path, text);

test('an operator, a rounding, toFixed or parseFloat over an amount is a hit', () => {
  assert.deepEqual(at('const left = budgetUsd - spentUsd;'), [1]);
  assert.deepEqual(at('total.costUsd += turn.costUsd;'), [1]);
  assert.deepEqual(at('const spent = Math.floor(turn.costUsd);'), [1]);
  assert.deepEqual(at("const text = project?.monthlyBudgetUsd?.toFixed(2) ?? '';"), [1]);
  assert.deepEqual(at('const usd = parseFloat(row.costUsd);'), [1]);
  assert.deepEqual(at('const usd = tokens.input * price.input;'), [1]);
});

test('cents are no way round it, and one expression is one hit', () => {
  const text = `const CENTS_PER_USD = 100;
const budget = Math.round(budgetUsd * CENTS_PER_USD);
const spent = Math.round(spentUsd * CENTS_PER_USD);
const leftUsd = (budget - spent) / CENTS_PER_USD;
const state = spent * 100 >= budget * NEAR_PERCENT ? 'near' : 'ok';`;
  assert.deepEqual(at(text), [2, 3, 4, 5, 5]);
});

test('a plain name does not hide an amount from the same file', () => {
  assert.deepEqual(at('const limit = project.budgetUsd;\nconst left = limit - used;'), [2]);
  assert.deepEqual(at('const { budgetUsd: limit } = project;\nconst left = limit - used;'), [2]);
  assert.deepEqual(at('const [a, b] = [budgetUsd, spentUsd].map(Number);\nconst c = a - b;'), [2]);
  assert.deepEqual(at('let sum = 0;\nfor (const each of costsUsd) sum += each;'), [2]);
  assert.deepEqual(at('const sum = costsUsd.reduce((all, each) => all + each, 0);'), [1]);
  const helper = `const round2 = (value: number) => Math.round(value * 100) / 100;
dto.spent = round2(spentUsd);`;
  assert.deepEqual(at(helper), [1, 2]);
});

test('the exact helpers, a comparison, an order and a text are not', () => {
  const text = `import { roundHalfUp, sumExact } from '@oppenheimer/shared/decimal';
const spentUsd = roundHalfUp(Number(row.cost), 2);
const leftUsd = sumExact([budgetUsd, -spentUsd]);
const isOver = spentUsd > budgetUsd || Math.abs(leftUsd) === 0;
const cheapest = offers.sort((a, b) => a.price - b.price);
const byCost = (a: Row, b: Row) => a.costUsd - b.costUsd;
const label = '$' + spentUsd;
const usedPercent = Math.round(divideExact(spentUsd, budgetUsd) * 100);`;
  assert.deepEqual(at(text), []);
});

test('a cost in tokens, a budget of time and an unpriced count are not money', () => {
  assert.deepEqual(at('const block = costs[end] + costs[end - 1];'), []);
  assert.deepEqual(at('const wait = budgetMs - spentMs; const usd = priceOf(model);'), []);
  assert.deepEqual(at('row.costUsd = null; row.unpricedTokens += tokensSpent;'), []);
});

test('a weight or the width of a bar can say why it is a float', () => {
  const text = `// allow(float-money): the width of a bar in pixels, never read as an amount
const width = (spentUsd / budgetUsd) * BAR_WIDTH_PX;`;
  const named = { ...practice, id: 'float-money' };
  assert.deepEqual(linesIn(named, 'apps/web/src/features/projects/lib/bar.ts', text), []);
});

test('a sum over several lines is quoted on one, and a long one is cut', () => {
  const saysOf = (sum) => {
    const path = 'apps/api/src/projects/domain/project-budget.policy.ts';
    return findHits([practice], memoryTree({ [path]: `const leftUsd = ${sum};` }))[0].what;
  };
  const says = (sum) => `money worked out as a float: \`${sum}\``;
  assert.equal(saysOf('budgetUsd -\n  spentUsd'), says('budgetUsd - spentUsd'));
  const long = `budgetUsd - ${'spent.'.repeat(12)}usd`;
  assert.equal(saysOf(long), says(`${long.slice(0, 60)}…`));
});
