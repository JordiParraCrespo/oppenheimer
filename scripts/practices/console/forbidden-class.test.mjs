import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './forbidden-class.mjs';

const ROW = 'apps/web/src/hosts/screens/hosts-settings/host-row.tsx';
const KIT = 'packages/frontend/web/src/chat/components/chat-turn.tsx';
const PART = 'packages/frontend/design-system/web/src/components/chip.tsx';
const POPUP = 'apps/extension/src/popup/session-row.tsx';
const PHONE = 'apps/mobile/features/bots/components/bot-row.tsx';

/** How many of these classes are hits on a part drawn there. */
const hits = (classes, path = ROW) =>
  linesIn(practice, path, `export const Row = () => <p className="${classes}" />;`).length;

/** A class that is a hit in each of these files, and one to write instead that is not. */
function refuses(wrong, right, paths = [ROW, KIT]) {
  for (const path of paths) {
    assert.equal(hits(wrong, path), 1, `${wrong} in ${path}`);
    assert.equal(hits(right, path), 0, `${right} in ${path}`);
  }
}

test('a weight above the theme’s heaviest is a hit on the web and on the phone', () => {
  const everywhere = [ROW, KIT, PART, POPUP, PHONE];
  refuses('text-fg font-bold', 'text-fg font-semibold', everywhere);
  refuses('font-extrabold', 'font-medium', everywhere);
  refuses('font-black', 'font-mono', everywhere);
  refuses('font-[700]', 'font-[inherit]', everywhere);
});

test('a colour of Tailwind’s own is a hit there too, whatever it colours', () => {
  const everywhere = [ROW, KIT, PART, POPUP, PHONE];
  refuses('bg-red-500', 'bg-danger', everywhere);
  refuses('text-amber-600', 'text-warning', everywhere);
  refuses('border-l-emerald-400/40', 'border-l-success/40', everywhere);
  refuses('px-2 text-gray-50', 'px-2 text-fg-muted', everywhere);
});

test('every hue of the installed Tailwind is one of them', () => {
  const designSystem = new URL(
    '../../../packages/frontend/design-system/web/package.json',
    import.meta.url,
  );
  const theme = readFileSync(createRequire(designSystem).resolve('tailwindcss/theme.css'), 'utf8');
  const hues = [...theme.matchAll(/--color-([a-z]+)-500:/g)].map(([, hue]) => hue);
  assert.ok(hues.includes('red'), theme);
  assert.deepEqual(
    hues.filter((hue) => hits(`bg-${hue}-500`) !== 1),
    [],
  );
});

test('variants and the mark of importance hide nothing', () => {
  for (const written of [
    'md:hover:font-bold',
    '!font-bold',
    'font-bold!',
    '[&_strong]:font-bold',
    'data-[state=open]:font-bold',
  ])
    assert.equal(hits(written), 1, written);
});

test('in the console a colour goes by the brand’s name, not by another or by a number', () => {
  refuses('text-muted-foreground', 'text-fg-muted');
  refuses('text-foreground', 'text-popover-foreground');
  refuses('bg-muted/50', 'bg-surface-sunken/50');
  refuses('bg-[#fef3c7]', 'bg-[var(--status-warning)]');
  refuses('shadow-[0_0_0_1px_#E5E5E5]', 'shadow-[0_0_0_1px_var(--border)]');
  refuses('hover:[color:#fff]', '[&_#feed]:p-2');
  refuses('bg-[#1234]', 'See [#1234] on the board');
});

test('in the console nothing is told apart for the dark', () => {
  refuses('dark:bg-surface-sunken', 'bg-surface-sunken');
  refuses('md:dark:opacity-80', 'md:opacity-80');
});

test('the design system keeps shadcn’s names, and `dark:` for what is no colour', () => {
  assert.equal(hits('bg-muted text-muted-foreground dark:mix-blend-screen', PART), 0);
  assert.equal(hits('font-bold bg-red-500', PART), 2);
});

const ON_THE_WEB = [ROW, KIT, PART, POPUP];

test('a transition names its property and takes a duration of the theme', () => {
  refuses('transition-all', 'transition-colors', ON_THE_WEB);
  refuses('duration-200', 'duration-fast', ON_THE_WEB);
  refuses('[&_circle]:duration-[250ms]', '[&_circle]:duration-base', ON_THE_WEB);
  refuses('bg-clip-text', 'bg-clip-padding', ON_THE_WEB);
});

test('what moves by itself runs under motion-safe', () => {
  refuses('animate-pulse', 'motion-safe:animate-pulse', ON_THE_WEB);
  refuses('data-open:animate-appear', 'data-open:motion-safe:animate-appear', ON_THE_WEB);
  refuses('animate-spin', 'animate-none', ON_THE_WEB);
  assert.equal(hits('motion-safe:animate-appear motion-safe:duration-200'), 0);
});

test('a movement that is switched off for that reader beside it passes', () => {
  assert.equal(hits('animate-spin motion-reduce:animate-none'), 0);
  assert.equal(hits('duration-200 transition-opacity motion-reduce:transition-none'), 0);
  assert.equal(hits('duration-[250ms] motion-reduce:duration-0'), 0);
  assert.equal(hits('transition-all motion-reduce:transition-none'), 1);
  assert.equal(hits('animate-spin motion-reduce:opacity-50'), 1);
});

test('the phone’s own classes for a movement are left to the phone', () => {
  assert.equal(hits('animate-pulse transition-all duration-200 bg-muted dark:p-2', PHONE), 0);
});

test('a class is read wherever it is written, each on its line', () => {
  const text = `const DOT = { current: 'animate-pulse-dot bg-fg-subtle' };
const box = cva('rounded-md', { variants: { tone: { bad: 'bg-red-500' } } });
const row = cn('flex', isOn && 'font-bold');
const bar = \`transition-all \${width} font-black \${height} bg-lime-200\`;
const cap = \`font-bold\`;`;
  assert.deepEqual(linesIn(practice, ROW, text), [1, 2, 3, 4, 4, 4, 5]);
});

test('a word that only looks like one is no class', () => {
  const text = `// Never font-bold, and never bg-red-500.
const name = '--op-gray-500';
const event = 'transition';
const key = 'duration-label';`;
  assert.deepEqual(linesIn(practice, ROW, text), []);
});

test('a spec may write what it likes', () => {
  assert.deepEqual(
    linesIn(practice, ROW.replace('.tsx', '.spec.tsx'), "const a = 'font-bold';"),
    [],
  );
});
