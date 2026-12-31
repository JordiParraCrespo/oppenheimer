/**
 * The sentences a change may have made untrue: what each signal finds in a small
 * made-up change and the reason it gives, what is never listed, how the list
 * reads, and how a change is read from a checkout.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkoutSince } from '../practices/support/checkout-since.mjs';
import { memoryTree } from '../practices/support/harness.mjs';
import { additionsIn } from './stale-sentences/additions.mjs';
import { byComment } from './stale-sentences/by-comment.mjs';
import { codeAbout } from './stale-sentences/code.mjs';
import { blocksIn, isRead, sentencesIn } from './stale-sentences/sentences.mjs';
import { listOf, staleSentences } from './stale-sentences.mjs';

/** The rarer a word, the more it counts, so each change stands in a repository that speaks of something else. */
const ELSEWHERE = {
  'apps/docs/docs/weather.md': Array.from(
    { length: 2000 },
    (_, i) => `Cloud ${i} drifts over hill ${i % 40} while the rain waits.`,
  ).join('\n\n'),
};

/** What is found when files go from one text to another, null for one that is new, beside others that stay. */
function foundAfter(changes, others = {}) {
  const before = { ...ELSEWHERE, ...others };
  const now = { ...before };
  for (const [path, [old, text]] of Object.entries(changes)) {
    if (old !== null) before[path] = old;
    now[path] = text;
  }
  return staleSentences(memoryTree(now, before));
}

const placesOf = (found) => found.map(({ sentence }) => `${sentence.path}:${sentence.line}`);
/** Every reason given for the sentence that starts with these words. */
const reasonsFor = (found, start) =>
  found
    .filter(({ sentence }) => sentence.text.startsWith(start))
    .flatMap(({ reasons }) => reasons.map(({ why }) => why));

const GUIDE = 'apps/docs/docs/guide/hosts.md';
const HEARTBEAT = 'A heartbeat carries the load, the memory used and the free disk.';
const vitals = (...fields) =>
  `export interface HostVitals {\n${fields.map((field) => `  ${field}: number;\n`).join('')}}\n`;
const FIELDS = ['load', 'memoryUsedBytes', 'diskFreeBytes'];
const GAINS_BATTERY = {
  'packages/shared/src/host-vitals.ts': [vitals(...FIELDS), vitals(...FIELDS, 'batteryPercent')],
};

describe('a list that has the neighbours and not the new one', () => {
  const listsIn = (found, start) => reasonsFor(found, start).filter((why) => /^lists/.test(why));

  it('is found by the fields it says in words, with the one it leaves out', () => {
    const found = foundAfter(GAINS_BATTERY, { [GUIDE]: HEARTBEAT });
    assert.deepEqual(placesOf(found), [`${GUIDE}:1`]);
    assert.deepEqual(listsIn(found, HEARTBEAT), [
      'lists load, memoryUsedBytes, diskFreeBytes of the fields of HostVitals, not batteryPercent',
    ]);
  });

  it('names them in a row, with one other thing between two at most', () => {
    const lists = (text) => listsIn(foundAfter(GAINS_BATTERY, { [GUIDE]: text }), text).length;
    assert.equal(lists('It carries the load, the mood and the free disk.'), 1);
    assert.equal(lists('It carries the load, the mood, the colour and the free disk.'), 0);
    assert.equal(lists('The load is an average over a minute.'), 0);
  });

  it('names two of them at least, and more of a long one', () => {
    const lists = (fields, text) => {
      const texts = [vitals(...fields), vitals(...fields, 'batteryPercent')];
      const change = { 'packages/shared/src/host-vitals.ts': texts };
      return listsIn(foundAfter(change, { [GUIDE]: text }), text).length;
    };
    const more = Array.from({ length: 9 }, (_, i) => `sensor${'abcdefghi'[i]}`);
    assert.equal(lists(FIELDS, 'The vitals of a host: the load and the free disk.'), 1);
    assert.equal(
      lists([...FIELDS, ...more], 'The vitals of a host: the load and the free disk.'),
      0,
    );
    assert.equal(lists(['load', 'disk'], 'The vitals of a host have its load, and a load.'), 0);
  });

  it('comes first where the sentence or its file speaks of what the names belong to', () => {
    const boats = 'apps/docs/docs/guide/boats.md';
    const found = foundAfter(GAINS_BATTERY, { [boats]: HEARTBEAT, [GUIDE]: HEARTBEAT });
    assert.deepEqual(placesOf(found), [`${GUIDE}:1`, `${boats}:1`]);
  });

  it('is not one that has the new one too', () => {
    const whole = 'It carries the load, the memory used, the free disk and the battery.';
    assert.deepEqual(listsIn(foundAfter(GAINS_BATTERY, { [GUIDE]: whole }), whole), []);
  });

  it('is not one of words that everybody says', () => {
    const [before, now] = [vitals('hill', 'rain'), vitals('hill', 'rain', 'batteryPercent')];
    const found = foundAfter(
      { 'packages/shared/src/host-vitals.ts': [before, now] },
      { [GUIDE]: 'It carries the hill and the rain.' },
    );
    assert.deepEqual(listsIn(found, 'It carries'), []);
  });

  it('is not the row of actions of a component that shows one thing more', () => {
    const row = (...props) =>
      `interface RowProps {\n${props.map((p) => `  ${p}: any;\n`).join('')}}\n`;
    const props = ['title', 'subtitle', 'onRename', 'onDuplicate'];
    const menu = 'The menu of a row: Rename, Duplicate.';
    const found = foundAfter(
      { 'packages/ui/src/row.tsx': [row(...props), row(...props, 'battery')] },
      { [GUIDE]: `${menu}\n\nA row: the title, the subtitle.` },
    );
    assert.deepEqual(listsIn(found, menu), []);
    assert.equal(listsIn(found, 'A row').length, 1);
  });

  it('is found where the names of folders are written out: tables, drawings, code marks', () => {
    const names = ['theme', 'forms', 'shell', 'charts'];
    const folders = Object.fromEntries(
      names.map((name) => [`packages/ui/src/${name}/index.ts`, '']),
    );
    const lists = (text) => {
      const power = { 'packages/ui/src/power/index.ts': [null, 'export {};\n'] };
      return listsIn(foundAfter(power, { ...folders, 'packages/ui/README.md': text }), '');
    };
    const rows = names.map((name) => `| \`${name}\` | its own rules |`);
    for (const text of [
      ['| Folder | Holds |', '|---|---|', ...rows].join('\n'),
      '| The kit | theme, forms, shell, charts |',
      '```text\nsrc/  theme forms shell charts\n```',
      'Each of `theme`, `forms`, `shell` and `charts` has its own.',
    ]) {
      assert.deepEqual(lists(text), [
        'lists theme, forms, shell and 1 more of the folders of packages/ui/src, not power',
      ]);
    }
    assert.deepEqual(lists('Each of the theme, the forms, the shell and the charts.'), []);
  });

  it('is found by the routes of a resource', () => {
    const controller = (route) =>
      `@Controller('shares')\nclass A {\n  @Get('${route}')\n  a() {}\n}\n`;
    const calls = 'A guest calls `/shares/lookup` and `/shares/{id}/ticket`.';
    const found = foundAfter(
      { 'apps/api/src/shares/past.http.controller.ts': [null, controller(':id/history')] },
      {
        'apps/api/src/shares/find.http.controller.ts': controller('lookup'),
        'apps/api/src/shares/issue.http.controller.ts': controller(':id/ticket'),
        [GUIDE]: calls,
      },
    );
    assert.deepEqual(listsIn(found, calls), [
      'lists lookup, ticket of the routes of shares, not history',
    ]);
  });
});

describe('a sentence that speaks of what the change is about', () => {
  const leavesAfter = (before) => ({
    'apps/api/src/shares/leave-share/leave-share.http.controller.ts': [
      before,
      '/** A guest leaves a share. */\nexport class LeaveShareHttpController {}\n',
    ],
  });
  const LEAVES = leavesAfter(null);
  const MODULE = 'apps/api/src/shares/shares.module.ts';
  const reasonFor = (text, change = LEAVES) =>
    reasonsFor(foundAfter(change, { [MODULE]: `/** ${text} */\n` }), text).join();

  /** The comments of one file, the best first. */
  const inOrder = (...comments) => {
    const file = comments.map((text) => `/** ${text} */\nlet a;\n`).join('\n');
    return foundAfter(LEAVES, { [MODULE]: file }).map(({ sentence }) => sentence.text);
  };

  const COUNTS = "A guest's two share routes, under a path of their own.";

  it('may count a kind of thing the change adds one of', () => {
    assert.equal(reasonFor(COUNTS), 'says "two share routes", and the change adds one');
    for (const [ending, said] of [
      ['domain-event-handler', 'two listeners'],
      ['orm-entity', 'two tables'],
      ['processor', 'two queues'],
    ]) {
      const path = `apps/api/src/shares/leave-share.${ending}.ts`;
      const change = { [path]: [null, '/** A guest leaves. */\n'] };
      assert.equal(
        reasonFor(`A guest's ${said}.`, change),
        `says "${said}", and the change adds one`,
      );
    }
  });

  it('is not said to count what the change adds none of', () => {
    const edited = leavesAfter('export class LeaveShareHttpController {}\n');
    assert.match(reasonFor(COUNTS, edited), /^speaks of /);
    for (const text of ["A guest's two shares.", 'Two of the routes of a guest.']) {
      assert.match(reasonFor(text), /^speaks of /);
    }
  });

  it('may count the values of a set, and neither files nor the type that has a field more', () => {
    const states = "export type HostState = 'on' | 'off'";
    const held = { 'packages/shared/src/host-state.ts': [states, `${states} | 'held'`] };
    assert.equal(
      reasonFor('A host is in one of two states.', held),
      'says "two states", and the change adds one',
    );
    assert.equal(
      reasonFor('The three vitals of a host.', GAINS_BATTERY),
      'says "three vitals", and the change adds one',
    );
    const [[path, texts]] = Object.entries(GAINS_BATTERY);
    const row = { [path]: texts.map((text) => text.replace('HostVitals', 'HostRow')) };
    assert.match(reasonFor('The three rows of a host.', row), /^speaks of /);
    const beside = Object.fromEntries(
      ['one', 'two'].map((name) => [`apps/api/src/shares/leave-share/${name}.ts`, '']),
    );
    const files = 'The two files of a guest.';
    const found = foundAfter(LEAVES, { ...beside, [GUIDE]: files });
    assert.match(reasonsFor(found, files).join(), /^speaks of /);
  });

  it('may rule out the rest, or say what is always so', () => {
    assert.match(
      reasonFor('A guest reads the share and nothing else.'),
      /^says "and nothing else" of .*guest/,
    );
    assert.match(reasonFor('A guest never leaves the share.'), /^says "never" of .*guest/);
  });

  it('comes before one that says as much and rules nothing out', () => {
    const [plain, rulesOut] = ['A guest has a share here.', 'A guest has a share and no other.'];
    assert.deepEqual(inOrder(plain, rulesOut), [rulesOut, plain]);
  });

  it('comes first for a word that more files of the change say', () => {
    const saying = ['battery', 'battery', 'antenna'].map((word, i) => [
      `packages/ui/src/file-${i}.ts`,
      [null, `/** The ${word}. */\n`],
    ]);
    const page = 'An antenna is there.\n\nA battery is there.';
    const found = foundAfter(Object.fromEntries(saying), { [GUIDE]: page });
    assert.deepEqual(placesOf(found), [`${GUIDE}:3`, `${GUIDE}:1`]);
  });

  it('comes first in a file that the change touches', () => {
    const said = '/** A guest leaves the share. */\nlet a;\n';
    const found = foundAfter(
      { ...LEAVES, [MODULE]: [said, `${said}\nlet b;\n`] },
      { 'apps/api/src/guests/guests.module.ts': said },
    );
    assert.deepEqual(placesOf(found), [`${MODULE}:1`, 'apps/api/src/guests/guests.module.ts:1']);
  });

  it('comes before one that says less of it, and one with a single word of it is left out', () => {
    const [none, less, more] = [
      'Is a guest there?',
      'A guest has a share.',
      'A guest leaves a share.',
    ];
    assert.deepEqual(inOrder(none, less, more), [more, less]);
  });
});

describe('what is written beside code', () => {
  const file = (statements) => `/** What the file is for. */

/** Reads what is stored. */
export class FindHosts {
  @ApiOperation({
    summary: 'The machines of an account, newest first',
  })
  find() {
    ${statements.join('\n    ')}
  }
}

/** Nobody touches this one. */
export const LIMIT = 5;
`;
  const foundIn = (before, now) =>
    foundAfter({
      'apps/api/src/hosts/find-hosts.http.controller.ts': [file(before), file(now)],
    });
  const ALL = 'return this.all();';

  it('is found when a line of that code is another, new or gone', () => {
    for (const [before, now] of [
      [[ALL], ['return this.some();']],
      [[ALL], ['this.check();', ALL]],
      [['this.check();', ALL], [ALL]],
    ]) {
      const found = foundIn(before, now);
      assert.deepEqual(reasonsFor(found, 'Reads what is stored.'), ['the code under it changed']);
      assert.deepEqual(reasonsFor(found, 'The machines of'), ['the code it describes changed']);
    }
  });

  it('is not when other code changed, a comment in it, or one line of fifty', () => {
    const steps = Array.from({ length: 50 }, (_, i) => `this.step(${i});`);
    assert.deepEqual(reasonsFor(foundIn([ALL], ['return 1;']), 'Nobody touches'), []);
    assert.deepEqual(reasonsFor(foundIn([ALL], ['// Each of them.', ALL]), 'Reads what'), []);
    assert.deepEqual(reasonsFor(foundIn(steps, [...steps, ALL]), 'Reads what'), []);
    const items = (last) => `- An item.\n- Another ${last}.\n`;
    assert.deepEqual(foundAfter({ [GUIDE]: [items('one'), items('two')] }), []);
  });

  it('comes first where more of the code changed', () => {
    const functions = (one, two) => `/** The first. */
export function first() {
  a();
  b();
  ${one}
}

/** The second. */
export function second() {
  ${two}
}
`;
    const path = 'packages/ui/src/two.ts';
    const texts = [functions('c();', 'd();'), functions('e();', 'f();\n  g();\n  h();')];
    assert.deepEqual(placesOf(foundAfter({ [path]: texts })), [`${path}:8`, `${path}:1`]);
  });

  it('is about the code under it, beside it or around it', () => {
    const code = `// It stands alone.

/** Over a class. */
@Controller('hosts')
export class FindHosts {
  @ApiOperation({
    summary: 'The machines of an account',
  })
  find() {
    // Over two statements.
    const all = this.all();
    if (all.length === 0) {

      return null;
    }
    // Over the last one.
    return all; // after it
  }
}
const other = 1;
`;
    /** The first of its lines and the last. */
    const linesOf = (said, path, text) => {
      const block = blocksIn(path, text).find(({ lines: [first] }) => first.text.trim() === said);
      const about = codeAbout(text.split('\n'), block);
      return about && `${about.start + 1}-${about.end + 1}`;
    };
    assert.equal(linesOf('It stands alone.', 'a.ts', code), null);
    assert.equal(linesOf('Over a class.', 'a.ts', code), '4-19');
    assert.equal(linesOf('The machines of an account', 'a.ts', code), '6-18');
    assert.equal(linesOf('Over two statements.', 'a.ts', code), '11-15');
    assert.equal(linesOf('Over the last one.', 'a.ts', code), '17-17');
    assert.equal(linesOf('after it', 'a.ts', code), '17-17');
    const go = '// Read reads.\nfunc Read() {\n\tall()\n}\nvar other = 1\n';
    assert.equal(linesOf('Read reads.', 'a.go', go), '2-4');
    const markup = '{/* Over one. */}\n<Load />\n{/* Over the next. */}\n<Disk />\n';
    assert.equal(linesOf('Over one.', 'a.tsx', markup), '2-2');
  });

  it('counts by how close each sentence of it is to the change, and each next one less', () => {
    const [comment, other] = [{}, {}];
    const sentences = [
      { path: 'a.ts', block: comment, closeness: 0 },
      { path: 'a.ts', block: comment, closeness: 1 },
      { path: 'a.ts', block: other, closeness: 0.5 },
    ];
    const strengths = (about) =>
      byComment(sentences, () => () => ({ strength: 6, why: '', about })).map(
        ({ sentence, strength }) => [sentence.closeness, strength],
      );
    assert.deepEqual(strengths(undefined), [
      [1, 12],
      [0, 3],
      [0.5, 9],
    ]);
    assert.deepEqual(strengths('one class'), [
      [1, 12],
      [0.5, 4.5],
      [0, 2],
    ]);
  });

  it('brings four of its sentences at most', () => {
    const comment = '/** One is so. Two is so. Three is so. Four is so. Five is so. */';
    const [[path, texts]] = Object.entries(GAINS_BATTERY);
    const found = foundAfter({ [path]: texts.map((text) => `${comment}\n${text}`) });
    assert.equal(found.length, 4);
  });

  it('is found on the port when the method of its adapter changed', () => {
    const adapter = (limit) => `export class A {
  /** As many as fit. */
  latest(id: string) {
    if (id === 'a') {
      return ${limit};
    }
  }
  all() {
    return 1;
  }
}
`;
    const mapper = `export function toHost(row: Row) {
  // Some have none.
  if (row.name === null) {
    return null;
  }
}
`;
    const port = `export interface A {
  /** The newest ones. */
  latest(id: string): number;
  /** Everything there is. */
  all(): number;
}
`;
    const found = foundAfter(
      { 'apps/api/src/hosts/host.repository.ts': [adapter(5), adapter(9)] },
      {
        'apps/api/src/hosts/host.repository.port.ts': port,
        'apps/api/src/hosts/host.mapper.ts': mapper,
      },
    );
    assert.deepEqual(reasonsFor(found, 'The newest ones.'), [
      'latest changed in host.repository.ts',
    ]);
    assert.deepEqual(reasonsFor(found, 'Everything there is.'), []);
    assert.deepEqual(reasonsFor(found, 'As many as fit.'), ['the code under it changed']);
    assert.deepEqual(reasonsFor(found, 'Some have none.'), []);
  });
});

describe('the comment of something the change uses elsewhere', () => {
  const uses = "import { useMachines } from './hosts.queries';\nexport const a = 1;\n";
  const usesNot = 'export const a = 1;\n';
  /** Its reasons, when so many files use it already and `battery.ts` goes from one text to another. */
  const reasonsWith = (users, before, now) => {
    const others = Array.from({ length: users }, (_, i) => [`packages/ui/src/page-${i}.ts`, uses]);
    const found = foundAfter(
      { 'packages/ui/src/battery.ts': [before, now] },
      {
        ...Object.fromEntries(others),
        'packages/ui/src/hosts.queries.ts':
          '/** For the picker alone. */\nexport function useMachines() {}\n',
      },
    );
    return reasonsFor(found, 'For the picker alone.');
  };

  it('is found when it gains a user, or loses one', () => {
    assert.deepEqual(reasonsWith(1, null, uses), ['useMachines is now used in battery.ts']);
    for (const now of [usesNot, null]) {
      assert.deepEqual(reasonsWith(1, uses, now), ['useMachines is no longer used in battery.ts']);
    }
  });

  it('is not when it is used all over, or was used there before', () => {
    assert.deepEqual(reasonsWith(40, null, uses), []);
    assert.deepEqual(reasonsWith(1, uses, `${uses}export const b = 2;\n`), []);
  });

  it('is the one at the place it is imported from', () => {
    const hook = (said) =>
      `/** ${said} */\nexport function useMachines() {}\n\n/** Another. */\nexport const a = 1;\n`;
    const others = {
      'apps/web/src/hosts.ts': hook('The first.'),
      'apps/web/src/home/hosts.ts': hook('The second.'),
      'packages/kit/src/hosts.ts': hook('The third.'),
    };
    const foundFrom = (from) => {
      const page = { 'apps/web/src/home/page.tsx': [null, uses.replace('./hosts.queries', from)] };
      return foundAfter(page, others).map(({ sentence }) => sentence.text);
    };
    assert.deepEqual(foundFrom('@/hosts'), ['The first.']);
    assert.deepEqual(foundFrom('./hosts'), ['The second.']);
    assert.deepEqual(foundFrom('@oppenheimer/kit'), ['The third.']);
  });
});

it('finds the description of the permission a new route asks for, or one that is gone', () => {
  const hold = "@RequireScopes('hosts:write')\nexport class HoldHost {}\n";
  const hosts = `export const HOST_GROUPS = [
  { scope: 'hosts:read', description: 'List machines, and read one of them.' },
  { scope: 'hosts:write', description: 'Rename a machine, and remove it.' },
];
`;
  for (const texts of [
    [null, hold],
    [hold, null],
  ]) {
    const found = foundAfter(
      { 'apps/api/src/hosts/hold-host.http.controller.ts': texts },
      { 'packages/shared/src/scopes/hosts.scopes.ts': hosts },
    );
    assert.deepEqual(reasonsFor(found, 'Rename a machine'), [
      'a route of the change asks for hosts:write',
    ]);
    assert.deepEqual(reasonsFor(found, 'List machines'), []);
    assert.deepEqual(reasonsFor(found, 'Cloud'), []);
  }
});

describe('a list of the change', () => {
  /** What the lists of a tree gain, each as `the values of State: + held | on off`. */
  const gainedIn = (before, now) => {
    const tree = memoryTree({ ...before, ...now }, before);
    return additionsIn({ tree, touched: tree.changed() }).map(
      ({ of, name, added, siblings }) =>
        `the ${of} of ${name}: + ${added.join(' ')} | ${siblings.join(' ')}`,
    );
  };
  const gained = (path, before, now) => gainedIn({ [path]: before }, { [path]: now });

  it('is a set of words, what an array holds, the parameters of a function', () => {
    const states = "type S = 'on' | 'off' | number";
    assert.deepEqual(gained('a.ts', states, `${states} | 'held'`), [
      'the values of S: + held | on off',
    ]);
    assert.deepEqual(gained('a.ts', 'enum S { On, Off }', 'enum S { On, Off, Held }'), [
      'the values of S: + Held | On Off',
    ]);
    const tools = (...names) =>
      `const TOOLS = [${names.map((name) => `tool({ reads: 'all', name: '${name}' })`).join(', ')}];`;
    assert.deepEqual(gained('a.ts', tools('list', 'read'), tools('list', 'read', 'hold')), [
      'the values of TOOLS: + hold | list read',
    ]);
    const rows = (key, ...names) =>
      `const ROWS = [${names.map((name) => `{ rank: 'first', ${key}: '${name}' }`).join(', ')}];`;
    for (const key of ['id', 'key', 'scope', 'path']) {
      assert.deepEqual(gained('a.ts', rows(key, 'on', 'off'), rows(key, 'on', 'off', 'held')), [
        'the values of ROWS: + held | on off',
      ]);
    }
    const row = (
      ...props
    ) => `function Row({}: { ${props.map((prop) => `${prop}: 1`).join('; ')} }) {
  const inside = { ${props.map((prop) => `${prop}: 1`).join(', ')} };
}`;
    assert.deepEqual(gained('a.tsx', row('name', 'load'), row('name', 'load', 'battery')), [
      'the fields of Row: + battery | name load',
    ]);
  });

  it('is the fields of an object or a class, and not its methods or what decorates it', () => {
    const [two, three] = ["{ on: 1, 'a-b': 2 }", "{ on: 1, 'a-b': 2, off: 3 }"];
    assert.deepEqual(gained('a.ts', `const A = ${two};`, `const A = ${three};`), [
      'the fields of A: + off | on a-b',
    ]);
    const host = (options, ...members) =>
      `@Entity(${options})\nclass Host {\n  name = 1;\n  load = 2;\n  ${members.join('\n  ')}\n}`;
    assert.deepEqual(gained('a.ts', host(two), host(two, 'battery = 3;')), [
      'the fields of Host: + battery | name load',
    ]);
    assert.deepEqual(gained('a.ts', host(two), host(three, 'hold() {}')), []);
  });

  it('is the fields of a Go struct, and the short messages under one key', () => {
    const struct = (fields) => `type Vitals struct {\n${fields}}\n`;
    const [load, disk] = ['\tLoad float64 `json:"load"`\n', '\tDisk int64\n'];
    assert.deepEqual(gained('a.go', struct(load + disk), struct(`${load}${disk}\tBattery int\n`)), [
      'the fields of Vitals: + Battery | Load Disk',
    ]);
    const states = { on: 'Online', off: 'Offline', about: 'A host is offline when it sleeps.' };
    const copy = (more) => JSON.stringify({ state: { ...states, ...more } });
    assert.deepEqual(
      gained('packages/translations/en/hosts.json', copy({}), copy({ held: 'Held by you' })),
      ['the messages of state: + Held by you | Online Offline'],
    );
  });

  it('is the files of a folder and the folders of one, but for those named by a date', () => {
    const there = Object.fromEntries(
      ['ui/theme/index.ts', 'ui/theme/dark.ts', 'ui/forms/index.ts'].map((path) => [path, '']),
    );
    const gains = (...paths) =>
      gainedIn(there, Object.fromEntries(paths.map((path) => [path, 'text'])));
    assert.deepEqual(gains('ui/theme/light.ts'), [
      'the files of ui/theme: + light.ts | index.ts dark.ts',
    ]);
    assert.deepEqual(gains('ui/power/index.ts', 'ui/power/icons/on.ts'), [
      'the folders of ui: + power | theme forms',
    ]);
    assert.deepEqual(gains('ui/theme/index.ts'), []);
    const migrations = { 'migrations/1-hosts.ts': '', 'migrations/2-shares.ts': '' };
    assert.deepEqual(gainedIn(migrations, { 'migrations/3-hold.ts': 'text' }), []);
  });

  it('is what the routes of a resource end in', () => {
    const controller = (resource, route) =>
      `@Controller('${resource}')\nclass A {\n  @Get('${route}')\n  a() {}\n}\n`;
    const path = 'apps/api/src/shares.http.controller.ts';
    const there = {
      'apps/api/src/find-share.http.controller.ts': controller('shares', 'lookup'),
      'apps/api/src/issue-ticket.http.controller.ts': controller('shares', ':id/ticket'),
      'apps/api/src/find-battery.http.controller.ts': controller('hosts', ':id/battery'),
      [path]: '',
    };
    const gains = (route) => gainedIn(there, { [path]: controller('shares', route) });
    assert.deepEqual(gains(':id/history'), ['the routes of shares: + history | lookup ticket']);
    assert.deepEqual([...gains(':id'), ...gains(':shareId/ticket')], []);
  });

  it('is one that was there, and news from its third name on', () => {
    assert.deepEqual(gained('a.ts', "type S = 'on' | 1;", "type S = 'on' | 'off' | 1;"), []);
    assert.deepEqual(gained('a.ts', 'const a = 1;', "type S = 'on' | 'off' | 'held';"), []);
  });
});

describe('what a file says', () => {
  const said = (path, text) =>
    sentencesIn(path, text).map(({ line, end, text: words }) => `${line}-${end} ${words}`);

  it('is its comments, and the strings of its code that read as a sentence', () => {
    const code = `/**
 * One sentence over
 * two lines. Another, with 'a string that is part of it'
 *
 * A paragraph
 *
 * - an item
 * - another
 */
const query = 'SELECT the name FROM a host with it'; // after code, 'and not a string of it'
// One more
// over two.
const styles = ['flex items-center gap-2 text-sm in-row', 'flex grow shrink truncate underline'];
const label = 'It is said in ' + 'two pieces.';
const page = \`It goes on for
two lines of text.\`;
const last = 'This is under the one before.';
`;
    assert.deepEqual(said('a.ts', code), [
      '2-3 One sentence over two lines.',
      "3-3 Another, with 'a string that is part of it'",
      '5-5 A paragraph',
      '7-7 - an item',
      '8-8 - another',
      "10-10 after code, 'and not a string of it'",
      '11-12 One more over two.',
      '14-14 It is said in two pieces.',
      '15-16 It goes on for two lines of text.',
      '17-17 This is under the one before.',
    ]);
  });

  it('is the paragraphs, the items and the rows of a document, and no code in it', () => {
    const page = `# A title
right over a paragraph

One paragraph
of two lines

- an item
- another
  that goes on
1. The first with a number

| \`a\` | the first |
|---|---|
| \`b\` | the second |
| \`c\` | the third |

\`\`\`ts
const not = 'read at all in a document';
\`\`\`

\`\`\`text
src/ what is drawn
\`\`\`
`;
    assert.deepEqual(said('a.md', page), [
      '1-1 A title',
      '2-2 right over a paragraph',
      '4-5 One paragraph of two lines',
      '7-7 - an item',
      '8-9 - another that goes on',
      '10-10 1. The first with a number',
      '12-12 | `a` | the first |',
      '14-14 | `b` | the second |',
      '15-15 | `c` | the third |',
      '22-22 src/ what is drawn',
      '12-12 `a` · `b` · `c`',
    ]);
  });

  it('is what the items of a list open with, up to a heading or a paragraph', () => {
    const item = (name) => `- **${name}** and more`;
    const listsIn = (...lines) =>
      blocksIn('a.md', lines.join('\n'))
        .filter(({ kind }) => kind === 'list')
        .map(({ lines: [{ line, text }] }) => `${line} ${text}`);
    const three = ['one', 'two', 'three'].map(item);
    const whole = '1 **one** · **two** · **three**';
    assert.deepEqual(listsIn(...three), [whole]);
    assert.deepEqual(listsIn(three.join('\n\n')), [whole]);
    assert.deepEqual(listsIn(...three, '# A title', item('four')), [whole]);
    assert.deepEqual(listsIn(...three, '', 'Text.', '', item('four')), [whole]);
    assert.deepEqual(listsIn(item('one'), item('two')), []);
  });

  it('is the comments of a page of the landing app, whose files are read too', () => {
    const page =
      '---\n/** The hosts, each once. */\nconst { hosts } = Astro.props;\n---\n<p>Hosts</p>\n';
    assert.deepEqual(said('apps/landing/src/Hosts.astro', page), ['2-2 The hosts, each once.']);
    assert.ok(isRead('apps/landing/src/Hosts.astro'));
  });

  it('is the comments of Go, SQL and a configuration', () => {
    assert.deepEqual(said('a.go', '// Load is an average.\ntype Load int\n'), [
      '1-1 Load is an average.',
    ]);
    assert.deepEqual(said('.env.example', '# Where it\n# listens.\nPORT=1\n# Alone.\n'), [
      '1-2 Where it listens.',
      '4-4 Alone.',
    ]);
    assert.deepEqual(said('a.sql', '-- Each host once.\nSELECT 1;\n'), ['1-1 Each host once.']);
  });

  it('is its messages where it is copy, and one that cannot be read is named', () => {
    const copy = 'packages/translations/en/hosts.json';
    const text = '{\n  "row": { "beat": "A host beats twice a minute." }\n}\n';
    assert.deepEqual(said(copy, text), ['2-2 A host beats twice a minute.']);
    // Regression: an empty file ended the run in a TypeError that did not say which.
    for (const odd of ['', '[]']) {
      assert.throws(() => said(copy, odd), /en\/hosts\.json holds no messages/, `"${odd}"`);
    }
  });
});

describe('what is never listed', () => {
  it('is what only speaks of a file that a tool writes, or of a unit spec', () => {
    const { 'packages/shared/src/host-vitals.ts': texts } = GAINS_BATTERY;
    for (const file of ['host-vitals.gen.ts', 'host-vitals.spec.ts', 'generated/host-vitals.ts']) {
      const found = foundAfter({ [`packages/shared/src/${file}`]: texts }, { [GUIDE]: HEARTBEAT });
      assert.deepEqual(placesOf(found), [], file);
    }
  });

  it('is what the change wrote', () => {
    const found = foundAfter({
      ...GAINS_BATTERY,
      [GUIDE]: ['The runner beats.', `The runner beats. ${HEARTBEAT}`],
      'apps/docs/docs/guide/new.md': [null, HEARTBEAT],
    });
    assert.deepEqual(placesOf(found), []);
  });

  it('is not what the change only moved', () => {
    const comment = `/** ${HEARTBEAT} */\nexport const beat = 1;\n`;
    for (const [from, to, text] of [
      [GUIDE, 'apps/docs/docs/guide/new.md', HEARTBEAT],
      ['packages/shared/src/beat.ts', 'packages/shared/src/new.ts', comment],
    ]) {
      const found = foundAfter({ ...GAINS_BATTERY, [from]: [text, null], [to]: [null, text] });
      assert.deepEqual(placesOf(found), [`${to}:1`]);
    }
  });

  // The gallery of the design system is code that nothing runs, and people read what it says.
  it('is history, what a tool writes, a sample, another language, or a comment of a spec', () => {
    const copy = JSON.stringify({ about: HEARTBEAT });
    const found = foundAfter(GAINS_BATTERY, {
      'product/archive/plan.md': HEARTBEAT,
      'product/research/runners.md': HEARTBEAT,
      'product/decisions.md': HEARTBEAT,
      '.changeset/battery.md': HEARTBEAT,
      'apps/web/CHANGELOG.md': HEARTBEAT,
      'packages/shared/src/guide/pages.gen.ts': `/** ${HEARTBEAT} */`,
      'packages/frontend/api-client/src/index.ts': `/** ${HEARTBEAT} */`,
      'packages/frontend/api-client/src/configure.ts': `/** ${HEARTBEAT} */`,
      'scripts/evals/feature-practices/planted/hosts.ts': `/** ${HEARTBEAT} */`,
      'apps/web-showcase/README.md': HEARTBEAT,
      'packages/shared/src/host-vitals.spec.ts': `/** ${HEARTBEAT} */`,
      'apps/runner/internal/host/vitals_test.go': `// ${HEARTBEAT}`,
      'packages/translations/es/hosts.json': copy,
      'packages/translations/en/hosts.json': copy,
      'e2e/tests/hosts.spec.ts': `/** ${HEARTBEAT} */`,
    });
    assert.deepEqual(placesOf(found).sort(), [
      'apps/web-showcase/README.md:1',
      'e2e/tests/hosts.spec.ts:1',
      'packages/frontend/api-client/src/configure.ts:1',
      'packages/translations/en/hosts.json:1',
    ]);
  });
});

it('puts a sentence that two signals find first, and the stronger of its reasons', () => {
  const commented = (...fields) => `/** What a host tells. */\n${vitals(...fields)}`;
  const found = foundAfter(
    {
      'packages/shared/src/host-vitals.ts': [
        commented(...FIELDS),
        commented(...FIELDS, 'batteryPercent'),
      ],
    },
    { [GUIDE]: `${HEARTBEAT}\n\nThe vitals of a host.` },
  );
  assert.equal(found.length, 3);
  assert.equal(
    listOf(found, { most: 1 }).text,
    `packages/shared/src/host-vitals.ts:1  What a host tells.
    the code under it changed; speaks of host`,
  );
});

it('lists file by file, in the order of the best, each reason once, and says how many are left', () => {
  const entry = (path, line, text, ...reasons) => ({
    sentence: { path, line, text },
    reasons: reasons.map((why, i) => ({ why, points: i })),
  });
  const found = [
    entry('b.md', 7, 'The seventh line says something.', 'one'),
    entry('a.md', 3, 'Third.', 'weak', 'strong', 'stronger'),
    entry('b.md', 2, 'Second.', 'one'),
    entry('c.md', 1, 'Left out.', 'one'),
  ];
  assert.deepEqual(listOf(found, { most: 3, longest: 11 }), {
    text: `b.md:2  Second.
b.md:7  The seventh…
    one

a.md:3  Third.
    stronger; strong`,
    left: 1,
  });
});

it('cuts a long sentence between two characters, and not in the middle of an emoji', () => {
  const sentence = { path: 'a.md', line: 1, text: 'On 🔋 power.' };
  const listed = (longest) =>
    listOf([{ sentence, reasons: [{ why: 'one', points: 1 }] }], { longest }).text.split('\n')[0];
  assert.equal(listed(4), 'a.md:1  On 🔋…');
  assert.equal(listed(11), 'a.md:1  On 🔋 power.');
});

/** Around both repositories, since a `describe` that is filtered out runs no `after`. */
const SCRATCH = mkdtempSync(join(tmpdir(), 'stale-sentences-'));
after(() => rmSync(SCRATCH, { recursive: true, force: true }));

/** A repository of its own, with what works in it. */
function throwaway() {
  const root = mkdtempSync(join(SCRATCH, 'repository-'));
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: root });
  const write = (path, text) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  const commit = (...paths) => {
    git('add', ...paths);
    git('commit', '-q', '-m', 'one');
  };
  git('init', '-q', '-b', 'main');
  return { root, git, write, commit };
}

describe('a checkout', () => {
  const { root, git, write, commit } = throwaway();

  it('is read as it is now and as it was, committed or not', () => {
    const paths = ['stays.md', 'gone.md', 'edited.md', 'committed.md', 'moved.md'];
    for (const path of paths) write(path, 'Köln.\n');
    commit(...paths);
    const base = git('rev-parse', 'HEAD').toString().trim();
    write('committed.md', 'Bonn.\n');
    commit('committed.md');
    write('edited.md', 'Essen.\n');
    write('docs/new.md', 'Ulm.\n');
    git('mv', 'moved.md', 'docs/moved.md');
    symlinkSync('edited.md', join(root, 'link.md'));
    rmSync(join(root, 'gone.md'));

    const tree = checkoutSince(root, base);
    const read = (path) => [tree.before(path), tree.read(path)];
    assert.deepEqual(tree.changed().sort(), [
      'committed.md',
      'docs/moved.md',
      'docs/new.md',
      'edited.md',
      'gone.md',
      'link.md',
      'moved.md',
    ]);
    assert.deepEqual(read('committed.md'), ['Köln.\n', 'Bonn.\n']);
    assert.deepEqual(read('edited.md'), ['Köln.\n', 'Essen.\n']);
    assert.deepEqual(read('gone.md'), ['Köln.\n', null]);
    assert.deepEqual(read('moved.md'), ['Köln.\n', null]);
    assert.deepEqual(read('docs/new.md'), [null, 'Ulm.\n']);
    // A link says nothing of its own.
    assert.equal(tree.read('link.md'), null);
    assert.deepEqual(tree.list('docs/').sort(), ['docs/moved.md', 'docs/new.md']);
    assert.ok(tree.list('').includes('stays.md'));
  });

  // Regression: git answers for a folder with its list, which was read as the text of the files after it.
  it('gives each file its own old text beside a folder that is a link or a file now', () => {
    const files = ['a/one.md', 'b.md', 'c/two.md', 'd.md', 'e.md'];
    for (const path of files) write(path, `${path} as it was\n`);
    commit(...files);
    for (const folder of ['a', 'c']) rmSync(join(root, folder), { recursive: true });
    symlinkSync('docs', join(root, 'a'));
    write('c', 'a file now\n');
    for (const path of ['b.md', 'd.md', 'e.md']) write(path, 'as it is\n');

    const tree = checkoutSince(root, git('rev-parse', 'HEAD').toString().trim());
    for (const path of files) assert.equal(tree.before(path), `${path} as it was\n`, path);
    for (const folder of ['a', 'c']) assert.equal(tree.before(folder), null, folder);
  });
});

describe('the command', () => {
  const { root, git, write, commit } = throwaway();
  const HERE = fileURLToPath(new URL('../..', import.meta.url));
  const run = (...args) => {
    const command = [join(root, 'scripts/review/stale-sentences.mjs'), ...args];
    const { status, stdout, stderr } = spawnSync(process.execPath, command, { encoding: 'utf8' });
    return { status, said: (stdout + stderr).trim().split('\n') };
  };

  it('lists since main or another commit, and says how many it left out', () => {
    for (const path of [
      '.agents/hooks',
      'packages/tsconfig/depcruise/api-modules.cjs',
      'scripts/checks/repo/practices.mjs',
      'scripts/lib',
      'scripts/practices/support',
      'scripts/review/stale-sentences',
      'scripts/review/stale-sentences.mjs',
    ]) {
      cpSync(join(HERE, path), join(root, path), { recursive: true });
    }
    symlinkSync(join(HERE, 'node_modules'), join(root, 'node_modules'));
    const [[weather, text]] = Object.entries(ELSEWHERE);
    write(weather, text);
    write('.gitignore', '.agents\nnode_modules\nscripts\n');
    write('hosts.md', `${HEARTBEAT}\n\nThe load, the memory used, the free disk.\n`);
    write('vitals.ts', vitals(...FIELDS));
    commit(weather, '.gitignore', 'hosts.md', 'vitals.ts');
    git('checkout', '-q', '-b', 'feature');
    write('vitals.ts', vitals(...FIELDS, 'batteryPercent'));

    const { status, said } = run('--most', '1');
    assert.equal(status, 0);
    assert.match(said.at(0), /^hosts\.md:\d {2}/);
    const LAST = 'Is each one still true? Left out, with less reason to be here:';
    assert.equal(said.at(-1), `${LAST} 1.`);
    commit('vitals.ts');
    assert.equal(run().said.at(-1), `${LAST} 0.`);
    const NOTHING = ['No sentence outside this change speaks of what it does.'];
    assert.deepEqual(run('--base', 'HEAD').said, NOTHING);
    assert.deepEqual(run('--most', 'all'), {
      status: 2,
      said: ['stale-sentences: --most takes a whole number'],
    });

    // What the other branch did since is not of this one, nor when it is being merged into it.
    git('checkout', '-q', 'main');
    write('vitals.ts', vitals(...FIELDS, 'uptimeSeconds'));
    commit('vitals.ts');
    git('checkout', '-q', '-B', 'feature');
    write('own.md', 'Of the branch.');
    commit('own.md');
    git('checkout', '-q', 'main');
    write('vitals.ts', vitals(...FIELDS, 'batteryPercent'));
    commit('vitals.ts');
    git('checkout', '-q', 'feature');
    assert.deepEqual(run('--base', 'main').said, NOTHING);
    git('merge', '-q', '--no-commit', 'main');
    assert.deepEqual(run().said, NOTHING);
  });
});
