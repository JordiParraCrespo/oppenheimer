/*
 * Drives the canvas in a real browser, then times it with many milestones.
 * CHROMIUM_PATH names a browser when Playwright's own is not installed.
 * Run: node product/research/spikes/plan-canvas/check.mjs [folder for screenshots]
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const page_ = pathToFileURL(fileURLToPath(new URL('./index.html', import.meta.url))).href;
const shots = process.argv[2];

// biome-ignore lint/suspicious/noUndeclaredEnvVars: run by hand, never through turbo.
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const context = await browser.newContext({
  viewport: { width: 1360, height: 800 },
  deviceScaleFactor: 2,
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
const plan = () => page.evaluate(() => JSON.parse(localStorage.getItem('plan-canvas')));
const list = async (kind) => Object.values((await plan())[kind]);
const shot = (name) => shots && page.screenshot({ path: join(shots, `${name}.png`) });
const step = (name) => console.log(`ok  ${name}`);
const drag = async (from, to) => {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
};
const middle = async (locator) => {
  const box = await locator.boundingBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

await page.goto(page_);
await shot('empty');
await page.click('#first');
await page.keyboard.type('Ship the beta');
await page.keyboard.press('Enter');
await page.keyboard.type('Write the release notes');
await page.keyboard.press('Enter');
await page.keyboard.type('Invite <b>ten</b> testers');
await page.keyboard.press('Enter');
await page.keyboard.press('Escape');
assert.equal((await list('milestones'))[0].name, 'Ship the beta');
assert.deepEqual(
  (await list('tasks')).map((task) => task.title),
  ['Write the release notes', 'Invite <b>ten</b> testers'],
);
step('a milestone and its tasks from the keyboard alone; markup in a title stays text');

await page.click('.ms [data-act=add]');
await page.evaluate(() => {
  const data = new DataTransfer();
  data.setData('text/plain', '- One\n2. Two\n\n* Three');
  document
    .getElementById('add')
    .dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    );
});
assert.deepEqual(
  (await list('tasks')).slice(2).map((task) => task.title),
  ['One', 'Two', 'Three'],
);
await page.keyboard.press('Escape');
step('a pasted list is one task a line');

await page.click('.task .tick >> nth=0');
assert.equal((await list('tasks')).filter((task) => task.status === 'done').length, 1);
await page.keyboard.press('Control+z');
assert.equal((await list('tasks')).filter((task) => task.status === 'done').length, 0);
await page.keyboard.press('Control+Shift+z');
assert.equal((await list('tasks')).filter((task) => task.status === 'done').length, 1);
assert.match(await page.textContent('.ms .count'), /1 \/ 5 tasks\s*20%/);
step('a tick moves the progress; undo and redo');

await page.evaluate(() => localStorage.clear());
await page.reload();
await page.click('#example');
await shot('example-light');
const target = page.locator('.ms', { hasText: 'First ten paying' });
await drag(
  await middle(page.locator('.task', { hasText: 'Write the incident' }).locator('.open')),
  await middle(target),
);
const growth = (await list('milestones')).find((m) => m.project === 'Growth');
assert.equal(
  (await list('tasks')).find((t) => t.title.startsWith('Write the inc')).milestoneId,
  growth.id,
);
step('a task dragged onto another milestone is filed there');

await drag(await middle(target.locator('b')), { x: 1000, y: 560 });
const moved = (await list('milestones')).find((m) => m.id === growth.id);
assert.ok(moved.y > 200);
await page.reload();
await page.waitForSelector('.ms');
assert.equal((await list('milestones')).find((m) => m.id === growth.id).y, moved.y);
step('a milestone stays where it was dragged, after a reload too');

await page.click('.ms .open >> nth=0');
await page.fill('#f-startDate', '2027-02-01');
await page.fill('#f-targetDate', '2027-01-01');
await page.locator('#f-targetDate').blur();
assert.ok(await page.isVisible('#bad'));
assert.notEqual(
  (await list('milestones')).find((m) => m.project === 'Website').targetDate,
  '2027-01-01',
);
await shot('panel');
step('an end before the start is refused and says why');

await page.fill('#f-name', 'Renamed by clicking away');
await page.mouse.click(30, 700);
assert.ok((await list('milestones')).some((m) => m.name === 'Renamed by clicking away'));
assert.ok(await page.isHidden('#panel'));
step('clicking away keeps what was typed');

await page.click('.ms .open >> nth=0');
await page.click('#delete');
assert.equal((await list('milestones')).length, 2);
assert.equal((await list('tasks')).filter((t) => t.milestoneId === null).length, 5);
assert.ok(await page.isVisible('.loose'));
await page.click('#zfit');
await shot('deleted');
await page.click('#note-undo');
assert.equal((await list('milestones')).length, 3);
step('deleting a milestone keeps its tasks, and undo brings it back');

await page.emulateMedia({ colorScheme: 'dark' });
await page.click('#tidy');
await shot('example-dark');
await page.setViewportSize({ width: 390, height: 800 });
await page.click('#zfit');
await page.click('.ms .open >> nth=0');
assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
await shot('phone');
step('a phone width does not scroll sideways');
await page.setViewportSize({ width: 1360, height: 800 });

// The published page keeps its records in the artifact's database, one document each: a stand-in for it.
const hosted = await browser.newPage();
hosted.on('pageerror', (error) => errors.push(error.message));
await hosted.addInitScript(() => {
  const docs = {
    'tasks/t1': { title: 'Kept', milestoneId: 'm1', status: 'todo', rank: 1 },
    'milestones/m1': { name: 'Stored', x: 0, y: 0 },
  };
  window.writes = [];
  const db = {
    collection: (kind) => ({
      get: async () => ({
        docs: Object.keys(docs)
          .filter((path) => path.startsWith(`${kind}/`))
          .map((path) => ({ id: path.split('/')[1], data: () => Object.freeze(docs[path]) })),
      }),
    }),
    doc: (path) => ({
      set: async (value) => window.writes.push(['set', path, value.status]),
      delete: async () => window.writes.push(['delete', path]),
    }),
  };
  window.claude = { use: async () => new Promise((done) => setTimeout(() => done(db), 300)) };
});
await hosted.goto(page_);
assert.ok(await hosted.isDisabled('#new'));
await hosted.click('.tick');
await hosted.click('.ms .open');
await hosted.click('#delete');
await hosted.waitForFunction(() => window.writes.length === 3);
assert.deepEqual(
  await hosted.evaluate(() => window.writes),
  [
    ['set', 'tasks/t1', 'done'],
    ['delete', 'milestones/m1', undefined],
    ['set', 'tasks/t1', 'done'],
  ].map((row) => row.filter((cell) => cell !== undefined)),
);
await hosted.close();
step('with a database, edits wait for the read and only what changed is written');

for (const [ms, each] of [
  [10, 10],
  [50, 20],
  [100, 20],
]) {
  await page.evaluate(
    ([many, tasks]) => {
      const plan = { milestones: {}, tasks: {} };
      for (let m = 0; m < many; m++) {
        plan.milestones[`m${m}`] = {
          id: `m${m}`,
          name: `Milestone ${m}`,
          project: 'Load',
          startDate: null,
          targetDate: null,
          x: (m % 10) * 800,
          y: Math.floor(m / 10) * 900,
        };
        for (let t = 0; t < tasks; t++)
          plan.tasks[`m${m}t${t}`] = {
            id: `m${m}t${t}`,
            title: `Task ${t} of milestone ${m}`,
            milestoneId: `m${m}`,
            status: 'todo',
            rank: m * tasks + t,
            notes: '',
            dueDate: null,
            priority: null,
            blockedReason: null,
          };
      }
      localStorage.setItem('plan-canvas', JSON.stringify(plan));
    },
    [ms, each],
  );
  await page.reload();
  await page.waitForSelector('.ms');
  const cost = await page.evaluate(async () => {
    const frame = () => new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
    const median = (all) => all.sort((a, b) => a - b)[Math.floor(all.length / 2)];
    const ticks = [];
    for (let i = 0; i < 15; i++) {
      const start = performance.now();
      document.querySelectorAll('.tick')[i].click();
      document.body.getBoundingClientRect();
      ticks.push(performance.now() - start);
      await frame();
    }
    const pans = [];
    let last = performance.now();
    for (let i = 0; i < 60; i++) {
      document
        .getElementById('stage')
        .dispatchEvent(new WheelEvent('wheel', { deltaX: 12, deltaY: 6, cancelable: true }));
      await new Promise(requestAnimationFrame);
      const now = performance.now();
      pans.push(now - last);
      last = now;
    }
    return {
      cards: document.querySelectorAll('.task').length,
      tick: median(ticks),
      pan: median(pans),
    };
  });
  console.log(
    `${ms} milestones, ${ms * each} tasks (${cost.cards} drawn): a tick redraws in ${cost.tick.toFixed(0)} ms, a pan frame takes ${cost.pan.toFixed(0)} ms`,
  );
}

assert.deepEqual(errors, []);
await browser.close();
