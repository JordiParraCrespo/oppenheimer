import assert from 'node:assert/strict';
import test from 'node:test';
import { hitsIn, saidIn } from '../support/harness.mjs';
import countThenInsert from './count-then-insert.mjs';

const practice = { ...countThenInsert, id: 'count-then-insert' };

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

const INSERT = 'await notes.insert(note);';

/** The lines hit in a command handler with these statements, the first of them on line 1. */
const linesOf = (statements, path = HANDLER) => {
  const text = `class AddNote { async execute(scope, note, limits) { ${statements.join('\n')} } }`;
  return hitsIn(practice, { ...POLICIES, [path]: text }).map((hit) => Number(hit.split(':')[1]));
};
const inRepository = (statements) =>
  linesOf(statements, 'apps/api/src/notes/database/note.repository.ts');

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
    [`const held = ${page}`, 'if (NOTES_MAX - held.length < 1) throw new NotesFullError();'],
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
  const beside = 'await this.notes.save(parent);';
  assert.deepEqual(linesOf([early, beside, write]), [], 'another write of the port needs no cap');
});

test('a refusal before a step that writes no such row is no race', () => {
  const statements = [
    'const held = await this.notes.findAllOwn(scope);',
    'if (!hasRoom(held.length)) throw new NotesFullError();',
    'await this.states.mint(scope);',
  ];
  assert.deepEqual(linesOf(statements), []);
});

test('a cap on how many rows one action takes is no room for a new one', () => {
  const read = 'const open = await this.notes.findOpen(scope);';
  const refusal = 'if (open.length > ACT_AT_ONCE_MAX) throw new TooManyNotesError();';
  const acts =
    'archive cancel clear close delete expire finish mark pause prune purge remove resume retire revoke touch update';
  for (const act of [...acts.split(' ').map((verb) => `${verb}All`), 'closeOrdersOf']) {
    const write = `await this.notes.${act}(scope, open);`;
    assert.deepEqual(linesOf([read, refusal, write]), [], act);
  }
  for (const adds of [
    'addCopies',
    'closeAndOpenNext',
    'closeAllAndOpenNext',
    'updateOrInsert',
    'issue',
  ]) {
    const write = `await this.notes.${adds}(scope, open);`;
    assert.deepEqual(linesOf([read, refusal, write]), [2], adds);
  }
});

test('what is said names the write that has to be handed the cap, and none of the reads', () => {
  const count = 'if ((await this.notes.countOwn(scope)) >= NOTES_MAX) throw new NotesFullError();';
  for (const read of 'find count exists list get read is has'.split(' ')) {
    const asked = `await this.notes.${read}Tags(scope); await this.notes.insert(note);`;
    assert.deepEqual(
      saidIn(practice, { [HANDLER]: `class AddNote { async execute() { ${count} ${asked} } }` }),
      ['counts against NOTES_MAX before `notes.insert`, which is not handed it'],
      read,
    );
  }
});

test('a handler counts under the lock that a port holds while it runs the work', () => {
  const inPort = (method) => [
    `return this.books.${method}(async (manager) => {`,
    'if ((await this.notes.countOwn(manager)) >= NOTES_MAX) throw new NotesFullError();',
    'await this.notes.insert(note, manager);',
    '});',
  ];
  assert.deepEqual(linesOf(inPort('serialized')), []);
  assert.deepEqual(linesOf(inPort('transaction')), [2], 'a transaction alone locks nothing');

  const inMethod = (asked) => {
    const [, count, insert] = inPort('serialized');
    const text = `class AddNote { ${asked} async addIn(manager, note) { ${count} ${insert} } }`;
    return hitsIn(practice, { [HANDLER]: text }).length;
  };
  const locked =
    'async execute() { return this.books.serialized((manager) => this.addIn(manager, note)); }';
  assert.equal(inMethod(locked), 0);
  assert.equal(inMethod(''), 1, 'nobody says who asks for it');
  assert.equal(inMethod(`${locked} async again() { return this.addIn(manager, note); }`), 1);
});

test('that lock is followed through each method and each const on the way to the count', () => {
  const hitsOf = (...members) =>
    hitsIn(practice, { [HANDLER]: `class AddNote { ${members.join(' ')} }` }).length;
  const count =
    'if ((await this.notes.countOwn(manager)) >= NOTES_MAX) throw new NotesFullError();';
  const insert = 'await this.notes.insert(note, manager);';

  const locked =
    'async execute() { return this.books.serialized((manager) => this.copy(manager)); }';
  const copy = `async copy(manager) { await this.refuseWhenFull(manager); ${insert} }`;
  const refuse = `async refuseWhenFull(manager) { ${count} }`;
  assert.equal(hitsOf(locked, copy, refuse), 0);
  assert.equal(hitsOf(locked.replace('serialized', 'transaction'), copy, refuse), 1);
  const apart = 'async again() { return this.copy(manager); }';
  assert.equal(hitsOf(locked, copy, refuse, apart), 1, 'one of the ways to it has no lock');
  const itself = `async copy(manager) { ${count} ${insert} await this.copy(manager); }`;
  assert.equal(hitsOf(itself), 1, 'nobody asks for it but the method itself');

  const work = `const work = async (manager) => { ${count} ${insert} };`;
  const byConst = `async execute() { ${work} return this.books.serialized(work); }`;
  assert.equal(hitsOf(byConst), 0);
  assert.equal(hitsOf(byConst.replace('serialized', 'transaction')), 1);
  assert.equal(hitsOf(byConst.replace('return', 'if (manager) await work(manager); return')), 1);
  const another = 'async again() { const work = () => this.books.touch(); return work(); }';
  assert.equal(hitsOf(byConst, another), 0, 'the const of another method has the same name');
  const isFull = 'const isFull = (await this.notes.countOwn(scope)) >= NOTES_MAX;';
  const inWork = `if (isFull) throw new NotesFullError(); ${insert}`;
  const early = `async execute() { ${isFull} return this.books.serialized(async (manager) => { ${inWork} }); }`;
  assert.equal(
    hitsOf(early),
    1,
    'the count is taken before the lock, and only its answer read there',
  );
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
  assert.deepEqual(inRepository([lock, count, INSERT]), []);
  assert.deepEqual(inRepository([count, INSERT]), [1]);
  assert.deepEqual(inRepository([count.replace('>=', '==='), INSERT]), [1]);
  for (const without of ['max === undefined', 'limit !== null'])
    assert.deepEqual(inRepository([`if (${without}) return 'no cap';`, INSERT]), [], without);
});

const NOTES = 'apps/api/src/notes/database/note.repository.ts';
const LOCKED = 'return manager.find(Note, { lock: { mode } });';

test('a lock in a helper of the file is one, and a sentence about a lock is none', () => {
  const hitsOf = (rows, { method = '', beside = '' }) => {
    const count = `const held = await ${rows}; if (held.length >= max) return 'full'; ${INSERT}`;
    const text = `class Notes { async add(manager, note, max) { ${count} } ${method} } ${beside}`;
    return hitsIn(practice, { [NOTES]: text }).length;
  };
  const method = `async rowsOf(manager) { ${LOCKED} }`;
  const inFile = `async function rowsOf(manager) { ${LOCKED} }`;
  const byArrow = `const rowsOf = async (manager) => { ${LOCKED} };`;
  assert.equal(hitsOf('this.rowsOf(manager)', { method }), 0);
  assert.equal(hitsOf('rowsOf(manager)', { beside: inFile }), 0);
  assert.equal(hitsOf('rowsOf(manager)', { beside: byArrow }), 0);
  const asksAnother = {
    method: 'async other() { return this.drafts.rowsOf(id); }',
    beside: inFile,
  };
  assert.equal(hitsOf('rowsOf(manager)', asksAnother), 0);
  assert.equal(hitsOf('rowsOf(manager)', {}), 1, 'nobody says that it locks');
  const another = inFile.replace('rowsOf', 'draftsOf');
  assert.equal(hitsOf('rowsOf(manager)', { beside: another }), 1, 'the lock of another helper');
  assert.equal(hitsOf('rowsOf(manager)', { beside: inFile.replace(LOCKED, '') }), 1, 'no lock');
  assert.equal(hitsOf('rowsOf(note)', { beside: inFile }), 1, 'a lock of another transaction');
  assert.equal(hitsOf('manager.rowsOf(note)', { beside: inFile }), 1, 'another thing has it');
  assert.equal(hitsOf('manager.find(Note)', { beside: inFile }), 1, 'a helper that is not asked');
  assert.equal(hitsOf('manager.find(Note) /* under one lock: no other adds */', {}), 1);
  const ofTwo = { method: 'async rowsOf(manager) {}', beside: `class Drafts { ${method} }` };
  assert.equal(hitsOf('this.rowsOf(manager)', ofTwo), 1, 'the method of another class');
});

test('a transaction calls its manager what it likes', () => {
  const add = (work) => {
    const text = `class Notes { async add(note, max) { return this.outbox.transaction(async (tx) => { ${work} ${INSERT} }); } }
      async function rowsOf(tx: EntityManager) { return tx.find(Note, { lock: { mode } }); }`;
    return hitsIn(practice, { [NOTES]: text }).length;
  };
  assert.equal(add(`if ((await rowsOf(tx)).length >= max) return 'full';`), 0);
  assert.equal(add(`if ((await rowsOf(note)).length >= max) return 'full';`), 1);
  assert.equal(add(`if (!(await grantWithin(tx, note, max))) return 'full';`), 0);
  assert.equal(add(`if (!(await grantWithin(note, max))) return 'full';`), 1);
});

test('a lock that is taken after the count, or that is gone again, holds nothing', () => {
  const add = (work) => {
    const helper = `async withBook(id, work) { return this.books.transaction(async (manager) => { ${LOCKED} }); }`;
    const text = `class Notes { async add(manager, note, max) { ${work} } ${helper} async rowsOf(manager) { ${LOCKED} } }`;
    return hitsIn(practice, { [NOTES]: text }).length;
  };
  const count = `if ((await notes.count({ where })) >= max) return 'full'; ${INSERT}`;
  assert.equal(add(`await this.rowsOf(manager); ${count}`), 0);
  assert.equal(add(`if ((await this.rowsOf(manager)).length >= max) return 'full'; ${INSERT}`), 0);
  assert.equal(add(`${count} await this.rowsOf(manager);`), 1);
  assert.equal(add(`return this.withBook(id, async (book, manager) => { ${count} });`), 0);
  assert.equal(add(`await this.withBook(id, async (book, manager) => {}); ${count}`), 1);
});

test('a write that is handed the cap in the same transaction is read where it is written', () => {
  const handed = `if (!(await grantWithin(manager, note, maxNotes))) return 'full';`;
  assert.deepEqual(inRepository([handed, INSERT]), []);
  assert.deepEqual(inRepository([handed.replace('manager, ', ''), INSERT]), [1]);
  const compared = `if ((await this.notes.grantWithin(manager, note, max)) === 'full') return 'full';`;
  assert.deepEqual(inRepository([compared, INSERT]), []);
  assert.deepEqual(inRepository([handed.replace('grant', 'isFull'), INSERT]), [1], 'it only asks');
  const after = `if ((await this.notes.addWithin(manager, note)) > max) return 'full';`;
  assert.deepEqual(inRepository([after, INSERT]), [1], 'it writes, and the cap is asked out here');
});

test('a cap is read once, with the method that it is written in and the lock of that one', () => {
  const count = 'if ((await manager.count(Note)) >= max) return false;';
  const beside = (declared, asked) => {
    const text = `${declared}\nclass Notes { async add(note, max) { ${asked} ${INSERT} } }`;
    return hitsIn(practice, { [NOTES]: text });
  };
  const locked = `const addTo = (books, note, max) => books.transaction(async (manager) => { ${LOCKED} ${count} ${INSERT} });`;
  assert.deepEqual(beside(locked, `if (!(await addTo(this.books, note, max))) return 'full';`), []);
  const hasNoRoom = 'const isAtCap = (held) => held >= NOTES_MAX;';
  assert.deepEqual(beside(hasNoRoom, `if (isAtCap(held)) return 'full';`), [`${NOTES}:1`]);
  const inner = `const addAll = async () => { ${count} ${INSERT} }; await addAll();`;
  assert.deepEqual(
    beside('', `${LOCKED} ${inner}`),
    [],
    'the lock around a function in the method',
  );
});

test('a helper that only counts leaves the race, and one that writes is read for its own lock', () => {
  const hitsOf = (helper) => {
    const handed = `if (!(await grantWithin(manager, note, max))) return 'full'; ${INSERT}`;
    const text = `class Notes { async add(manager, note, max) { ${handed} } }\n${helper}`;
    return hitsIn(practice, { [NOTES]: text });
  };
  const count = 'if ((await manager.count(Note)) >= max) return false;';
  for (const helper of [
    (body) => `async function grantWithin(manager, note, max) { ${body} }`,
    (body) => `const grantWithin = async (manager, note, max) => { ${body} };`,
  ]) {
    assert.equal(hitsOf(helper(count))[0], `${NOTES}:1`);
    assert.deepEqual(hitsOf(helper(`${count} ${INSERT}`)), [`${NOTES}:2`]);
    assert.deepEqual(hitsOf(helper(`await lockNotes(manager); ${count} ${INSERT}`)), []);
  }
});

test('with no lock, wherever the count comes from', () => {
  const read = 'const mine = await notes.find({ where });';
  for (const [refusal, ...before] of [
    [`if (held >= max) return 'full';`],
    [`if (max - held <= 0) return 'full';`],
    [`if (usage.used >= max) return 'full';`, 'const usage = await this.usageOf(scope);'],
    [`if (max && mine.length >= max) return 'full';`, read],
    [
      `if (held >= NOTES_MAX) return 'full';`,
      'const [, held] = await notes.findAndCount({ where });',
    ],
    [`if (NOTES_MAX <= mine.length) return 'full';`, read],
    [`if (!hasRoom(mine.length)) return 'full';`, read],
    // Neither word is one for tries, though each has its letters.
    [`if (mine.length >= MAX_ENTRIES) return 'full';`, read],
    [`if (countries.size >= max) return 'full';`],
  ]) {
    assert.deepEqual(inRepository([refusal, ...before, INSERT]), [1], refusal);
  }
  const isFull = 'const isFull = mine.length >= NOTES_MAX;';
  const asked = [isFull, 'if (isFull) warn();', `if (isFull) return 'full';`];
  assert.deepEqual(inRepository([...asked, read, INSERT]), [1], 'one count is one hit');
  const byRoom = ['const room = max - held;', `if (room <= 0) return 'full';`];
  assert.deepEqual(inRepository([...byRoom, INSERT]), [1]);
});

test('rows that are counted are rows, also where the product calls them tries', () => {
  const count = 'await notes.count({ where });';
  for (const [refusal, before] of [
    [`if (attempts >= MAX_ATTEMPTS) return 'full';`, `const attempts = ${count}`],
    ...['ATTEMPTS_PER_DAY', 'BATCHES_MAX', 'CHUNKS_MAX'].map((cap) => [
      `if (held >= ${cap}) return 'full';`,
      `const held = ${count}`,
    ]),
    [`if (tries >= max) return 'full';`, 'const [, tries] = await notes.findAndCount({ where });'],
    [
      `if (row.n >= ATTEMPTS_MAX) return 'full';`,
      'const [row] = await manager.query(`SELECT COUNT(*) AS n FROM note`);',
    ],
    // What the read was asked for is no name for the rows.
    ...[
      'const held = await notes.find({ where: { batchId } });',
      'const held = await manager.query(`SELECT id FROM note WHERE attempts > 0`);',
    ].map((read) => [`if (held.length >= NOTES_MAX) return 'full';`, read]),
  ]) {
    assert.deepEqual(inRepository([refusal, before, INSERT]), [1], before);
  }
});

test('a cap inside a transaction is one, also where its answer is compared', () => {
  const count = `if ((await notes.count({ where })) >= max) return 'full';`;
  const inTransaction = [
    `const said = await manager.transaction(async (notes) => {`,
    count,
    INSERT,
  ];
  const compared = [...inTransaction, `return 'in';`, `}) === 'in';`];
  assert.deepEqual(inRepository(compared), [2]);
});

test('a repository may say why a cap is on no rows, and a command handler has no such reason', () => {
  const why = '// allow(count-then-insert): the hours of one month, which no other request adds to';
  const early = 'if ((await this.notes.countOwn(scope)) >= NOTES_MAX) throw new NotesFullError();';
  assert.deepEqual(inRepository(['', why, `if (used >= max) return 'full';`, INSERT]), []);
  assert.deepEqual(linesOf(['', why, early, 'await this.notes.insert(note);']), [3]);
});

test('a method that inserts nothing cuts its page, and one that inserts may cut its text', () => {
  const page = 'const rows = await notes.find({ where, take: limit + 1 });';
  assert.deepEqual(inRepository([page, 'if (rows.length > limit) rows.pop();']), []);
  const cut = 'const shown = rows.length > NOTES_MAX ? rows.slice(0, NOTES_MAX) : rows;';
  assert.deepEqual(inRepository([page, cut, INSERT]), []);
});

test('a cap on tries, or on the size of a batch, needs no lock', () => {
  for (const asked of [
    'attempt === MAX_ATTEMPTS',
    'job.attempts + 1 >= max',
    '(job.attempts ?? 0) >= max',
    'Number(job.tries) >= max',
    'job.tried > limits.maxRuns',
    'job.tryCount >= max',
    'made >= limits.maxTries',
    'attempted >= max',
    'retries >= max',
    'job.retried >= max',
    'batch.length === limit',
    'chunk.length === max',
    'rows.length === MAX_ROWS_PER_INSERT',
  ]) {
    assert.deepEqual(inRepository([`if (${asked}) return null;`, INSERT]), [], asked);
  }
  for (const [refusal, said] of [
    ['if (next >= max) return null;', 'const next = job.attempts + 1;'],
    ['if (used >= max) return null;', 'const { attempts: used } = job;'],
    // Neither method counts, though each has the word in its name.
    ['if (account.attempts >= max) return null;', 'const account = await this.accountOf(scope);'],
    ['if (country.attempts >= max) return null;', 'const country = await this.countryOf(scope);'],
  ]) {
    assert.deepEqual(inRepository([refusal, said, INSERT]), [], said);
  }
});
