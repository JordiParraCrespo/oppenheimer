import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './mapper-decides.mjs';

const at = (text, path = 'apps/api/src/automations/database/automation.mapper.ts') =>
  linesIn(practice, path, text);

test('a missing value becomes null, an empty or another field, and never a state of its own', () => {
  assert.deepEqual(at(`dto.health = health ?? 'none';`), [1]);
  assert.deepEqual(at(`dto.health = health ?? { state: 'never_run' };`), [1]);
  assert.deepEqual(at('dto.health = health ?? NO_HEALTH;'), [1]);
  assert.deepEqual(at('dto.revision = row.revision || 1;'), [1]);
  assert.deepEqual(at(`dto.error = row.error ?? null; dto.name = row.name ?? '';`), []);
  assert.deepEqual(at('dto.total = row.total ?? 0; dto.ids = row.ids ?? [];'), []);
  assert.deepEqual(at('dto.at = row.lastMessageAt ?? row.updatedAt;'), []);
});

test('a policy asked to make up what the read did not give', () => {
  const imported = `import { healthOf } from './domain/run-health.policy';\n`;
  assert.deepEqual(at(`${imported}dto.health = health ?? healthOf(undefined);`), [2]);
  assert.deepEqual(at(`${imported}dto.health = healthOf(row);`), []);
});

test('the same default in a signature, a ternary or an if', () => {
  assert.deepEqual(at('function shape(health: Health = NO_HEALTH) {}'), [1]);
  assert.deepEqual(at(`dto.origin = ORIGINS.includes(row.origin) ? row.origin : 'person';`), [1]);
  assert.deepEqual(at(`dto.health = row.health ? shape(row.health) : { state: 'none' };`), [1]);
  assert.deepEqual(at('if (!health) return NO_HEALTH;\nreturn { state: health.state };'), [1]);
  assert.deepEqual(at('const money = (total: number, places = 2) => total.toFixed(places);'), []);
});

test('a comparison that picks a state, as a ternary or an if', () => {
  assert.deepEqual(at(`dto.state = row.failures > 0 ? 'failing' : 'ok';`), [1]);
  const branches = `if (failures > 0) {
  health.set(id, { state: 'failing', failures });
} else if (row.worked) {
  health.set(id, { state: 'succeeding' });
}`;
  assert.deepEqual(at(branches), [1]);
  assert.deepEqual(at('dto.expired = flag.expiresAt <= today;'), [1]);
  assert.deepEqual(at(`const own = group.offers.length > 0 ? [{ pricing: 'group' }] : [];`), []);
});

test('a state picked from several facts, however the cases are written', () => {
  assert.deepEqual(at(`x = row.running ? 'running' : row.pausedAt ? 'paused' : 'active';`), [1]);
  const returns = `function stateOf(row) {
  if (!row) return null;
  if (row.running) return 'running';
  if (row.pausedAt) return 'paused';
  return 'active';
}`;
  assert.deepEqual(at(returns), [3]);
});

test('one stored value under its public name is a translation', () => {
  assert.deepEqual(at(`dto.scope = row.scope === 'all' ? 'all' : 'selected';`), []);
  assert.deepEqual(at(`dto.state = pull.merged ? 'merged' : pull.state;`), []);
  const kind = `x = plan.kind === 'draft' ? 'draft' : plan.kind === 'new' ? 'send' : 'reply';`;
  assert.deepEqual(at(kind), []);
  assert.deepEqual(at(`if (status === 404) return Errors.NOT_FOUND;\nreturn shape(status);`), []);
});

test('words for a model or a person say none for a missing value', () => {
  assert.deepEqual(at(`parts.push(\`- host: \${project.hostId ?? 'none'}\`);`), []);
  assert.deepEqual(at(`promptText('mail/tools.account', { host: host ?? 'none' });`), []);
  assert.deepEqual(at(`return parts.join(' and ') || 'nothing';`), []);
});

test('a mapper is handed the time and the rows', () => {
  assert.deepEqual(at('shape(row, new Date());\nTime.now();'), [1, 2]);
  assert.deepEqual(at('dto.at = new Date(row.at);'), []);
  for (const taken of ['RunRepositoryPort', 'RunNameResolver', 'ConfigType<typeof appConfig>'])
    assert.deepEqual(at(`class M { constructor(private readonly runs: ${taken}) {} }`), [1], taken);
  assert.deepEqual(at('class M { constructor(private readonly runs: RunMapper) {} }'), []);
  for (const handed of ['RunRepositoryPort', 'Repository<RunOrmEntity>', 'QueryBus'])
    assert.deepEqual(at(`const shape = (row: Row, runs: ${handed}) => runs.nameOf(row);`), [1]);
  assert.deepEqual(at('const row = async () => await load();'), [1]);
  assert.deepEqual(at('const shape = (repository: GithubRepository) => repository.id;'), []);
});

test('the domain and the handlers are not read', () => {
  assert.deepEqual(at(`const a = b ?? 'none';`, 'apps/api/src/users/domain/a.policy.ts'), []);
});
