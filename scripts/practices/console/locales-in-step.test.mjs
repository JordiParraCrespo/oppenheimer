import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitsIn } from '../support/harness.mjs';
import practice from './locales-in-step.mjs';

/** The hits when each language has these messages; the first is on line 2. */
const hits = (en, es) =>
  hitsIn(practice, {
    'packages/translations/namespaces.json': '["tasks", "nav"]',
    'packages/translations/en/tasks.json': JSON.stringify(en, null, 2),
    ...(es && { 'packages/translations/es/tasks.json': JSON.stringify(es, null, 2) }),
    'packages/translations/es/nav.json': '{}',
  }).map((hit) => hit.replace('packages/translations/', ''));

test('a message that one language lacks is a hit where it stands', () => {
  const en = { title: 'Tasks', board: { empty: 'No tasks yet' } };
  assert.deepEqual(hits(en, { title: 'Tareas' }), ['en/tasks.json:4']);
  assert.deepEqual(hits({ title: 'Tasks' }, { title: 'Tareas', add: 'Añadir' }), [
    'es/tasks.json:3',
  ]);
  assert.deepEqual(hits({ title: 'Tasks' }), ['en/tasks.json:2']);
});

test('a parameter or a tag that one language leaves out is a hit', () => {
  const left = { left: '{{done}} of {{total}} done' };
  assert.deepEqual(hits(left, { left: '{{done}} hechas' }), ['en/tasks.json:2']);
  assert.deepEqual(hits(left, { left: 'Hechas {{ done }} de {{total, number}}' }), []);
  const link = { link: 'Open <a>the board</a>' };
  assert.deepEqual(hits(link, { link: 'Abre el tablero' }), ['en/tasks.json:2']);
});

test('the plural forms of a message differ by language, and are read as one', () => {
  const en = { count_one: 'One task', count_other: '{{count}} tasks' };
  const es = { count_one: 'Una tarea', count_many: '{{count}} de tareas', count_other: 'Varias' };
  assert.deepEqual(hits(en, es), []);
});

test('a file that is no namespace is in one language on purpose, as the landing page’s is', () => {
  const found = hitsIn(practice, {
    'packages/translations/namespaces.json': '["nav"]',
    'packages/translations/en/landing.json': '{ "title": "Run agents on your own machines" }',
    'packages/translations/en/nav.json': '{ "home": "Home" }',
    'packages/translations/es/nav.json': '{}',
  });
  assert.deepEqual(found, ['packages/translations/en/nav.json:1']);
});
