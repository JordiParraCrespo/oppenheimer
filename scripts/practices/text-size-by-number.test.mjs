import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitsIn } from './support/harness.mjs';
import practice from './text-size-by-number.mjs';

const SECTION = 'apps/web/src/features/inbox/sections/answered-report.tsx';
const THEME = `/* The names are mapped in \`@theme inline\`. */
:root {
  --text-sm: 13px;      --leading-sm: 1.38;
  --text-body: 15px;
  --text-13: var(--text-sm);
  --text-24: 24px;
}
@theme inline {
  --text-sm: var(--text-sm);
  --text-sm--line-height: var(--leading-sm);
  --text-operate: 14px;
  --text-body: var(--text-body);
  --text-compose: 16px;
}`;

/** The lines hit where an element of each of these classes is drawn, one on a line. */
function drawing(classes, path = SECTION) {
  const text = classes.map((name) => `<p className="${name}">{t('inbox.answer')}</p>`).join('\n');
  const theme = 'packages/frontend/design-system/web/src/styles/globals.css';
  return hitsIn(practice, { [theme]: THEME, [path]: text }).map((hit) => Number(hit.split(':')[1]));
}

test('a size in pixels that the theme has a name for is a hit, wherever it is in the class', () => {
  const classes = ['text-[13px]', 'm-0 text-[14px] font-medium', 'md:text-[15px] text-fg'];
  assert.deepEqual(drawing(classes), [1, 2, 3]);
  assert.deepEqual(drawing(['text-[13px] md:text-[15px]']), [1, 1]);
});

test('a class that is a bare number is one too: Tailwind makes nothing of it', () => {
  assert.deepEqual(drawing(['px-1 text-13 text-fg-subtle']), [1]);
});

test('a named size is not, nor one the scale has no name for, nor the prompt box’s own', () => {
  const classes = ['text-sm', 'text-body leading-[1.4]', 'text-[12.5px]', 'text-[24px]'];
  assert.deepEqual(drawing(classes), []);
  assert.deepEqual(drawing(['text-[16px]']), []);
});

test('a number that is no text size is left alone', () => {
  assert.deepEqual(drawing(['leading-[13px]', 'size-[13px]', 'op-text-13', 'text-13-wide']), []);
});

test('the design system draws at the sizes it owns', () => {
  const button = 'packages/frontend/design-system/web/src/components/button.tsx';
  assert.deepEqual(drawing(['text-[13px]'], button), []);
  assert.deepEqual(
    drawing(['text-[13px]'], 'packages/frontend/web/src/chat/components/chat.tsx'),
    [1],
  );
});
