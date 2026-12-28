import assert from 'node:assert/strict';
import test from 'node:test';
import practice from './count-then-insert.mjs';
import { hitsIn } from './support/harness.mjs';

const POLICIES = {
  'apps/api/src/notes/domain/notes.policy.ts': `
    export function hasRoom(held: number): boolean {
      return held < NOTES_MAX;
    }
    export const isFull = (held: number) => held === NOTES_MAX;
    export const refusalOf = (held: number, adding: number) =>
      held + adding > NOTES_MAX ? { kind: 'limit' } : null;`,
};
const HANDLER = 'apps/api/src/notes/commands/add-note/add-note.command-handler.ts';

/** The lines hit in a command handler with these statements, the first of them on line 1. */
const linesOf = (statements, path = HANDLER) => {
  const text = `class AddNote { async execute(scope, note, limits) { ${statements.join('\n')} } }`;
  return hitsIn(practice, { ...POLICIES, [path]: text }).map((hit) => Number(hit.split(':')[1]));
};

test('rows counted and refused at the cap, then one more written', () => {
  const byCount = [
    'if ((await this.notes.countOwn(scope)) >= NOTES_MAX) throw new NotesFullError();',
    'await this.notes.insert(note);',
  ];
  const byLength = [
    'const held = await this.notes.findAllOwn(scope);',
    'if (held.length + 1 > limits.maxNotes) {',
    '  throw new NotesFullError();',
    '}',
    'await this.notes.save(note);',
  ];
  assert.deepEqual(linesOf(byCount), [1]);
  assert.deepEqual(linesOf(byLength), [2]);
  const page = 'await this.notes.findPage(scope, { page: 1, limit: 1 });';
  for (const byTotal of [
    [`const held = ${page}`, 'if (held.total >= NOTES_MAX) throw new NotesFullError();'],
    [`const { total } = ${page}`, 'if (total >= NOTES_MAX) throw new NotesFullError();'],
    [`const { total: held } = ${page}`, 'if (!hasRoom(held)) throw new NotesFullError();'],
    [`const held = ${page}`, 'if (held.count >= NOTES_MAX) throw new NotesFullError();'],
    [`const { count: held } = ${page}`, 'if (held >= NOTES_MAX) throw new NotesFullError();'],
    [`const { length: held } = ${page}`, 'if (held >= NOTES_MAX) throw new NotesFullError();'],
    [`const held = ${page}`, 'if (held.length === NOTES_MAX) throw new NotesFullError();'],
  ]) {
    assert.deepEqual(linesOf([...byTotal, 'await this.notes.insert(note);']), [2], byTotal[0]);
  }
});

test('a policy asked with the count leaves the same race, and is one hit however often its answer is read', () => {
  const byName = [
    'const held = await this.notes.findAllOwn(scope);',
    'if (!hasRoom(held.length)) throw new NotesFullError();',
    'await this.notes.insert(note);',
  ];
  const bySameness = byName.map((line) => line.replace('!hasRoom', 'isFull'));
  const byAnswer = [
    'const held = await this.notes.countOwn(scope);',
    'const refusal = refusalOf(held, 1);',
    `if (refusal?.kind === 'limit') throw new NotesFullError();`,
    'if (refusal) throw new NotesRefusedError();',
    'await this.notes.insert(note);',
  ];
  const capHandedIn = [
    'const sent = await this.sends.countSince(scope, dayAgo);',
    'const refusal = sendRefusal(sent, SENDS_PER_DAY);',
    'if (refusal) throw new SendLimitError();',
    'await this.sends.record(note);',
  ];
  assert.deepEqual(linesOf(byName), [2]);
  assert.deepEqual(linesOf(bySameness), [2]);
  assert.deepEqual(linesOf(byAnswer), [2]);
  assert.deepEqual(linesOf(capHandedIn), [2]);
});

test('a write that is handed the cap counts for itself, so an early answer may stay', () => {
  const early = 'if ((await this.notes.countOwn(scope)) >= NOTES_MAX) throw new NotesFullError();';
  const write = `if ((await this.notes.insert(note, NOTES_MAX)) === 'full') throw new NotesFullError();`;
  assert.deepEqual(linesOf([write]), []);
  assert.deepEqual(linesOf([early, write]), []);
});

test('a refusal before a step that writes no such row is no race', () => {
  const statements = [
    'const held = await this.notes.findAllOwn(scope);',
    'if (!hasRoom(held.length)) throw new NotesFullError();',
    'await this.states.mint(scope);',
  ];
  assert.deepEqual(linesOf(statements), []);
});

test('the size of a batch, of a text or of what the request holds is no count of rows', () => {
  const statements = [
    'const due = await this.notes.findDue(BATCH_MAX);',
    'if (due.length >= BATCH_MAX) this.logger.log(more);',
    'if (due.length === 0) throw new NothingDueError();',
    'if (note.text.length > TEXT_MAX) throw new TextTooLongError();',
    'await this.notes.markSent(due);',
  ];
  assert.deepEqual(linesOf(statements), []);
});

test('a cap on what one row says of itself is no count of rows', () => {
  for (const said of ['attempts', 'subtotal', 'countdown']) {
    const statements = [
      'const note = await this.notes.findOwn(scope, id);',
      `if (note.${said} >= ATTEMPTS_MAX) throw new NoteRefusedError();`,
      'await this.notes.save(note);',
    ];
    assert.deepEqual(linesOf(statements), [], said);
  }
});

test('the repository counts under a lock', () => {
  const lock = 'await manager.query(`SELECT 1 FROM "user" WHERE id = $1 FOR UPDATE`, [userId]);';
  const count = `if ((await notes.count({ where })) >= max) return 'full';`;
  const insert = 'await notes.insert(note);';
  const page = 'if (rows.length > limit) rows.pop();';
  const inRepository = (statements) =>
    linesOf(statements, 'apps/api/src/notes/database/note.repository.ts');
  assert.deepEqual(inRepository([lock, count, insert]), []);
  assert.deepEqual(inRepository([count, insert]), [1]);
  assert.deepEqual(inRepository([count.replace('>=', '==='), insert]), [1]);
  assert.deepEqual(inRepository([page]), []);
  for (const without of ['max === undefined', 'limit !== null'])
    assert.deepEqual(inRepository([`if (${without}) return 'no cap';`, insert]), [], without);
  const full = `if (held >= max) return 'full';`;
  for (const [held, read] of [
    ['held', 'await notes.count({ where })'],
    ['held', 'await query.getCount()'],
    ['held', '(await notes.find({ where })).length'],
    ['{ length: held }', "await manager.query('SELECT 1 FROM note')"],
    ['[{ held }]', "await manager.query('SELECT count(*) AS held FROM note')"],
    ['[held]', 'await Promise.all([sentSince(manager, dayAgo), reload()])'],
    ['held', 'await sentSince(manager, dayAgo)'],
    ['held', 'Number(row.count)'],
    ['{ total: held }', 'row'],
  ]) {
    assert.deepEqual(inRepository([`const ${held} = ${read};`, full, insert]), [2], read);
  }
});

test('names between the read and the cap do not hide what is counted', () => {
  const inRepository = (statements) =>
    linesOf(
      [...statements, 'await notes.insert(note);'],
      'apps/api/src/notes/database/note.repository.ts',
    );
  const read = 'const mine = await notes.find({ where });';
  const refuse = `if (held >= max) return 'full';`;
  assert.deepEqual(inRepository([read, 'const held = mine.length;', refuse]), [3]);
  assert.deepEqual(
    inRepository([
      "const [row] = await manager.query('SELECT count(*) AS held FROM note');",
      'const held = Number(row.held);',
      refuse,
    ]),
    [3],
  );
  assert.deepEqual(
    inRepository([read, 'const isFull = mine.length >= NOTES_MAX;', `if (isFull) return 'full';`]),
    [2],
  );
  assert.deepEqual(inRepository([read, `if (max && mine.length >= max) return 'full';`]), [2]);
  assert.deepEqual(inRepository([read, `if (NOTES_MAX <= mine.length) return 'full';`]), [2]);
  assert.deepEqual(
    inRepository([
      'const authors = new Set((await notes.find({ where })).map(({ author }) => author));',
      `if (authors.size >= AUTHORS_MAX) return 'full';`,
    ]),
    [2],
  );
  const asked = [
    'const isFull = mine.length >= NOTES_MAX;',
    'if (isFull) warn();',
    'if (isFull) return;',
  ];
  assert.deepEqual(inRepository([read, ...asked]), [2], 'one count is one hit');
});

test('a cap on tries, or on the size of a batch, needs no lock', () => {
  const inRepository = (statements) =>
    linesOf(statements, 'apps/api/src/notes/database/note.repository.ts');
  const triedAgain = [
    'for (let attempt = 1; ; attempt += 1) {',
    '  try { return await notes.insert(note); }',
    '  catch (error) { if (attempt === MAX_ATTEMPTS) throw error; }',
    '}',
  ];
  const inBatches = [
    'const batch = [];',
    'for (const note of await notes.find({ where })) {',
    '  batch.push(note);',
    '  if (batch.length === MAX_ROWS_PER_INSERT) await notes.insert(batch.splice(0));',
    '}',
  ];
  const give = 'if (attempts >= MAX_ATTEMPTS) return null;';
  const insert = 'await notes.insert(note);';
  for (const statements of [
    triedAgain,
    inBatches,
    [
      'const job = await notes.findOneBy({ id });',
      give.replace('attempts', 'job.attempts'),
      insert,
    ],
    ['const { attempts } = await notes.findOneByOrFail({ id });', give, insert],
    ['const max = await this.triesOf(scope);', 'if (attempt >= max) return null;', insert],
  ]) {
    assert.deepEqual(inRepository(statements), [], statements[0]);
  }
});
